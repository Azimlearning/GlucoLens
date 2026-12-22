"""
Drug-food interaction matrix + allergen matching. Used by Agents 2 (Nutrition),
3 (Clinical) and 8 (Misinfo).

Severity: "minor" | "moderate" | "high"

Lookup order for a medication name (see `lookup_med_interactions`):
  1. exact drug entry            (e.g. "glipizide")
  2. drug class via DRUG_CLASSES (e.g. "glipizide" -> "sulfonylurea")
  3. class by name pattern       (e.g. "-gliptin" -> dpp4_inhibitor, "-statin" -> statin)

Food matching (see `food_matches` / `find_interactions`) is word-boundary based on
normalized names and understands local aliases (peria = bitter gourd, tuak = alcohol...).
"""
from __future__ import annotations

import re
from typing import Any, Iterable

from backend.tools.normalize import med_name, normalize_food_name

# --- Interaction sets reused across drugs of the same class -----------------

_SULFONYLUREA = [
    {"food": "bitter_gourd", "severity": "moderate",
     "note": "Additive blood-sugar-lowering effect with your sulfonylurea; risk of hypoglycaemia."},
    {"food": "fenugreek", "severity": "moderate",
     "note": "Additive blood-sugar-lowering effect; risk of hypoglycaemia."},
    {"food": "alcohol", "severity": "moderate",
     "note": "Raises the risk of hypoglycaemia and can cause a flushing (disulfiram-like) reaction."},
    {"food": "cinnamon_supplement", "severity": "minor",
     "note": "High-dose cinnamon supplements may add to the glucose-lowering effect."},
]

DRUG_FOOD_INTERACTIONS: dict[str, list[dict]] = {
    "metformin": [
        {"food": "alcohol", "severity": "moderate",
         "note": "Increased risk of lactic acidosis when combined with alcohol."},
        {"food": "grapefruit", "severity": "minor",
         "note": "May modestly alter metformin levels."},
    ],
    # Sulfonylureas — Rahman takes glipizide.
    "sulfonylurea": _SULFONYLUREA,
    "glipizide": _SULFONYLUREA,
    "gliclazide": _SULFONYLUREA,
    "gliclazide_mr": _SULFONYLUREA,
    "glibenclamide": _SULFONYLUREA,
    "glimepiride": _SULFONYLUREA,
    "insulin": [
        {"food": "alcohol", "severity": "high",
         "note": "Severe hypoglycaemia risk, especially overnight."},
        {"food": "bitter_gourd", "severity": "moderate",
         "note": "Additive hypoglycaemic effect."},
        {"food": "fenugreek", "severity": "moderate",
         "note": "Additive hypoglycaemic effect."},
    ],
    "sglt2_inhibitor": [
        {"food": "alcohol", "severity": "moderate",
         "note": "Alcohol increases the risk of dehydration and ketoacidosis with SGLT2 inhibitors."},
    ],
    "dpp4_inhibitor": [],
    "warfarin": [
        {"food": "leafy_greens", "severity": "moderate",
         "note": "High Vitamin K intake may antagonise warfarin's effect."},
        {"food": "kale", "severity": "moderate", "note": "Antagonises warfarin."},
        {"food": "spinach", "severity": "moderate", "note": "Antagonises warfarin."},
        {"food": "cranberry", "severity": "moderate", "note": "May increase bleeding risk."},
    ],
    "statin": [
        {"food": "grapefruit", "severity": "high",
         "note": "Inhibits CYP3A4; can raise statin levels and cause muscle damage."},
    ],
    "simvastatin": [
        {"food": "grapefruit", "severity": "high", "note": "Significantly increases statin levels."},
    ],
    "atorvastatin": [
        {"food": "grapefruit", "severity": "moderate", "note": "May increase statin levels."},
    ],
    "amlodipine": [
        {"food": "grapefruit", "severity": "moderate", "note": "May increase amlodipine levels."},
    ],
}

# Drug -> class (used when the drug itself has no entry).
DRUG_CLASSES: dict[str, str] = {
    "tolbutamide": "sulfonylurea",
    "chlorpropamide": "sulfonylurea",
    "empagliflozin": "sglt2_inhibitor",
    "dapagliflozin": "sglt2_inhibitor",
    "canagliflozin": "sglt2_inhibitor",
    "sitagliptin": "dpp4_inhibitor",
    "linagliptin": "dpp4_inhibitor",
    "vildagliptin": "dpp4_inhibitor",
    "saxagliptin": "dpp4_inhibitor",
    "rosuvastatin": "statin",
    "lovastatin": "statin",
    "pravastatin": "statin",
    "glulisine": "insulin",
    "glargine": "insulin",
    "aspart": "insulin",
    "lispro": "insulin",
    "detemir": "insulin",
    "degludec": "insulin",
    "mixtard": "insulin",
}

# Name-pattern class fallback (applied to the first word of the normalized name).
_CLASS_PATTERNS: list[tuple[re.Pattern, str]] = [
    (re.compile(r"^gl[iy]\w*ide$"), "sulfonylurea"),
    (re.compile(r"\w+gliflozin$"), "sglt2_inhibitor"),
    (re.compile(r"\w+gliptin$"), "dpp4_inhibitor"),
    (re.compile(r"\w+statin$"), "statin"),
    (re.compile(r"insulin"), "insulin"),
]

# Local / colloquial aliases per interaction food key.
FOOD_ALIASES: dict[str, tuple[str, ...]] = {
    "bitter_gourd": ("bitter_gourd", "bitter_melon", "peria", "karela", "pare", "ampalaya", "foo_gua"),
    "alcohol": ("alcohol", "beer", "wine", "tuak", "toddy", "todi", "arak", "whisky", "whiskey",
                "vodka", "rum", "brandy", "liquor", "sake", "soju", "samsu", "stout", "cider"),
    "grapefruit": ("grapefruit", "limau_bali", "pomelo"),
    "fenugreek": ("fenugreek", "halba", "methi"),
    "cinnamon_supplement": ("cinnamon_supplement", "cinnamon_capsule", "cinnamon_extract",
                            "cinnamon_pill", "cinnamon"),
    "leafy_greens": ("leafy_greens", "kangkung", "bayam", "sawi"),
    "kale": ("kale",),
    "spinach": ("spinach",),
    "cranberry": ("cranberry",),
}


def resolve_med_key(med: str) -> str:
    """Return the table key for a medication name ("" if unknown)."""
    key = normalize_food_name(med)
    if not key:
        return ""
    if key in DRUG_FOOD_INTERACTIONS:
        return key
    first = key.split("_")[0]
    for candidate in (first, key):
        if candidate in DRUG_FOOD_INTERACTIONS:
            return candidate
        if candidate in DRUG_CLASSES:
            return DRUG_CLASSES[candidate]
    for pattern, klass in _CLASS_PATTERNS:
        if pattern.search(first):
            return klass
    return ""


def lookup_med_interactions(med_name_: str) -> list[dict]:
    """Interactions for a medication name (case-insensitive; dose suffixes ignored;
    class-level fallback for unlisted drugs)."""
    key = resolve_med_key(med_name_)
    return DRUG_FOOD_INTERACTIONS.get(key, []) if key else []


def _contains_term(haystack_norm: str, term_norm: str) -> bool:
    """Word-boundary containment on underscore-normalized strings."""
    if not haystack_norm or not term_norm:
        return False
    return f"_{term_norm}_" in f"_{haystack_norm}_"


def food_matches(interaction_food: str, text: str) -> bool:
    """True if `text` (a food name / claim entity) refers to `interaction_food`."""
    hay = normalize_food_name(text)
    key = normalize_food_name(interaction_food)
    aliases = FOOD_ALIASES.get(key, (key,))
    return any(_contains_term(hay, a) for a in aliases)


def find_interactions(medications: Iterable[Any], food_texts: Iterable[str]) -> list[dict]:
    """All (medication, food) interactions triggered by any of `food_texts`.

    `medications` may be canonical [{name, dose}] dicts or legacy plain strings.
    Returns unique dicts: {medication, food, severity, note, matched}.
    """
    texts = [t for t in (food_texts or []) if t]
    out: list[dict] = []
    seen: set[tuple[str, str]] = set()
    for med in medications or []:
        name = med_name(med)
        if not name:
            continue
        for inter in lookup_med_interactions(name):
            hit = next((t for t in texts if food_matches(inter["food"], t)), None)
            if hit is None:
                continue
            k = (name.lower(), inter["food"])
            if k in seen:
                continue
            seen.add(k)
            out.append({
                "medication": name,
                "food": inter["food"],
                "severity": inter["severity"],
                "note": inter["note"],
                "matched": hit,
            })
    return out


# === Allergens ===

# Allergen → words that indicate it in a dish name, component or claim entity.
ALLERGEN_ALIASES: dict[str, tuple[str, ...]] = {
    "shellfish": ("shellfish", "prawn", "shrimp", "udang", "crab", "ketam", "lobster", "kerang",
                  "cockle", "clam", "mussel", "oyster", "scallop", "lala", "siput", "sotong", "squid",
                  "cuttlefish", "belacan", "cincalok", "hae"),
    "peanut": ("peanut", "groundnut", "kacang_tanah", "kacang_goreng", "satay_sauce", "kuah_kacang"),
    "egg": ("egg", "telur", "omelette", "omelet"),
    "fish": ("fish", "ikan", "anchovy", "anchovies", "bilis", "keropok_lekor"),
    "milk": ("milk", "susu", "cheese", "butter", "cream", "yogurt", "dairy", "teh_tarik", "milo"),
    "soy": ("soy", "soya", "kicap", "tauhu", "tofu", "tempe", "tempeh", "taucu"),
    "wheat": ("wheat", "flour", "roti", "bread", "mee", "noodle", "pau", "karipap"),
}
_ALLERGEN_SYNONYMS = {"peanuts": "peanut", "eggs": "egg", "dairy": "milk", "lactose": "milk",
                      "gluten": "wheat", "seafood": "shellfish", "prawns": "shellfish"}


def allergen_terms(allergen: str) -> tuple[str, ...]:
    a = normalize_food_name(allergen)
    a = _ALLERGEN_SYNONYMS.get(a, a)
    return ALLERGEN_ALIASES.get(a, (a,))


def find_allergens(allergens: Iterable[str], texts: Iterable[str]) -> list[dict]:
    """Allergens (from the patient's list) mentioned in any of `texts`.
    Returns [{allergen, matched}] — one entry per allergen."""
    hay = [(t, f"_{normalize_food_name(t)}_") for t in (texts or []) if t]
    out: list[dict] = []
    for allergen in allergens or []:
        if not allergen:
            continue
        terms = allergen_terms(str(allergen))
        hit = next((t for t, h in hay for w in terms if f"_{w}_" in h or f"_{w}s_" in h), None)
        if hit is not None:
            out.append({"allergen": str(allergen).lower(), "matched": hit})
    return out
