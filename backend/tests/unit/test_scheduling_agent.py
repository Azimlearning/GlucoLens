"""Scheduling agent: plan validation, data-driven fallback, strict JSON retry."""
from datetime import datetime, timedelta, timezone

from backend.agents import scheduling_agent as sa

GOOD = {"priority": "URGENT", "duration_min": "45", "meeting_date_suggestion": "within 1 week",
        "agenda_items": [{"topic": "Carbs", "duration_min": 15, "talking_points": ["a", ""],
                          "clinical_basis": "MDG 2020"}, {"topic": ""}],
        "key_concerns": ["High carbs"], "recommended_actions": ["Log meals"],
        "dietary_targets_to_review": [{"nutrient": "carbs", "current_avg": "70", "target": 45,
                                       "unit": "g", "status": "OVER"}],
        "follow_up_interval_weeks": 2}


def test_validate_meeting_plan_coerces():
    plan = sa.validate_meeting_plan(GOOD)
    assert plan["priority"] == "urgent" and plan["duration_min"] == 45
    assert len(plan["agenda_items"]) == 1 and plan["agenda_items"][0]["talking_points"] == ["a"]
    assert plan["dietary_targets_to_review"][0] == {"nutrient": "carbs", "current_avg": 70.0, "target": 45.0,
                                                    "unit": "g", "status": "over"}


def test_validate_meeting_plan_rejects_garbage():
    assert sa.validate_meeting_plan(None) is None
    assert sa.validate_meeting_plan({"agenda_items": []}) is None
    assert sa.validate_meeting_plan({"agenda_items": [{"topic": ""}]}) is None


def test_fallback_plan_is_data_driven():
    meals = [{"risk_score": 80, "nutrition_totals": {"carbs_g": 90, "sodium_mg": 900}}] * 3
    readings = [{"value_mmol": 3.2}, {"value_mmol": 3.5}]
    misinfo = [{"claim": "x", "verdict": "mixed", "discussed": False}]
    plan = sa.fallback_meeting_plan({}, meals, readings, [], misinfo)
    assert plan["priority"] == "critical"
    assert any("carbs" in c for c in plan["key_concerns"]) and any("hypoglycaemic" in c for c in plan["key_concerns"])
    assert plan["dietary_targets_to_review"][0]["status"] == "over"


def test_generate_meeting_plan_retries_then_succeeds(monkeypatch, demo_db):
    calls = []

    def fake(system, user, **k):
        calls.append(system)
        return {"nope": True} if len(calls) == 1 else GOOD

    monkeypatch.setattr(sa.openai_tools, "chat_json", fake)
    plan = sa.generate_meeting_plan("uid_rahman")
    assert len(calls) == 2 and plan["fallback"] is False
    assert plan["patient_name"] == "Rahman bin Abdullah" and plan["patient_id"] == "uid_rahman"


def test_generate_meeting_plan_fallback(monkeypatch, demo_db):
    monkeypatch.setattr(sa.openai_tools, "chat_json", lambda *a, **k: None)
    plan = sa.generate_meeting_plan("uid_rahman")
    assert plan["fallback"] is True and plan["agenda_items"]
    assert "metformin" in sa._build_patient_summary({"medications": [{"name": "metformin", "dose": ""}]}, {})


def test_plan_covers_the_whole_14_day_window(monkeypatch):
    """The agenda says "last 14 days", so nothing inside the window may be cut off, and nothing older counted."""
    now = datetime.now(timezone.utc)
    recent = [{"value_mmol": 7.0, "timestamp": (now - timedelta(hours=5 * i)).isoformat()} for i in range(60)]
    old = [{"value_mmol": 7.0, "timestamp": (now - timedelta(days=30)).isoformat()}]
    monkeypatch.setattr(sa.patient_data, "_stream_subcollection", lambda *a, **k: recent + old)
    assert len(sa.fetch_recent_meals("p")) == 60
    assert len(sa.fetch_recent_glucose("p")) == 60
    assert len(sa.fetch_recent_alerts("p")) == 60
