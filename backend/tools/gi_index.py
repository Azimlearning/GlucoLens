"""
Glycemic Index reference for common Malaysian foods.
Source: International GI tables (Atkinson et al. 2021) + Malaysian Dietary Guidelines.

Used by Agent 2 (Nutrition) as the GI source for dishes that are NOT in
nutrition_db.json (LLM-estimated nutrients) and as a sanity reference.
"""
from __future__ import annotations

from typing import Optional

from backend.tools.normalize import normalize_food_name

GI_INDEX: dict[str, int] = {
    # Rice & grains
    "white rice": 72,
    "nasi putih": 72,
    "rice": 72,
    "brown rice": 50,
    "nasi merah": 50,
    "nasi lemak": 68,
    "nasi goreng": 65,
    "nasi kandar": 70,
    "nasi ayam": 70,
    "chicken rice": 70,
    "nasi briyani": 65,
    "biryani": 65,
    "bubur": 78,
    "congee": 78,
    "roti canai": 82,
    "roti wholemeal": 49,
    "wholemeal bread": 49,
    "bread white": 75,
    "white bread": 75,
    "oats": 55,
    "oat porridge": 55,
    # Noodles
    "mee goreng": 61,
    "char kway teow": 58,
    "char kuey teow": 58,
    "kway teow": 58,
    "hokkien mee": 60,
    "hokkien noodle": 60,
    "wantan mee": 58,
    "curry mee": 55,
    "laksa": 52,
    "bihun goreng": 60,
    "bihun": 60,
    "noodle": 60,
    # Proteins (negligible carbohydrate)
    "ayam goreng": 0,
    "fried chicken": 0,
    "ikan bakar": 0,
    "ikan goreng": 0,
    "daging rendang": 0,
    "rendang": 0,
    "satay": 0,
    "telur": 0,
    "egg": 0,
    "tauhu": 15,
    "tofu": 15,
    "tempe": 41,
    "dal": 39,
    # Vegetables
    "kangkung": 15,
    "bayam": 15,
    "bendi": 15,
    "sayur campur": 15,
    "vegetable": 15,
    "ulam": 15,
    # Fruits
    "pisang": 51,
    "banana": 51,
    "epal": 36,
    "apple": 36,
    "tembikai": 72,
    "watermelon": 72,
    "betik": 60,
    "papaya": 60,
    "mangga": 51,
    "mango": 51,
    # Snacks, desserts & drinks
    "pisang goreng": 65,
    "teh tarik": 45,
    "milo": 55,
    "kuih": 65,
    "karipap": 60,
    "curry puff": 60,
    "cendol": 65,
    "ais kacang": 65,
    # Soups & curries
    "sup tulang": 20,
    "masak lemak": 55,
}

# Pre-normalized keys sorted longest-first so the most specific match wins
# ("pisang goreng" beats "pisang", "brown rice" beats "rice").
_NORMALIZED: list[tuple[str, int]] = sorted(
    ((normalize_food_name(k), v) for k, v in GI_INDEX.items()),
    key=lambda kv: len(kv[0]),
    reverse=True,
)


def lookup_gi(dish_name: str) -> Optional[int]:
    """GI for the most specific known food contained in `dish_name` (word-boundary match).
    Returns None if nothing matches."""
    name = normalize_food_name(dish_name)
    if not name:
        return None
    padded = f"_{name}_"
    for key, gi in _NORMALIZED:
        if f"_{key}_" in padded:
            return gi
    return None


def get_gi(dish_name: str) -> int:
    """GI lookup with a medium-GI default (55) when unknown."""
    gi = lookup_gi(dish_name)
    return 55 if gi is None else gi
