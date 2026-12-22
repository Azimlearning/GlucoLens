"""Nutrition agent: tolerant DB matching, GL formula, estimate validation, totals."""
import pytest

from backend.agents import nutrition_agent as na
from backend.utils.cache import nutrient_estimate_cache


@pytest.mark.parametrize("query,expected", [
    ("Nasi Lemak", "Nasi Lemak"),
    ("Nasi Lemak with egg", "Nasi Lemak"),
    ("fried rice with chicken", "Nasi Goreng"),
    ("Char Kuay Teow", "Char Kway Teow"),        # fuzzy spelling
    ("Banana fritters", "Pisang Goreng"),       # alias
    ("Teh Tarik kurang manis", "Teh Tarik"),
    ("Hokkien noodles", "Hokkien Mee"),
])
def test_match_food(query, expected):
    m = na.match_food(query)
    assert m is not None and m[0]["name"] == expected


@pytest.mark.parametrize("query", ["Egg tart", "chicken curry", "", "pizza margherita"])
def test_match_food_misses(query):
    assert na.match_food(query) is None


def test_lookup_myfcd_uses_fiber_g():
    entry = na.lookup_myfcd("roti canai")
    assert "fiber_g" in entry["per_100g"] and "fibre_g" not in entry["per_100g"]
    assert entry["glycemic_index"] == 82


def test_glycemic_load_formula():
    assert na.calculate_glycemic_load(50, 70) == 35.0
    assert na.calculate_glycemic_load(-5, 70) == 0.0


def test_gi_falls_back_to_curated_index_then_category():
    assert na.lookup_gi_index("wantan mee") == 58          # DB
    assert na.lookup_gi_index("watermelon slice") == 72    # gi_index.py
    assert na.lookup_gi_index("zzz", "soup") == 20         # category default


def test_validate_nutrient_estimate_clamps_and_fixes_energy():
    out = na.validate_nutrient_estimate({"calories_kcal": 5000, "carbs_g": "30", "protein_g": 10,
                                         "fat_g": 5, "fiber_g": 2, "sodium_mg": -4, "glycemic_index": 140})
    assert out["sodium_mg"] == 0 and out["glycemic_index"] == 100
    assert out["calories_kcal"] == round(4 * 30 + 4 * 10 + 9 * 5)
    assert na.validate_nutrient_estimate({"foo": 1}) is None
    assert na.validate_nutrient_estimate("x") is None


def test_estimate_missing_nutrients_cached_and_fallback(monkeypatch):
    nutrient_estimate_cache.clear()
    calls = []
    monkeypatch.setattr(na.openai_tools, "chat_json", lambda *a, **k: calls.append(1) or None)
    out = na.estimate_missing_nutrients("Mystery stew")
    assert out["is_fallback"] is True and len(calls) == 2  # strict retry once
    monkeypatch.setattr(na.openai_tools, "chat_json", lambda *a, **k: {
        "calories_kcal": 150, "carbs_g": 20, "protein_g": 5, "fat_g": 5, "fiber_g": 1,
        "sodium_mg": 300, "glycemic_index": 60})
    first = na.estimate_missing_nutrients("Ayam Pongteh")
    monkeypatch.setattr(na.openai_tools, "chat_json", lambda *a, **k: pytest.fail("should be cached"))
    assert na.estimate_missing_nutrients("ayam pongteh") == first


def test_check_allergens():
    item = {"name": "Mee Goreng Mamak", "components": ["noodles", "prawns", "egg"]}
    assert na.check_allergens(item, {"allergens": ["shellfish", "eggs"]}) == ["shellfish", "eggs"]
    assert na.check_allergens(item, {}) == []


def test_aggregate_totals_portion_scaling():
    items = [{"portion_g": 200, "gi": 70,
              "nutrition_per_100g": {"calories_kcal": 100, "carbs_g": 20, "protein_g": 5,
                                     "fat_g": 2, "fiber_g": 1, "sodium_mg": 100}}]
    t = na.aggregate_meal_totals(items)
    assert t["carbs_g"] == 40 and t["calories_kcal"] == 200 and t["glycemic_load"] == 28.0


def test_node_end_to_end(monkeypatch, demo_db):
    monkeypatch.setattr(na.openai_tools, "chat_json", lambda *a, **k: {
        "calories_kcal": 120, "carbs_g": 10, "protein_g": 8, "fat_g": 5, "fiber_g": 1,
        "sodium_mg": 200, "glycemic_index": 40})
    nutrient_estimate_cache.clear()
    out = na.node({"patient_id": "uid_rahman", "meal_items": [
        {"name": "Nasi Lemak with egg", "portion_g": 300, "confidence": 0.9, "components": []},
        {"name": "Kerabu mangga", "portion_estimate_g": 80, "confidence": 0.7, "components": []},
    ]})
    assert out["data_source"] == "estimate+myfcd"
    first, second = out["nutrition_per_item"]
    assert first["match"] == {"source": "myfcd", "matched_name": "Nasi Lemak", "method": "token"}
    assert first["portion_g"] == 300 and first["nutrition"]["carbs_g"] == 84.0
    assert second["portion_g"] == 80 and "portion_estimate_g" not in second
    assert out["nutrition_totals"]["carbs_g"] == pytest.approx(84 + 8, abs=0.2)


def test_node_empty():
    assert na.node({"meal_items": []})["data_source"] == "empty"
