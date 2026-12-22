"""
Agent 3 — Clinical Personalization Agent

Job: Compare meal nutrition against the patient's clinical targets and produce
     traffic-light verdict, risk score (with an explainable breakdown), meal-modification
     suggestions and drug-food interaction flags.

Inputs from state:
  - nutrition_totals, nutrition_per_item, meal_items
  - meal_type
  - patient_id   (canonical profile: medications[{name,dose}], sex, hba1c, diagnosed, targets)

Outputs to state:
  - traffic_light: dict        {carbs, gl, sodium, protein} → "green" | "yellow" | "red"
  - risk_score: int            0-100, higher = worse
  - risk_breakdown: dict       {nutrients: {carbs|gl|sodium|protein: {value, target, delta_pct,
                               weight, points}}, total, targets_source: "patient_profile"|"moh_default"}
  - recommendations: list[str]
  - drug_interactions: list[dict]  {medication, food, severity, note, matched}
"""
from __future__ import annotations

from typing import Any

from backend.models.state import GlucoLensState
from backend.tools import firebase_tools, openai_tools
from backend.tools.drug_food_interactions import find_interactions
from backend.tools.moh_guidelines import MOH_GUIDELINES
from backend.tools.normalize import med_label, pct_over, pct_under, to_float
from backend.tools.profile_tools import DEFAULT_TARGETS
from backend.tools.prompts import GLUCOLENS_SYSTEM_IDENTITY, SWAP_SUGGESTION_PROMPT
from backend.utils.cache import patient_profile_cache
from backend.utils.logging import agent_logger

log = agent_logger("clinical")


# === Constants ===

RISK_WEIGHTS = {"carbs": 0.30, "gl": 0.40, "sodium": 0.20, "protein": 0.10}
# Per-nutrient cap on the % deviation that counts towards risk, so one extreme value
# can't dominate (e.g. 400% over on sodium) and the score stays explainable.
RISK_DELTA_CAP_PCT = {"carbs": 200.0, "gl": 200.0, "sodium": 200.0, "protein": 100.0}

YELLOW_MAX_OVER_PCT = 20.0      # over target by ≤20% → yellow, more → red
PROTEIN_RED_UNDER_PCT = 60.0    # protein < 40% of the minimum → red

_TARGET_KEYS = {
    "carbs": ("carbs_g", "carbs_g_per_meal"),
    "gl": ("glycemic_load", "glycemic_load_per_meal"),
    "sodium": ("sodium_mg", "sodium_mg_per_meal"),
    "protein": ("protein_g", "protein_g_per_meal_min"),
}

_MEAL_TIMING_NOTES = {
    "breakfast": (
        "Breakfast sets blood sugar tone for the day. Heavy, high-GI foods (e.g. fried rice, roti canai with curry) "
        "are inappropriate; prefer oats, wholemeal bread, eggs, or light congee."
    ),
    "lunch": (
        "Lunch is the main meal of the day. Moderate portions with balanced macros are ideal. "
        "Avoid double carb stacking (e.g. rice AND noodles)."
    ),
    "dinner": (
        "Dinner should be lighter than lunch. Heavy carbs late in the day worsen overnight glucose. "
        "Prioritise protein and vegetables over high-carb staples."
    ),
    "snack": (
        "Snacks should be small (150–250 kcal), low-GI, and not replace a full meal. "
        "A heavy meal flagged as 'snack' (>400 kcal, >40g carbs) indicates a portion problem. "
        "Chips, crackers, or sugary drinks are not appropriate T2D snacks."
    ),
    "unspecified": "Meal occasion not specified.",
}


# === Tools ===

def fetch_patient_profile(patient_id: str) -> dict:
    """Cached canonical profile fetch ({} if the patient has no profile)."""
    if not patient_id:
        return {}
    cached = patient_profile_cache.get(patient_id)
    if cached:
        return cached
    profile = firebase_tools.fetch_patient_profile(patient_id) or {}
    if profile:
        patient_profile_cache.set(patient_id, profile)
    return profile


def resolve_targets(profile: dict) -> tuple[dict, str]:
    """Per-meal targets: profile targets (already merged with MOH defaults by
    normalize_profile) over MOH defaults. Returns (targets, source)."""
    explicit = profile.get("targets") if isinstance(profile.get("targets"), dict) else {}
    targets = {**DEFAULT_TARGETS, **{k: v for k, v in explicit.items() if to_float(v) > 0}}
    return targets, ("patient_profile" if explicit else "moh_default")


def compare_against_targets(meal_totals: dict, targets: dict) -> dict:
    """Per-nutrient comparison. `delta_pct` is % OVER target for carbs/gl/sodium and
    % UNDER the minimum for protein (positive = problem in both cases)."""
    out: dict[str, dict] = {}
    for nutrient, (total_key, target_key) in _TARGET_KEYS.items():
        value = to_float((meal_totals or {}).get(total_key))
        target = to_float(targets.get(target_key), DEFAULT_TARGETS[target_key])
        delta = pct_under(value, target) if nutrient == "protein" else pct_over(value, target)
        out[nutrient] = {"value": round(value, 1), "target": round(target, 1), "delta_pct": delta}
    return out


def lookup_moh_diabetic_guidelines(nutrient: str) -> dict:
    return MOH_GUIDELINES.get(nutrient, {})


def _food_texts(items: list[dict]) -> list[str]:
    texts: list[str] = []
    for item in items or []:
        if item.get("name"):
            texts.append(str(item["name"]))
        for comp in item.get("components") or []:
            name = comp if isinstance(comp, str) else (comp or {}).get("name", "")
            if name:
                texts.append(str(name))
    return texts


def check_drug_food_interactions(food_items: list[dict], medications: list[Any]) -> list[dict]:
    """Drug-food interactions triggered by this meal (names + components; aliases understood;
    medications may be canonical dicts or legacy strings; class-level fallback for unknown drugs)."""
    if not medications:
        return []
    return find_interactions(medications, _food_texts(food_items))


def generate_traffic_light(comparison: dict) -> dict:
    """Green / yellow / red per nutrient.

    carbs, gl, sodium: ≤ target → green; ≤ 20% over → yellow; more → red.
    protein (a minimum): at/above → green; under → yellow; < 40% of the minimum → red.
    """
    out: dict[str, str] = {}
    for nutrient, data in comparison.items():
        d = data["delta_pct"]
        if nutrient == "protein":
            out[nutrient] = "green" if d <= 0 else ("red" if d > PROTEIN_RED_UNDER_PCT else "yellow")
        elif d <= 0:
            out[nutrient] = "green"
        elif d <= YELLOW_MAX_OVER_PCT:
            out[nutrient] = "yellow"
        else:
            out[nutrient] = "red"
    return out


def risk_breakdown(comparison: dict) -> dict[str, dict]:
    """Explainable per-nutrient risk contributions (points sum to the raw score)."""
    out: dict[str, dict] = {}
    for nutrient, data in comparison.items():
        weight = RISK_WEIGHTS.get(nutrient, 0.0)
        counted = min(RISK_DELTA_CAP_PCT.get(nutrient, 200.0), max(0.0, data["delta_pct"]))
        out[nutrient] = {
            "value": data["value"],
            "target": data["target"],
            "delta_pct": data["delta_pct"],
            "weight": weight,
            "points": round(weight * counted, 1),
        }
    return out


def calculate_meal_risk_score(comparison: dict) -> int:
    """Weighted composite 0-100. Higher = worse.

    Each nutrient contributes weight × (% over target, or % protein shortfall), capped per
    nutrient (see RISK_DELTA_CAP_PCT); the total is clamped to 0-100.
    """
    total = sum(v["points"] for v in risk_breakdown(comparison).values())
    return int(min(100, max(0, round(total))))


def _top_contributor(items: list[dict], key: str) -> dict:
    best: dict = {}
    best_val = -1.0
    for it in items or []:
        val = to_float((it.get("nutrition") or {}).get(key))
        if not val:
            per = it.get("nutrition_per_100g") or {}
            val = to_float(per.get(key)) * to_float(it.get("portion_g"), 100) / 100
        if val > best_val:
            best, best_val = it, val
    return best


def rule_based_suggestions(meal_items: list[dict], breaches: dict) -> list[str]:
    """Deterministic, meal-specific suggestions used when the LLM is unavailable."""
    tips: list[str] = []
    if "carbs" in breaches or "gl" in breaches:
        top = _top_contributor(meal_items, "carbs_g")
        name = top.get("name", "the rice or noodles")
        cat = top.get("category", "")
        if cat == "rice_dish" or "nasi" in name.lower() or "rice" in name.lower():
            tips.append(f"You may ask for half the usual rice with your {name} and add extra sayur or ulam instead.")
        elif cat == "noodle_dish" or any(w in name.lower() for w in ("mee", "noodle", "kway teow", "bihun", "laksa")):
            tips.append(f"Consider requesting less noodles in your {name} and extra bean sprouts or greens.")
        elif cat == "bread" or "roti" in name.lower():
            tips.append(f"Consider having one piece of {name} instead of two, with dhal rather than sweet curry.")
        elif cat in ("drink_sweet", "dessert") or any(w in name.lower() for w in ("teh", "milo", "kopi", "cendol")):
            tips.append(f"You may order your {name} 'kurang manis' or 'kosong' to cut the sugar.")
        else:
            tips.append(f"Consider eating about half the portion of {name} and filling up on vegetables.")
    if "sodium" in breaches:
        tips.append("You may ask for the gravy, curry or kicap on the side and go easy on the sambal.")
    if "protein" in breaches:
        tips.append("Consider adding a protein side such as a boiled egg, grilled fish, tauhu or dhal.")
    if "gl" in breaches and len(tips) < 4:
        tips.append("Eating the vegetables and protein first, before the starch, can soften the glucose spike.")
    return tips[:4]


def generate_swap_suggestions(meal_items: list[dict], breaches: dict, profile: dict,
                              meal_type: str = "unspecified") -> list[str]:
    """LLM-driven meal-modification suggestions, informed by meal timing; deterministic
    fallback if the model is unavailable or returns unusable output."""
    if not breaches:
        return []

    meal_summary = ", ".join(
        f"{it.get('name')} (~{int(to_float(it.get('portion_g'), 0))} g)"
        for it in meal_items if it.get("name")
    )
    breaches_summary = "\n".join(
        f"- {k.upper()}: {v['value']} (target {v['target']}, "
        f"{'under' if k == 'protein' else 'over'} by {abs(v['delta_pct'])}%)"
        for k, v in breaches.items()
    )
    meds = ", ".join(med_label(m) for m in profile.get("medications") or []) or "None"

    prompt = SWAP_SUGGESTION_PROMPT.format(
        meal_summary=meal_summary or "(no items identified)",
        meal_type=meal_type,
        meal_timing_note=_MEAL_TIMING_NOTES.get(meal_type, _MEAL_TIMING_NOTES["unspecified"]),
        breaches=breaches_summary,
        age=profile.get("age") or "?",
        sex=profile.get("sex") or "?",
        diagnosed=profile.get("diagnosed") or "?",
        hba1c=profile.get("hba1c") or "?",
        medications=meds,
        language=profile.get("language_preference") or "en",
    )

    def _valid(r: Any) -> bool:
        lst = openai_tools.coerce_list(r, ("suggestions",))
        return bool(lst) and any(isinstance(x, str) and x.strip() for x in lst)

    result = openai_tools.json_with_retry(
        lambda system: openai_tools.chat_json(system, prompt, fallback=None),
        GLUCOLENS_SYSTEM_IDENTITY + "\n\nYou output strict JSON only.",
        validate=_valid,
        label="clinical_swaps",
    )
    lst = openai_tools.coerce_list(result, ("suggestions",)) or []
    suggestions = [x.strip() for x in lst if isinstance(x, str) and x.strip()]
    return suggestions[:4] if suggestions else rule_based_suggestions(meal_items, breaches)


# === Node entry ===

def score_meal(patient_id: str, items: list[dict], totals: dict) -> dict:
    """Deterministic scoring (no LLM): traffic light, risk score and breakdown, drug-food interactions.

    Used by `node` and, via the orchestrator, to rescore a meal whose portions the patient edited.
    Also returns `flagged` (the yellow/red nutrients) and `profile` for the swap step.
    """
    profile = fetch_patient_profile(patient_id)
    if not profile:
        log.warning("clinical_no_profile_using_defaults")
    targets, targets_source = resolve_targets(profile)
    comparison = compare_against_targets(totals or {}, targets)
    tl = generate_traffic_light(comparison)
    breakdown = risk_breakdown(comparison)
    risk = calculate_meal_risk_score(comparison)
    interactions = check_drug_food_interactions(items, profile.get("medications") or [])
    return {
        "traffic_light": tl,
        "risk_score": risk,
        "risk_breakdown": {"nutrients": breakdown, "total": risk, "targets_source": targets_source},
        "drug_interactions": interactions,
        "flagged": {k: v for k, v in comparison.items() if tl.get(k) in ("yellow", "red")},
        "profile": profile,
    }


def node(state: GlucoLensState) -> dict:
    if state.get("event_type") != "meal_upload":
        return {}

    log.info("clinical_entering", session_id=state.get("session_id"))

    items = state.get("nutrition_per_item") or state.get("meal_items") or []
    if not items:
        log.info("clinical_skipped_no_items")
        return {"traffic_light": {}, "risk_score": 0, "risk_breakdown": {},
                "recommendations": [], "drug_interactions": []}

    try:
        scored = score_meal(state.get("patient_id", ""), items, state.get("nutrition_totals") or {})
        tl, risk, interactions = scored["traffic_light"], scored["risk_score"], scored["drug_interactions"]
        flagged, profile = scored["flagged"], scored["profile"]
        meal_type = state.get("meal_type") or "unspecified"
        recommendations = (
            generate_swap_suggestions(items, flagged, profile, meal_type) if flagged else []
        )

        log.info("clinical_done", risk=risk, breaches=list(flagged.keys()),
                 interactions=len(interactions))
        return {
            "traffic_light": tl,
            "risk_score": risk,
            "risk_breakdown": scored["risk_breakdown"],
            "recommendations": recommendations,
            "drug_interactions": interactions,
        }

    except Exception as e:  # noqa: BLE001
        log.exception("clinical_failure")
        return {
            "traffic_light": {}, "risk_score": 0, "risk_breakdown": {},
            "recommendations": [], "drug_interactions": [],
            "errors": [{"agent": "clinical", "error": str(e)[:300]}],
        }
