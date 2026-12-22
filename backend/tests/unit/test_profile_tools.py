"""Normalizers must accept the legacy shapes found in the real demo Firestore project."""
from backend.tests.conftest import LEGACY_MEILING_PROFILE, LEGACY_RAHMAN_PROFILE
from backend.tools.profile_tools import (
    complete_meal_item,
    DEFAULT_TARGETS,
    normalize_alert,
    normalize_glucose,
    normalize_meal,
    normalize_misinfo,
    normalize_profile,
    normalize_user,
    parse_timestamp,
    to_iso,
)


def test_legacy_profile_maps_to_canonical_keys():
    p = normalize_profile(LEGACY_RAHMAN_PROFILE)
    assert p["name"] == "Rahman bin Abdullah"
    assert p["sex"] == "male"
    assert p["hba1c"] == 8.2
    assert p["diagnosed"] == 2018
    assert p["dietitian_id"] == p["assigned_dietitian"] == "uid_aisyah"
    assert p["medications"] == [{"name": "metformin", "dose": ""}, {"name": "glipizide", "dose": ""}]
    assert p["allergens"] == []
    assert p["language_preference"] == "en"


def test_legacy_profile_targets_use_moh_defaults_and_daily_fields():
    t = normalize_profile(LEGACY_RAHMAN_PROFILE)["targets"]
    assert t["carbs_g_per_meal"] == 45
    assert t["glycemic_load_per_meal"] == 15
    assert t["sodium_mg_per_meal"] == 600
    assert t["protein_g_per_meal_min"] == 15
    assert t["calories_kcal_daily"] == 1800
    assert t["carbs_g_daily"] == 180


def test_explicit_targets_win_over_defaults():
    t = normalize_profile({**LEGACY_RAHMAN_PROFILE, "targets": {"carbs_g_per_meal": 40, "sodium_mg_per_meal": "500"}})["targets"]
    assert t["carbs_g_per_meal"] == 40
    assert t["sodium_mg_per_meal"] == 500
    assert t["glycemic_load_per_meal"] == DEFAULT_TARGETS["glycemic_load_per_meal"]


def test_allergens_merge_allergies_and_dedupe():
    p = normalize_profile({**LEGACY_MEILING_PROFILE, "allergies": ["Shellfish", "peanut"]})
    assert p["allergens"] == ["shellfish", "peanut"]


def test_new_shape_profile_is_preserved():
    p = normalize_profile({"sex": "female", "hba1c": 7.1, "diagnosed": 2019, "assigned_dietitian": "uid_x",
                           "medications": [{"name": "Metformin", "dose": "500mg BD"}]})
    assert (p["sex"], p["hba1c"], p["diagnosed"], p["dietitian_id"]) == ("female", 7.1, 2019, "uid_x")
    assert p["medications"] == [{"name": "Metformin", "dose": "500mg BD"}]


def test_empty_profile_is_safe():
    p = normalize_profile(None)
    assert p["medications"] == [] and p["allergens"] == [] and p["dietitian_id"] == ""
    assert p["targets"] == DEFAULT_TARGETS


def test_user_name_falls_back_to_display_name():
    assert normalize_user({"displayName": "Encik Rahman"}, "uid_rahman")["name"] == "Encik Rahman"
    u = normalize_user({"name": "Rahman"}, "uid_rahman")
    assert u["displayName"] == "Rahman" and u["uid"] == "uid_rahman" and u["role"] == "patient"


def test_legacy_meal_string_traffic_light_and_risk():
    m = normalize_meal({"name": "Nasi lemak", "timestamp": "2026-05-03T12:30:00+00:00",
                        "traffic_light": "amber", "meal_risk_score": 62, "calories": 644, "carbs_g": 80}, "m1")
    assert m["traffic_light"] == {"overall": "yellow"}
    assert m["risk_score"] == 62.0
    assert m["meal_id"] == "m1"
    assert m["timestamp"] == "2026-05-03T12:30:00Z"
    assert m["nutrition_totals"] == {"calories_kcal": 644.0, "carbs_g": 80.0}
    assert m["meal_items"] == [] and m["meal_type"] == "unspecified"


def test_new_meal_shape_keeps_dict_traffic_light_and_prefers_risk_score():
    tl = {"carbs": "red", "gl": "yellow", "sodium": "green", "protein": "green"}
    m = normalize_meal({"traffic_light": tl, "risk_score": 40, "meal_risk_score": 99,
                        "meal_items": [{"name": "Roti canai"}, {"name": "Teh tarik"}],
                        "nutrition_totals": {"carbs_g": 70}})
    assert m["traffic_light"] == tl
    assert m["risk_score"] == 40.0
    assert m["name"] == "Roti canai, Teh tarik"
    assert m["nutrition_totals"] == {"carbs_g": 70}


def test_legacy_alert_seen_from_read_and_severity_mapping():
    a = normalize_alert({"type": "carbs_g", "severity": "medium", "read": True,
                         "timestamp": "2026-05-03T12:30:00Z"}, "a1")
    assert a["seen"] is True
    assert a["severity"] == "moderate"
    assert a["breach_type"] == "carbs_g"
    assert a["alert_id"] == "a1"
    assert normalize_alert({"severity": "high"})["severity"] == "critical"
    assert normalize_alert({"severity": "low"})["severity"] == "minor"
    assert normalize_alert({})["seen"] is False


def test_glucose_reading_without_context_defaults_to_random():
    r = normalize_glucose({"reading_id": "g1", "value_mmol": 7.84, "timestamp": "2026-05-03T08:00:00+00:00"})
    assert r == {**r, "context": "random", "value_mmol": 7.84, "timestamp": "2026-05-03T08:00:00Z"}


def test_misinfo_entry_defaults():
    e = normalize_misinfo({"id": "q1", "raw_query": "Bitter gourd cures diabetes?", "verdict": "misleading"})
    assert e["query_id"] == "q1" and e["claim"] == "Bitter gourd cures diabetes?"
    assert e["discussed"] is False and e["sources"] == []


def test_timestamp_parsing_mixed_formats():
    a = parse_timestamp("2026-05-03T08:00:00Z")
    b = parse_timestamp("2026-05-03T08:00:00+00:00")
    c = parse_timestamp("2026-05-03T16:00:00+08:00")
    assert a == b == c
    assert parse_timestamp("not a date") is None
    assert to_iso("2026-05-03T08:00:00.123456+00:00") == "2026-05-03T08:00:00.123456Z"


def test_complete_meal_item_recomputes_portion_nutrition_and_adds_match():
    item = complete_meal_item({"name": "Nasi Lemak", "portion_g": 150,
                               "nutrition_per_100g": {"carbs_g": 28, "sodium_mg": 320}})
    assert item["nutrition"] == {"carbs_g": 42.0, "sodium_mg": 480.0}
    assert item["match"] == {}
    kept = complete_meal_item({"name": "x", "nutrition": {"carbs_g": 5}, "match": {"source": "myfcd"}})
    assert kept["nutrition"] == {"carbs_g": 5} and kept["match"] == {"source": "myfcd"}


def test_misinfo_explanation_falls_back_to_verdict_explanation():
    assert normalize_misinfo({"verdict_explanation": "because"})["explanation"] == "because"
    assert normalize_misinfo({"explanation": "own"})["explanation"] == "own"
