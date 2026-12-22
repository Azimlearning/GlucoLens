"""Alert agent: dry-run skip, real meal ids, canonical severities, dietitian channel."""
from backend.agents import alert_agent


def _meal_state(**over):
    return {"event_type": "meal_confirm", "patient_id": "uid_rahman", "meal_id": "meal-123",
            "nutrition_totals": {"carbs_g": 90, "glycemic_load": 30, "sodium_mg": 300}, **over}


def test_dry_run_creates_no_alerts(demo_db):
    out = alert_agent.node(_meal_state(event_type="meal_upload", dry_run=True))
    assert out == {"alerts": []}
    assert demo_db.fs.children("patients/uid_rahman/alerts") == {}
    assert demo_db.rtdb.ref("/dashboard").get() is None


def test_meal_confirm_alerts_link_meal_and_reach_dietitian(demo_db):
    out = alert_agent.node(_meal_state())
    alerts = out["alerts"]
    assert {a["breach_type"] for a in alerts} == {"carbs_g", "glycemic_load"}
    for a in alerts:
        assert a["meal_id"] == "meal-123"
        assert a["patient_name"] == "Rahman bin Abdullah"
        assert a["dietitian_id"] == "uid_aisyah"
        assert a["severity"] in ("minor", "moderate", "critical")
        assert a["seen"] is False
    stored = demo_db.fs.children("patients/uid_rahman/alerts")
    assert set(stored) == {a["alert_id"] for a in alerts}
    assert set(demo_db.rtdb.ref("/dashboard/uid_rahman/alerts").get()) == set(stored)
    assert set(demo_db.rtdb.ref("/dashboard/uid_aisyah/alerts").get()) == set(stored)


def test_meal_alert_message_is_readable(demo_db):
    a = next(a for a in alert_agent.node(_meal_state())["alerts"] if a["breach_type"] == "carbs_g")
    assert a["message"] == "Carbohydrates 90.0 g is 100.0% over the 45 g per-meal target"
    assert a["severity"] == "moderate"


def test_glucose_hypo_is_critical_and_links_reading(demo_db):
    out = alert_agent.node({"event_type": "glucose_entry", "patient_id": "uid_rahman",
                            "glucose_value": 3.2, "glucose_context": "fasting", "reading_id": "r1"})
    (a,) = out["alerts"]
    assert a["severity"] == "critical" and a["breach_type"] == "glucose_hypo"
    assert a["reading_id"] == "r1" and a["meal_id"] == ""
    assert "Low blood glucose" in a["message"]


def test_in_range_glucose_creates_no_alert(demo_db):
    assert alert_agent.node({"event_type": "glucose_entry", "patient_id": "uid_rahman",
                             "glucose_value": 6.5})["alerts"] == []


def test_irrelevant_event_is_noop(demo_db):
    assert alert_agent.node({"event_type": "misinformation_query", "patient_id": "uid_rahman"}) == {"alerts": []}


def test_channel_failure_does_not_lose_alert(demo_db, monkeypatch):
    def broken(_alert):
        raise RuntimeError("rtdb down")
    monkeypatch.setattr(alert_agent, "push_to_dashboard_feed", broken)
    out = alert_agent.node(_meal_state())
    assert len(out["alerts"]) == 2 and "errors" not in out
    assert len(demo_db.fs.children("patients/uid_rahman/alerts")) == 2
