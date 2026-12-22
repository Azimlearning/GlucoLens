"""Clinical agent: traffic light thresholds, risk score + breakdown, drug interactions, swaps."""
import pytest

from backend.agents import clinical_agent as ca

TARGETS = {"carbs_g_per_meal": 45, "glycemic_load_per_meal": 15,
           "sodium_mg_per_meal": 600, "protein_g_per_meal_min": 15}


def _cmp(carbs=45, gl=15, sodium=600, protein=15):
    return ca.compare_against_targets(
        {"carbs_g": carbs, "glycemic_load": gl, "sodium_mg": sodium, "protein_g": protein}, TARGETS)


@pytest.mark.parametrize("carbs,band", [(45, "green"), (40, "green"), (54, "yellow"), (54.1, "red"), (90, "red")])
def test_traffic_light_thresholds(carbs, band):
    assert ca.generate_traffic_light(_cmp(carbs=carbs))["carbs"] == band


@pytest.mark.parametrize("protein,band", [(15, "green"), (20, "green"), (10, "yellow"), (5, "red")])
def test_protein_traffic_light(protein, band):
    assert ca.generate_traffic_light(_cmp(protein=protein))["protein"] == band


def test_risk_zero_when_on_target():
    assert ca.calculate_meal_risk_score(_cmp()) == 0


def test_risk_weights_and_breakdown_sum():
    cmp_ = _cmp(carbs=90, gl=30, sodium=900, protein=7.5)  # +100%, +100%, +50%, 50% short
    bd = ca.risk_breakdown(cmp_)
    assert bd["carbs"]["points"] == 30.0 and bd["gl"]["points"] == 40.0
    assert bd["sodium"]["points"] == 10.0 and bd["protein"]["points"] == 5.0
    assert ca.calculate_meal_risk_score(cmp_) == 85


def test_risk_clamped_and_capped():
    cmp_ = _cmp(carbs=500, gl=200, sodium=6000, protein=0)
    bd = ca.risk_breakdown(cmp_)
    assert bd["sodium"]["points"] == 40.0  # capped at 200% * 0.2
    assert ca.calculate_meal_risk_score(cmp_) == 100


def test_resolve_targets_defaults_and_profile():
    t, src = ca.resolve_targets({})
    assert src == "moh_default" and t["carbs_g_per_meal"] == 45
    t, src = ca.resolve_targets({"targets": {"carbs_g_per_meal": 60}})
    assert src == "patient_profile" and t["carbs_g_per_meal"] == 60 and t["sodium_mg_per_meal"] == 600


def test_drug_interactions_glipizide_components_and_strings():
    items = [{"name": "Sayur Campur", "components": ["peria (bitter gourd)", "carrot"]}]
    hits = ca.check_drug_food_interactions(items, ["metformin", "glipizide"])
    assert [(h["medication"], h["food"]) for h in hits] == [("glipizide", "bitter_gourd")]
    hits = ca.check_drug_food_interactions([{"name": "Beer"}], [{"name": "Metformin", "dose": "500mg"}])
    assert hits[0]["medication"] == "Metformin"
    assert ca.check_drug_food_interactions(items, []) == []


def test_rule_based_suggestions_are_meal_specific():
    items = [{"name": "Nasi Lemak", "category": "rice_dish", "nutrition": {"carbs_g": 80}},
             {"name": "Teh Tarik", "category": "drink_sweet", "nutrition": {"carbs_g": 25}}]
    tips = ca.rule_based_suggestions(items, {"carbs": {}, "sodium": {}, "protein": {}})
    assert "Nasi Lemak" in tips[0] and len(tips) == 3
    assert any("sambal" in t for t in tips) and any("protein" in t for t in tips)


def test_swap_suggestions_llm_then_fallback(monkeypatch):
    profile = {"medications": [{"name": "glipizide", "dose": "5mg"}], "age": 58}
    breaches = {"carbs": {"value": 90, "target": 45, "delta_pct": 100.0}}
    items = [{"name": "Nasi Lemak", "portion_g": 350, "category": "rice_dish"}]
    monkeypatch.setattr(ca.openai_tools, "chat_json", lambda *a, **k: {"suggestions": ["Ask for less rice."]})
    assert ca.generate_swap_suggestions(items, breaches, profile, "lunch") == ["Ask for less rice."]
    monkeypatch.setattr(ca.openai_tools, "chat_json", lambda *a, **k: None)
    fb = ca.generate_swap_suggestions(items, breaches, profile, "lunch")
    assert fb and "Nasi Lemak" in fb[0]


def test_node_uses_canonical_profile(monkeypatch, demo_db):
    monkeypatch.setattr(ca.openai_tools, "chat_json", lambda *a, **k: {"suggestions": ["Tip"]})
    out = ca.node({
        "event_type": "meal_upload", "patient_id": "uid_rahman",
        "nutrition_totals": {"carbs_g": 90, "glycemic_load": 30, "sodium_mg": 500, "protein_g": 20},
        "nutrition_per_item": [{"name": "Peria goreng", "components": []}],
    })
    assert out["traffic_light"] == {"carbs": "red", "gl": "red", "sodium": "green", "protein": "green"}
    assert out["risk_score"] == 70
    assert out["risk_breakdown"]["targets_source"] == "patient_profile"
    assert out["risk_breakdown"]["nutrients"]["gl"]["points"] == 40.0
    assert out["drug_interactions"][0]["medication"] == "glipizide"
    assert out["recommendations"] == ["Tip"]


def test_node_skips_without_items():
    out = ca.node({"event_type": "meal_upload", "nutrition_per_item": []})
    assert out["traffic_light"] == {} and out["risk_score"] == 0
