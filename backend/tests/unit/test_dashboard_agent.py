"""Dashboard agent: templated summaries, section merging, dietitian view reads caseload once."""
from backend.agents import dashboard_agent as da


def _no_llm(monkeypatch):
    def fail(*a, **k):
        raise AssertionError("LLM must not be called for event updates")
    monkeypatch.setattr(da.openai_tools, "chat_completion", fail)


def test_templated_meal_summary():
    s = da.templated_summary({"latest_meal": {"traffic_light": {"carbs": "red", "gl": "green"},
                                              "risk_score": 42}}, "meal_upload")
    assert "42/100" in s and "carbs" in s
    good = da.templated_summary({"latest_meal": {"traffic_light": {"carbs": "green"}, "risk_score": 0}},
                                "meal_confirm")
    assert good.startswith("Great choice")


def test_meal_event_is_templated_and_pushed(monkeypatch, demo_db):
    _no_llm(monkeypatch)
    state = {"event_type": "meal_confirm", "user_id": "uid_rahman", "patient_id": "uid_rahman",
             "nutrition_per_item": [{"name": "Nasi Lemak"}], "traffic_light": {"carbs": "red"},
             "risk_score": 60, "alerts": [{"alert_id": "a1"}]}
    out = da.node(state)
    payload = out["dashboard_payload"]
    assert out["view_role"] == "patient" and payload["latest_meal"]["name"] == "Nasi Lemak"
    assert demo_db.rtdb.ref("/dashboard/uid_rahman/live").get()["latest_meal"]["risk_score"] == 60


def test_unrelated_event_keeps_previous_sections(monkeypatch, demo_db):
    _no_llm(monkeypatch)
    demo_db.rtdb.ref("/dashboard/uid_rahman/live").set(
        {"view": "patient", "latest_meal": {"name": "Roti Canai", "risk_score": 50}})
    out = da.node({"event_type": "misinformation_query", "user_id": "uid_rahman", "patient_id": "uid_rahman",
                   "verdict": "mixed", "claim": "c", "verdict_explanation": "e"})
    payload = out["dashboard_payload"]
    assert payload["latest_meal"]["name"] == "Roti Canai"
    assert payload["latest_misinfo"]["verdict"] == "mixed"


def test_dry_run_does_not_push(monkeypatch, demo_db):
    _no_llm(monkeypatch)
    out = da.node({"event_type": "meal_upload", "dry_run": True, "user_id": "uid_rahman",
                   "patient_id": "uid_rahman", "nutrition_per_item": [{"name": "Laksa"}],
                   "traffic_light": {"carbs": "green"}})
    assert out["dashboard_payload"]["preview"] is True
    assert demo_db.rtdb.ref("/dashboard/uid_rahman/live").get() is None


def test_dietitian_view_fetches_caseload_once(monkeypatch, demo_db):
    calls = []
    real = da.patient_data.fetch_caseload
    monkeypatch.setattr(da.patient_data, "fetch_caseload", lambda d: calls.append(d) or real(d))
    monkeypatch.setattr(da.openai_tools, "chat_completion", lambda *a, **k: "Two patients need review.")
    demo_db.fs.put("patients/uid_meiling/misinfo_log/q1", {"claim": "x", "verdict": "mixed",
                                                           "timestamp": "2026-12-01T00:00:00Z"})
    out = da.node({"event_type": "dashboard_load", "user_id": "uid_aisyah", "patient_id": "uid_aisyah"})
    p = out["dashboard_payload"]
    assert calls == ["uid_aisyah"] and out["view_role"] == "dietitian"
    assert p["stats"]["patients"] == 2 and p["misinfo_log"][0]["patient_name"] == "Mei Ling Tan"
    assert p["summary"] == "Two patients need review."


def test_dashboard_load_summary_cached(monkeypatch, demo_db):
    calls = []
    monkeypatch.setattr(da.openai_tools, "chat_completion", lambda *a, **k: calls.append(1) or "Hi Rahman.")
    da._summary_cache.clear()
    demo_db.fs.put("patients/uid_rahman/meals/m1", {"timestamp": "2026-12-01T00:00:00Z", "name": "Laksa",
                                                    "risk_score": 30, "traffic_light": "amber"})
    st = {"event_type": "dashboard_load", "user_id": "uid_rahman", "patient_id": "uid_rahman"}
    assert da.node(st)["dashboard_payload"]["summary"] == "Hi Rahman."
    da.node(st)
    assert len(calls) == 1


def test_dietitian_opening_patient_gets_patient_view(monkeypatch, demo_db):
    monkeypatch.setattr(da.openai_tools, "chat_completion", lambda *a, **k: "ok")
    out = da.node({"event_type": "dashboard_load", "user_id": "uid_aisyah", "patient_id": "uid_rahman"})
    assert out["dashboard_payload"]["view"] == "patient" and out["dashboard_payload"]["patient_id"] == "uid_rahman"


def test_localize_stub_identity():
    assert da.localize_strings("hello", "bm") == "hello"


def test_dietitian_opening_a_patient_gets_that_patients_view(monkeypatch, demo_db):
    monkeypatch.setattr(da.openai_tools, "chat_completion", lambda *a, **k: "Steady week.")
    out = da.node({"event_type": "dashboard_load", "user_id": "uid_aisyah", "patient_id": "uid_rahman"})
    assert out["view_role"] == "patient"
    assert out["dashboard_payload"]["view"] == "patient"
    assert "caseload" not in out["dashboard_payload"]
