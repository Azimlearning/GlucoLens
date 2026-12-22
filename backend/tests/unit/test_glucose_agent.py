"""Glucose agent: reading classification, trigger-food detection, population matching."""
from datetime import datetime, timedelta, timezone

import pytest

from backend.agents import glucose_agent as ga


def _iso(dt):
    return dt.isoformat().replace("+00:00", "Z")


@pytest.mark.parametrize("value,ctx,status", [
    (2.5, "random", "very_low"), (3.5, "fasting", "low"), (6.5, "fasting", "in_range"),
    (7.5, "fasting", "high"), (8.0, "post_meal", "in_range"), (9.5, "random", "in_range"),
    (12.0, "post_meal", "very_high"), (6.0, "bogus", "in_range"),
])
def test_classify_reading(value, ctx, status):
    assert ga.classify_reading(value, ctx)["status"] == status


def test_reading_insight_mentions_hypo_risk_for_sulfonylurea():
    ins = ga.reading_insight(3.4, "pre_meal", {"medications": [{"name": "glipizide", "dose": ""}]})
    assert ins["kind"] == "reading" and ins["severity"] == "high"
    assert "medication" in ins["action"]
    calm = ga.reading_insight(6.0, "fasting", {})
    assert calm["severity"] == "low" and "within" in calm["headline"]


def test_trend_insight_needs_three_readings():
    assert ga.trend_insight([{"value_mmol": 6}, {"value_mmol": 7}]) is None
    t = ga.trend_insight([{"value_mmol": v} for v in (6, 7, 12, 3.5)])
    assert t["time_in_range_pct"] == 50 and t["severity"] == "medium"


def _meal_with_readings(base, dish, pre, post):
    meal = {"meal_id": f"m{base.isoformat()}", "timestamp": _iso(base), "meal_items": [{"name": dish}]}
    readings = [{"value_mmol": pre, "timestamp": _iso(base - timedelta(minutes=10))},
                {"value_mmol": post, "timestamp": _iso(base + timedelta(minutes=120))}]
    return meal, readings


def test_correlation_and_trigger_detection():
    start = datetime(2026, 12, 1, 12, tzinfo=timezone.utc)
    meals, readings = [], []
    spec = [("Nasi Lemak", 6, 11), ("nasi lemak", 6, 10.5), ("Ikan Bakar", 6, 7), ("Ikan bakar", 6, 6.8),
            ("Roti Canai", 6, 9), ("Roti canai", 6, 9.2)]
    for i, (dish, pre, post) in enumerate(spec):
        m, r = _meal_with_readings(start + timedelta(days=i), dish, pre, post)
        meals.append(m)
        readings += r
    corr = ga.correlate_meal_glucose(meals, readings)
    assert len(corr) == 6 and corr[0]["delta_mmol"] == 5.0
    triggers = ga.detect_trigger_foods(corr)
    assert [t["dish"] for t in triggers] == ["Nasi Lemak"]
    assert triggers[0]["occurrences"] == 2


@pytest.mark.parametrize("dish,key", [
    ("Nasi Lemak", "nasi_lemak"), ("Char Kway Teow", "char_kuey_teow"),
    ("Roti Canai", "roti_canai_plain"), ("Hainanese Chicken Rice", "chicken_rice"), ("Pizza", None),
])
def test_population_key(dish, key):
    assert ga.population_key(dish) == key


def test_insight_card_shape():
    cmp_ = ga.compare_to_population_average(4.2, "Nasi Lemak")
    card = ga.generate_insight_card({"dish": "Nasi Lemak", "occurrences": 3, "avg_delta_mmol": 4.2}, cmp_)
    assert card["kind"] == "trigger_food" and card["severity"] == "high" and "50.0%" in card["headline"]


def test_node_glucose_entry_reading_first(demo_db):
    now = datetime.now(timezone.utc)
    for i, v in enumerate((6.0, 7.0, 8.0)):
        demo_db.fs.put(f"patients/uid_rahman/glucose/r{i}",
                       {"value_mmol": v, "timestamp": _iso(now - timedelta(hours=i + 1))})
    out = ga.node({"event_type": "glucose_entry", "patient_id": "uid_rahman",
                   "glucose_value": 12.5, "glucose_context": "post_meal"})
    kinds = [i["kind"] for i in out["glucose_insights"]]
    assert kinds[0] == "reading" and "trend" in kinds
    assert out["glucose_insights"][0]["status"] == "very_high"


def test_node_ignores_other_events():
    assert ga.node({"event_type": "meal_upload"}) == {}
