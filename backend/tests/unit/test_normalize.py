"""normalize helpers + drug-food / allergen matching + GI lookup."""
from datetime import datetime, timezone

import pytest

from backend.tools import normalize as n
from backend.tools.drug_food_interactions import (
    find_allergens, find_interactions, food_matches, lookup_med_interactions, resolve_med_key,
)
from backend.tools.gi_index import get_gi, lookup_gi


def test_normalize_food_name():
    assert n.normalize_food_name("  Nasi Lémak (Special)! ") == "nasi_lemak_special"
    assert n.normalize_food_name("") == ""


def test_food_tokens_drop_stopwords():
    assert n.food_tokens("A plate of Nasi Lemak with egg") == {"nasi", "lemak", "egg"}


def test_med_helpers_accept_strings_and_dicts():
    meds = ["metformin", {"name": "Glipizide", "dose": "5mg"}, {"name": ""}, None]
    assert n.med_names(meds) == ["metformin", "Glipizide"]
    assert n.med_label({"name": "Glipizide", "dose": "5mg"}) == "Glipizide 5mg"


@pytest.mark.parametrize("value,expected", [(3, 3.0), ("12g", 12.0), (None, 0.0), (True, 0.0), ("x", 0.0)])
def test_to_float(value, expected):
    assert n.to_float(value) == expected


def test_pct_helpers():
    assert n.pct_over(54, 45) == 20.0
    assert n.pct_under(10, 15) == 33.3
    assert n.pct_over(10, 0) == 0.0


def test_parse_iso_variants():
    a = n.parse_iso("2026-05-10T12:00:00Z")
    b = n.parse_iso("2026-05-10T12:00:00+00:00")
    c = n.parse_iso("2026-05-10T12:00:00")
    assert a == b == c and a.tzinfo is not None
    assert n.parse_iso(datetime(2026, 5, 10, 12, tzinfo=timezone.utc)) == a
    assert n.try_parse_iso("garbage") is None and n.try_parse_iso(None) is None


def test_extract_urls_strips_trailing_punctuation():
    assert n.extract_urls("see https://example.com/a. and http://x.org/b,") == [
        "https://example.com/a", "http://x.org/b"]


def test_composite_dish():
    assert n.is_composite_dish("Nasi Campur with ayam")
    assert not n.is_composite_dish("Nasi Lemak")


# --- drug-food interactions ---

def test_glipizide_is_covered():
    foods = {i["food"] for i in lookup_med_interactions("glipizide")}
    assert {"bitter_gourd", "alcohol"} <= foods


@pytest.mark.parametrize("med,key", [
    ("Glipizide 5mg BD", "glipizide"),
    ("glyburide", "sulfonylurea"),          # pattern fallback
    ("Empagliflozin", "sglt2_inhibitor"),   # class table
    ("rosuvastatin", "statin"),
    ("paracetamol", ""),
])
def test_resolve_med_key_class_fallback(med, key):
    assert resolve_med_key(med) == key


def test_food_matches_aliases_and_boundaries():
    assert food_matches("bitter_gourd", "Peria katak juice")
    assert food_matches("alcohol", "a glass of tuak")
    assert not food_matches("kale", "kalendar")  # word boundary


def test_find_interactions_with_legacy_string_meds():
    hits = find_interactions(["metformin", "glipizide"], ["Bitter gourd stir fry"])
    assert [(h["medication"], h["food"]) for h in hits] == [("glipizide", "bitter_gourd")]


def test_find_interactions_with_canonical_dict_meds():
    hits = find_interactions([{"name": "Metformin", "dose": "500mg"}], ["beer"])
    assert hits and hits[0]["severity"] == "moderate"


def test_find_allergens():
    assert find_allergens(["shellfish"], ["Sambal udang"]) == [{"allergen": "shellfish", "matched": "Sambal udang"}]
    assert find_allergens(["eggs"], ["eggplant curry"]) == []
    assert find_allergens(["peanuts"], ["fried peanuts"])


# --- GI ---

def test_gi_most_specific_wins():
    assert lookup_gi("Pisang goreng") == 65
    assert lookup_gi("brown rice") == 50
    assert lookup_gi("Nasi Lemak with egg") == 68
    assert lookup_gi("") is None
    assert get_gi("unknown thing") == 55
