"""
Agent 2 — Nutritional Engine

Job: Map identified food items to nutritional values and aggregate to meal totals.

Inputs from state:
  - meal_items: list[dict]   (canonical `portion_g`; legacy `portion_estimate_g` tolerated)
  - patient_id               (allergen check)

Outputs to state:
  - nutrition_totals: dict    {calories_kcal, carbs_g, protein_g, fat_g, fiber_g, sodium_mg, glycemic_load}
  - nutrition_per_item: list  each meal item + {portion_g, nutrition_per_100g, nutrition (portion),
                              gi, gl, category, allergens_triggered, match{source, matched_name, method}}
  - data_source: str          "myfcd" | "estimate" | "estimate+myfcd" | "empty" | "error"

Lookup chain per item: nutrition_db.json (exact → alias → token overlap → fuzzy) →
LLM estimate (validated, cached). GI: DB value → curated gi_index → LLM → category default.
"""
from __future__ import annotations

import difflib
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Optional

from backend.models.state import GlucoLensState
from backend.tools import firebase_tools, openai_tools
from backend.tools.drug_food_interactions import find_allergens
from backend.tools.gi_index import lookup_gi
from backend.tools.moh_guidelines import GI_CATEGORY_DEFAULTS
from backend.tools.normalize import food_tokens, normalize_food_name, to_float
from backend.tools.prompts import ESTIMATE_NUTRIENTS_PROMPT, JSON_ONLY_SYSTEM
from backend.utils.cache import nutrient_estimate_cache, patient_profile_cache
from backend.utils.logging import agent_logger

log = agent_logger("nutrition")

NUTRIENT_KEYS = ("calories_kcal", "carbs_g", "protein_g", "fat_g", "fiber_g", "sodium_mg")

# Plausible per-100g ranges used to validate LLM estimates.
_NUTRIENT_RANGES: dict[str, tuple[float, float]] = {
    "calories_kcal": (0, 900), "carbs_g": (0, 100), "protein_g": (0, 100),
    "fat_g": (0, 100), "fiber_g": (0, 50), "sodium_mg": (0, 5000),
}
_ESTIMATE_FALLBACK = {
    "calories_kcal": 200, "carbs_g": 25, "protein_g": 6,
    "fat_g": 7, "fiber_g": 1.0, "sodium_mg": 400, "glycemic_index": 65,
}

FUZZY_CUTOFF = 0.84
MIN_TOKEN_COVERAGE = 0.5   # a DB name must cover at least half of the query's tokens
_DISH_FORM_TOKENS = frozenset({
    "tart", "cake", "pie", "pudding", "bun", "pau", "puff", "roll", "bread", "sandwich",
    "burger", "soup", "sup", "curry", "kari", "sauce", "noodle", "mee", "rice", "nasi",
    "porridge", "bubur", "salad", "jelly", "dessert", "kuih", "biscuit", "cookie",
})

# === Load the nutrition DB once and build a match index ===

_DB_PATH = Path(__file__).resolve().parent.parent / "tools" / "nutrition_db.json"
with open(_DB_PATH, "r", encoding="utf-8") as f:
    _RAW_DB = json.load(f)

_DISHES: list[dict] = _RAW_DB.get("dishes", []) if isinstance(_RAW_DB, dict) else _RAW_DB


def _singular(tok: str) -> str:
    return tok[:-1] if len(tok) > 3 and tok.endswith("s") and not tok.endswith("ss") else tok


def _norm_tokens(name: str) -> frozenset[str]:
    return frozenset(_singular(t) for t in food_tokens(name))


def _norm_key(name: str) -> str:
    return "_".join(_singular(t) for t in normalize_food_name(name).split("_") if t)


# key (normalized string) → (entry, tokens, is_alias)
_INDEX: list[tuple[str, frozenset[str], dict, bool]] = []
_EXACT: dict[str, tuple[dict, bool]] = {}
for _entry in _DISHES:
    for _n, _is_alias in [(_entry.get("name", ""), False)] + [(a, True) for a in _entry.get("aliases", [])]:
        _k = _norm_key(_n)
        if not _k:
            continue
        _INDEX.append((_k, _norm_tokens(_n), _entry, _is_alias))
        _EXACT.setdefault(_k, (_entry, _is_alias))


def _normalise_entry(entry: dict, method: str = "exact") -> dict:
    """Convert a flat DB row → agent schema (fiber_g canonical; legacy fibre_g tolerated)."""
    return {
        "per_100g": {
            "calories_kcal": to_float(entry.get("calories_per_100g", entry.get("calories_kcal"))),
            "carbs_g": to_float(entry.get("carbs_g")),
            "protein_g": to_float(entry.get("protein_g")),
            "fat_g": to_float(entry.get("fat_g")),
            "fiber_g": to_float(entry.get("fiber_g", entry.get("fibre_g"))),
            "sodium_mg": to_float(entry.get("sodium_mg")),
        },
        "glycemic_index": int(to_float(entry.get("gi", entry.get("glycemic_index")), 65)),
        "category": entry.get("category", "unknown"),
        "name_display": entry.get("name", ""),
        "match_method": method,
    }


# === Tools ===

def match_food(food_name: str) -> Optional[tuple[dict, str]]:
    """Find the best nutrition_db.json entry for a free-text food name.

    Returns (entry, method) with method in {"exact", "alias", "token", "fuzzy"}, or None.
    Token matching: every token of a DB name/alias must appear in the query
    ("Nasi Lemak with egg" ⊇ {nasi, lemak}); the most specific (most tokens, contiguous) wins.
    """
    key = _norm_key(food_name)
    if not key:
        return None
    hit = _EXACT.get(key)
    if hit:
        return hit[0], ("alias" if hit[1] else "exact")

    q_tokens = _norm_tokens(food_name)
    padded = f"_{key}_"
    best: Optional[tuple[tuple, dict]] = None
    for k, toks, entry, _alias in _INDEX:
        if not toks or not toks <= q_tokens or len(toks) / len(q_tokens) < MIN_TOKEN_COVERAGE:
            continue
        # A one-word ingredient key ("egg") must not swallow a different dish form ("egg tart").
        if len(toks) == 1 and (q_tokens - toks) & _DISH_FORM_TOKENS:
            continue
        contiguous = f"_{k}_" in padded
        score = (len(toks), contiguous, len(toks) / max(1, len(q_tokens)))
        if best is None or score > best[0]:
            best = (score, entry)
    if best:
        return best[1], "token"

    close = difflib.get_close_matches(key, list(_EXACT.keys()), n=1, cutoff=FUZZY_CUTOFF)
    if close:
        return _EXACT[close[0]][0], "fuzzy"
    return None


def lookup_myfcd(food_name: str) -> Optional[dict]:
    """Nutrition for a food from the MyFCD-style DB (tolerant matching), or None."""
    m = match_food(food_name)
    return _normalise_entry(m[0], m[1]) if m else None


def lookup_gi_index(food_name: str, category: str = "unknown") -> int:
    """Glycemic Index: DB → curated gi_index → category default."""
    entry = lookup_myfcd(food_name)
    if entry is not None:
        return int(entry["glycemic_index"])
    gi = lookup_gi(food_name)
    if gi is not None:
        return gi
    return GI_CATEGORY_DEFAULTS.get(category, GI_CATEGORY_DEFAULTS["unknown"])


def calculate_glycemic_load(carbs_g: float, gi: int) -> float:
    """Standard GL formula: (GI × available carbs) / 100."""
    return round((max(0, gi) * max(0.0, to_float(carbs_g))) / 100.0, 1)


def validate_nutrient_estimate(raw: Any) -> Optional[dict]:
    """Coerce an LLM per-100g estimate into range; None if it is not a usable dict."""
    if not isinstance(raw, dict):
        return None
    numeric = sum(1 for k in NUTRIENT_KEYS if isinstance(raw.get(k), (int, float, str)))
    if numeric < 3:
        return None
    out: dict[str, float] = {}
    for k, (lo, hi) in _NUTRIENT_RANGES.items():
        out[k] = round(min(hi, max(lo, to_float(raw.get(k), _ESTIMATE_FALLBACK[k]))), 1)
    # Macros can't exceed 100 g per 100 g of food.
    macro_sum = out["carbs_g"] + out["protein_g"] + out["fat_g"] + out["fiber_g"]
    if macro_sum > 100:
        f = 100 / macro_sum
        for k in ("carbs_g", "protein_g", "fat_g", "fiber_g"):
            out[k] = round(out[k] * f, 1)
    # Energy must roughly agree with macros (Atwater); trust the macros if it doesn't.
    atwater = 4 * out["carbs_g"] + 4 * out["protein_g"] + 9 * out["fat_g"]
    if atwater > 0 and abs(out["calories_kcal"] - atwater) / atwater > 0.5:
        out["calories_kcal"] = round(atwater)
    gi = to_float(raw.get("glycemic_index"), 65)
    out["glycemic_index"] = int(min(100, max(0, gi)))
    return out


def estimate_missing_nutrients(food_name: str) -> dict:
    """LLM fallback (validated, cached 24h) for dishes not in the DB."""
    key = normalize_food_name(food_name)
    cached = nutrient_estimate_cache.get(key)
    if cached:
        return dict(cached)

    prompt = ESTIMATE_NUTRIENTS_PROMPT.format(food_name=food_name)
    raw = openai_tools.json_with_retry(
        lambda system: openai_tools.chat_json(system, prompt, fallback=None),
        JSON_ONLY_SYSTEM,
        validate=lambda r: validate_nutrient_estimate(r) is not None,
        label="nutrition_estimate",
    )
    result = validate_nutrient_estimate(raw)
    if result is None:
        log.warning("nutrition_estimate_fallback", food=food_name)
        return {**_ESTIMATE_FALLBACK, "is_fallback": True}
    nutrient_estimate_cache.set(key, result)
    return dict(result)


def check_allergens(food_item: dict, patient_profile: dict) -> list[str]:
    """Allergens from the patient's list triggered by this item's name or components
    (understands local names, e.g. shellfish ← udang/sotong/belacan)."""
    allergens = patient_profile.get("allergens") or []
    if not allergens:
        return []
    texts = [food_item.get("name", "")] + [
        c if isinstance(c, str) else (c or {}).get("name", "")
        for c in (food_item.get("components") or [])
    ]
    return [h["allergen"] for h in find_allergens(allergens, texts)]


def portion_nutrition(per_100g: dict, portion_g: float) -> dict:
    ratio = max(0.0, to_float(portion_g)) / 100.0
    return {k: round(to_float(per_100g.get(k)) * ratio, 1) for k in NUTRIENT_KEYS}


def aggregate_meal_totals(items: list[dict]) -> dict:
    """Sum macros, sodium, and GL across all items in a meal."""
    totals = {k: 0.0 for k in NUTRIENT_KEYS}
    totals["glycemic_load"] = 0.0
    for it in items:
        portion = to_float(it.get("portion_g", it.get("portion_estimate_g")), 0.0)
        per = portion_nutrition(it.get("nutrition_per_100g") or {}, portion)
        for k in NUTRIENT_KEYS:
            totals[k] += per[k]
        gi = int(to_float(it.get("gi", it.get("glycemic_index")), 65))
        totals["glycemic_load"] += calculate_glycemic_load(per["carbs_g"], gi)
    return {k: round(v, 1) for k, v in totals.items()}


def _fetch_profile(patient_id: str) -> dict:
    if not patient_id:
        return {}
    cached = patient_profile_cache.get(patient_id)
    if cached:
        return cached
    profile = firebase_tools.fetch_patient_profile(patient_id) or {}
    if profile:
        patient_profile_cache.set(patient_id, profile)
    return profile


def _resolve_item(item: dict) -> tuple[dict, str]:
    """Nutrition for one item. Returns (enriched_item, source)."""
    name = str(item.get("name") or "").strip()
    db_entry = lookup_myfcd(name) if name else None
    if db_entry:
        per_100g = db_entry["per_100g"]
        gi = int(db_entry["glycemic_index"])
        category = db_entry["category"]
        source = "myfcd"
        match = {"source": "myfcd", "matched_name": db_entry["name_display"],
                 "method": db_entry["match_method"]}
    else:
        est = estimate_missing_nutrients(name or "mixed dish")
        per_100g = {k: est[k] for k in NUTRIENT_KEYS}
        curated = lookup_gi(name)
        gi = curated if curated is not None else int(est.get("glycemic_index", 65))
        category = item.get("category") or "unknown"
        source = "estimate"
        match = {"source": "fallback" if est.get("is_fallback") else "llm_estimate",
                 "matched_name": "", "method": "estimate"}

    portion = to_float(item.get("portion_g", item.get("portion_estimate_g")), 100.0) or 100.0
    nutrition = portion_nutrition(per_100g, portion)
    enriched = {k: v for k, v in item.items() if k != "portion_estimate_g"}
    enriched.update({
        "portion_g": round(portion),
        "nutrition_per_100g": per_100g,
        "nutrition": nutrition,
        "gi": gi,
        "gl": calculate_glycemic_load(nutrition["carbs_g"], gi),
        "category": category,
        "match": match,
    })
    return enriched, source


# === Node entry ===

def node(state: GlucoLensState) -> dict:
    items = [i for i in (state.get("meal_items") or []) if isinstance(i, dict)]
    if not items:
        return {
            "nutrition_totals": aggregate_meal_totals([]),
            "nutrition_per_item": [],
            "data_source": "empty",
        }

    log.info("nutrition_entering", n_items=len(items))

    try:
        # Unknown dishes need an LLM estimate — resolve all items in parallel.
        with ThreadPoolExecutor(max_workers=min(6, len(items))) as pool:
            resolved = list(pool.map(_resolve_item, items))

        profile = _fetch_profile(state.get("patient_id", ""))
        enriched: list[dict] = []
        sources: set[str] = set()
        for item, source in resolved:
            item["allergens_triggered"] = check_allergens(item, profile)
            enriched.append(item)
            sources.add(source)

        totals = aggregate_meal_totals(enriched)
        ds = "+".join(sorted(sources)) if sources else "unknown"

        log.info("nutrition_done", carbs=totals["carbs_g"], gl=totals["glycemic_load"], source=ds)
        return {
            "nutrition_totals": totals,
            "nutrition_per_item": enriched,
            "data_source": ds,
        }

    except Exception as e:  # noqa: BLE001
        log.exception("nutrition_failure")
        return {
            "nutrition_totals": aggregate_meal_totals([]),
            "nutrition_per_item": [],
            "data_source": "error",
            "errors": [{"agent": "nutrition", "error": str(e)[:300]}],
        }
