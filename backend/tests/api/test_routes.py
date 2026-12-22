"""HTTP contract tests (offline): auth rules, status codes and side effects per route.

The orchestrator is replaced by a recorder so no agent/LLM code runs; Firestore and RTDB
are the in-memory fakes from conftest.
"""
import pytest
from fastapi.testclient import TestClient

from backend.agents import orchestrator
from backend.config import APP_VERSION
from backend.main import app
from backend.tests.conftest import bearer

API = "/api/v1"
IMG = "A" * 200


class PipelineRecorder:
    def __init__(self):
        self.calls: list[tuple[str, dict]] = []
        self.outputs: dict[str, dict] = {}

    async def __call__(self, event_type: str, fields: dict) -> dict:
        self.calls.append((event_type, fields))
        out = {"session_id": fields.get("session_id", ""), "errors": [],
               "agent_trace": [{"agent": "dashboard", "status": "ok", "duration_ms": 3}],
               **self.outputs.get(event_type, {})}
        if event_type == "meal_confirm" and "alerts" not in out:
            out["alerts"] = [{"alert_id": "a1", "meal_id": fields["meal_id"], "severity": "moderate"}]
        return out

    def events(self) -> list[str]:
        return [e for e, _ in self.calls]


@pytest.fixture
def pipeline(monkeypatch) -> PipelineRecorder:
    rec = PipelineRecorder()
    monkeypatch.setattr(orchestrator, "run_pipeline", rec)
    return rec


@pytest.fixture
def client(demo_db, pipeline) -> TestClient:
    return TestClient(app, raise_server_exceptions=False)


# --- health & auth -----------------------------------------------------------

def test_health_is_public(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "service": "glucolens-api", "version": APP_VERSION}
    assert r.headers["X-Request-ID"]


def test_missing_token_is_401(client):
    r = client.get(f"{API}/alerts/recent")
    assert r.status_code == 401 and "detail" in r.json()


def test_invalid_token_is_401(client, monkeypatch):
    def reject(_token):
        raise ValueError("bad token")
    monkeypatch.setattr(orchestrator.firebase_tools, "verify_id_token", reject)
    assert client.get(f"{API}/alerts/recent", headers=bearer("x")).status_code == 401


# --- meals ---------------------------------------------------------------------

def test_dry_run_upload_writes_nothing(client, pipeline, demo_db):
    pipeline.outputs["meal_upload"] = {
        "nutrition_per_item": [{"name": "Nasi lemak"}], "nutrition_totals": {"carbs_g": 80},
        "traffic_light": {"carbs": "red", "gl": "red", "sodium": "green", "protein": "green"},
        "risk_score": 55, "unrecognized_items": [], "data_source": "nutrition_db", "recognition_method": "gpt4o",
    }
    r = client.post(f"{API}/meals/upload", json={"image_base64": "data:image/jpeg;base64," + IMG,
                                                  "meal_type": "lunch"}, headers=bearer("uid_rahman"))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["meal_id"] == "" and body["alerts"] == []
    assert body["agent_trace"][0]["agent"] == "dashboard"
    assert body["data_source"] == "nutrition_db" and body["risk_score"] == 55
    event, fields = pipeline.calls[0]
    assert event == "meal_upload" and fields["dry_run"] is True and fields["image_base64"] == IMG
    assert demo_db.fs.children("patients/uid_rahman/meals") == {}


def test_non_dry_run_upload_persists_meal_with_pipeline_meal_id(client, pipeline, demo_db):
    pipeline.outputs["meal_upload"] = {"nutrition_per_item": [{"name": "Roti canai"}], "risk_score": 20}
    r = client.post(f"{API}/meals/upload", json={"image_base64": IMG, "dry_run": False},
                    headers=bearer("uid_rahman"))
    meal_id = r.json()["meal_id"]
    assert meal_id and pipeline.calls[0][1]["meal_id"] == meal_id
    assert demo_db.fs.get(f"patients/uid_rahman/meals/{meal_id}")["name"] == "Roti canai"


def test_dietitian_cannot_upload_meals(client):
    r = client.post(f"{API}/meals/upload", json={"image_base64": IMG}, headers=bearer("uid_aisyah"))
    assert r.status_code == 403


def test_confirm_saves_meal_then_runs_alert_pipeline(client, pipeline, demo_db):
    payload = {"meal_name": "Nasi lemak", "meal_type": "lunch", "nutrition_totals": {"carbs_g": 80},
               "traffic_light": {"carbs": "red"}, "risk_score": 55, "applied_swaps": ["Half rice"],
               "risk_breakdown": {"total": 55, "nutrients": {"carbs": {"points": 30}}},
               "meal_items": [{"name": "Nasi Lemak", "portion_g": 200, "nutrition_per_100g": {"carbs_g": 28},
                               "match": {"source": "myfcd", "matched_name": "Nasi Lemak"}}]}
    r = client.post(f"{API}/meals/confirm", json=payload, headers=bearer("uid_rahman"))
    assert r.status_code == 200, r.text
    body = r.json()
    meal_id = body["meal_id"]
    assert body["success"] is True and body["alerts"][0]["meal_id"] == meal_id
    saved = demo_db.fs.get(f"patients/uid_rahman/meals/{meal_id}")
    assert saved["name"] == "Nasi lemak" and saved["swap_suggestions"] == ["Half rice"]
    # Rescored from the saved portion (200 g × 28 g/100 g = 56 g carbs), not the client's 80 g / 55.
    assert saved["nutrition_totals"]["carbs_g"] == 56.0 and body["nutrition_totals"]["carbs_g"] == 56.0
    assert saved["risk_score"] == body["risk_score"] == saved["risk_breakdown"]["total"]
    assert body["risk_breakdown"]["total"] == saved["risk_breakdown"]["total"] != 55
    assert body["traffic_light"] == saved["traffic_light"] and body["traffic_light"]
    assert saved["meal_items"][0]["nutrition"] == {"carbs_g": 56.0}
    assert saved["meal_items"][0]["match"]["source"] == "myfcd"
    event, fields = pipeline.calls[0]
    assert event == "meal_confirm" and fields["meal_id"] == meal_id and fields["patient_id"] == "uid_rahman"


def test_confirm_keeps_analysed_scores_when_items_lack_per_100g(client, pipeline, demo_db):
    payload = {"meal_name": "Kuih", "meal_type": "snack", "nutrition_totals": {"carbs_g": 30},
               "traffic_light": {"carbs": "yellow"}, "risk_score": 42,
               "risk_breakdown": {"total": 42}, "meal_items": [{"name": "Kuih Lapis", "portion_g": 60}]}
    r = client.post(f"{API}/meals/confirm", json=payload, headers=bearer("uid_rahman"))
    assert r.status_code == 200, r.text
    body = r.json()
    saved = demo_db.fs.get(f"patients/uid_rahman/meals/{body['meal_id']}")
    assert body["risk_score"] == saved["risk_score"] == 42
    assert saved["nutrition_totals"] == {"carbs_g": 30} and body["traffic_light"] == {"carbs": "yellow"}


def test_get_and_delete_meal(client, demo_db):
    demo_db.fs.put("patients/uid_rahman/meals/m1", {"name": "Legacy", "traffic_light": "amber",
                                                    "meal_risk_score": 40, "timestamp": "2026-05-01T00:00:00+00:00"})
    r = client.get(f"{API}/meals/m1", headers=bearer("uid_rahman"))
    assert r.status_code == 200 and r.json()["meal"]["traffic_light"] == {"overall": "yellow"}
    assert client.get(f"{API}/meals/missing", headers=bearer("uid_rahman")).status_code == 404
    assert client.delete(f"{API}/meals/m1", headers=bearer("uid_rahman")).status_code == 204
    assert demo_db.fs.get("patients/uid_rahman/meals/m1") is None
    assert client.delete(f"{API}/meals/m1", headers=bearer("uid_rahman")).status_code == 404


# --- glucose -----------------------------------------------------------------

def test_glucose_entry_persists_reading_before_pipeline(client, pipeline, demo_db):
    r = client.post(f"{API}/glucose/entry", json={"glucose_value": 11.6, "context": "post_meal"},
                    headers=bearer("uid_rahman"))
    assert r.status_code == 200, r.text
    reading_id = r.json()["reading_id"]
    saved = demo_db.fs.get(f"patients/uid_rahman/glucose/{reading_id}")
    assert saved["value_mmol"] == 11.6 and saved["context"] == "post_meal" and saved["timestamp"].endswith("Z")
    event, fields = pipeline.calls[0]
    assert event == "glucose_entry" and fields["reading_id"] == reading_id


@pytest.mark.parametrize("body", [
    {"glucose_value": 0.5}, {"glucose_value": 40}, {"glucose_value": 6, "context": "bedtime"},
    {"glucose_value": 6, "timestamp": "yesterday"}, {"glucose_value": 6, "timestamp": "2999-01-01T00:00:00Z"},
])
def test_glucose_entry_validation(client, body, demo_db):
    r = client.post(f"{API}/glucose/entry", json=body, headers=bearer("uid_rahman"))
    assert r.status_code == 422
    assert demo_db.fs.children("patients/uid_rahman/glucose") == {}


# --- misinfo / reports / scheduling --------------------------------------------

def test_misinfo_returns_claim_and_query_id(client, pipeline):
    pipeline.outputs["misinformation_query"] = {"claim": "Bitter gourd cures T2D", "query_id": "q1",
                                                "verdict": "false", "disclaimer": "d", "logged_for_dietitian": True}
    r = client.post(f"{API}/misinfo/check", json={"raw_query": "Does bitter gourd cure diabetes?"},
                    headers=bearer("uid_rahman"))
    assert r.status_code == 200
    assert r.json()["query_id"] == "q1" and r.json()["claim"] == "Bitter gourd cures T2D"


def test_report_routes_access(client, pipeline, monkeypatch):
    monkeypatch.setattr(orchestrator, "render_report_pdf", lambda pid: b"%PDF-1.4 " + pid.encode())
    pipeline.outputs["weekly_report"] = {"pdf_url": "https://example/x.pdf"}
    assert client.post(f"{API}/reports/weekly", headers=bearer("uid_rahman")).json()["pdf_url"]
    r = client.get(f"{API}/reports/download/uid_rahman", headers=bearer("uid_aisyah"))
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert r.content.endswith(b"uid_rahman")
    assert client.post(f"{API}/reports/weekly/uid_rahman", headers=bearer("uid_aisyah")).status_code == 200
    assert pipeline.calls[-1][1] == {**pipeline.calls[-1][1], "patient_id": "uid_rahman", "user_id": "uid_aisyah"}
    assert client.get(f"{API}/reports/download/uid_rahman", headers=bearer("uid_other_dietitian")).status_code == 403
    assert client.get(f"{API}/reports/download/uid_rahman", headers=bearer("uid_meiling")).status_code == 403


def test_meeting_plan_access(client, monkeypatch):
    async def fake_plan(pid):
        return {"agenda": ["review carbs"]}, [{"agent": "scheduling", "status": "ok", "duration_ms": 5}]
    monkeypatch.setattr(orchestrator, "generate_meeting_plan", fake_plan)
    r = client.post(f"{API}/scheduling/meeting-plan/uid_rahman", headers=bearer("uid_aisyah"))
    assert r.status_code == 200 and r.json()["meeting_plan"] == {"agenda": ["review carbs"]}
    assert client.post(f"{API}/scheduling/meeting-plan/uid_rahman", headers=bearer("uid_stranger")).status_code == 403


# --- dashboard ----------------------------------------------------------------

def test_dashboard_access_rules(client, pipeline):
    pipeline.outputs["dashboard_load"] = {"dashboard_payload": {"view": "patient"}, "view_role": "patient"}
    assert client.get(f"{API}/dashboard/", headers=bearer("uid_rahman")).status_code == 200
    assert pipeline.calls[-1][1]["patient_id"] == "uid_rahman"
    assert client.get(f"{API}/dashboard", headers=bearer("uid_rahman")).status_code == 200  # no redirect
    assert client.get(f"{API}/dashboard/?patient_id=uid_rahman", headers=bearer("uid_aisyah")).status_code == 200
    assert client.get(f"{API}/dashboard/?patient_id=uid_rahman", headers=bearer("uid_meiling")).status_code == 403
    assert client.get(f"{API}/dashboard/?patient_id=uid_rahman", headers=bearer("uid_other_dietitian")).status_code == 403


# --- patients -----------------------------------------------------------------

def test_caseload_is_dietitian_only(client):
    r = client.get(f"{API}/patients", headers=bearer("uid_aisyah"))
    assert r.status_code == 200
    assert {p["patient_id"] for p in r.json()["caseload"]} == {"uid_rahman", "uid_meiling"}
    assert client.get(f"{API}/patients", headers=bearer("uid_rahman")).status_code == 403


def test_patient_detail_and_overview(client):
    r = client.get(f"{API}/patients/uid_rahman", headers=bearer("uid_aisyah"))
    assert r.status_code == 200
    assert r.json()["user"]["name"] == "Rahman bin Abdullah" and r.json()["profile"]["hba1c"] == 8.2
    r = client.get(f"{API}/patients/uid_rahman/overview", headers=bearer("uid_rahman"))
    assert r.status_code == 200 and set(r.json()["stats"]) == {
        "avg_risk", "meals_count", "avg_glucose", "time_in_range_pct", "alerts_unseen"}
    assert client.get(f"{API}/patients/uid_rahman/overview", headers=bearer("uid_stranger")).status_code == 403
    assert client.get(f"{API}/patients/uid_nobody", headers=bearer("uid_aisyah")).status_code == 404


def test_misinfo_discussed(client, demo_db):
    demo_db.fs.put("patients/uid_rahman/misinfo_log/q1", {"claim": "x", "seen": False})
    url = f"{API}/patients/uid_rahman/misinfo/q1/discussed"
    assert client.post(url, headers=bearer("uid_rahman")).status_code == 403
    r = client.post(url, headers=bearer("uid_aisyah"))
    assert r.status_code == 200
    doc = demo_db.fs.get("patients/uid_rahman/misinfo_log/q1")
    assert doc["discussed"] is True and doc["discussed_by"] == "uid_aisyah" and doc["claim"] == "x"
    assert client.post(f"{API}/patients/uid_rahman/misinfo/nope/discussed",
                       headers=bearer("uid_aisyah")).status_code == 404


# --- alerts ---------------------------------------------------------------------

def test_alerts_seen_patient_and_dietitian(client, demo_db):
    fs, rtdb = demo_db.fs, demo_db.rtdb
    fs.put("patients/uid_rahman/alerts/a1", {"severity": "moderate", "seen": False})
    fs.put("patients/uid_rahman/alerts/a2", {"severity": "critical", "read": False})
    rtdb.ref("/dashboard/uid_aisyah/alerts/a2").set({"alert_id": "a2", "seen": False})

    r = client.post(f"{API}/alerts/seen", json={"alert_ids": ["a1", "ghost"]}, headers=bearer("uid_rahman"))
    assert r.status_code == 200 and r.json()["updated"] == 1
    assert fs.get("patients/uid_rahman/alerts/a1")["seen"] is True
    assert fs.get("patients/uid_rahman/alerts/ghost") is None            # no stub docs created
    assert rtdb.ref("/dashboard/uid_rahman/alerts").get() is None       # no stub feed entries

    r = client.post(f"{API}/alerts/seen", json={"alert_ids": ["a2"]}, headers=bearer("uid_aisyah"))
    assert r.json() == {"success": True, "updated": 1, "feed_updated": 1}
    assert fs.get("patients/uid_rahman/alerts/a2")["seen"] is True
    assert rtdb.ref("/dashboard/uid_aisyah/alerts/a2/seen").get() is True

    assert client.post(f"{API}/alerts/seen", json={"alert_ids": []}, headers=bearer("uid_rahman")).status_code == 422


def test_recent_alerts_normalized(client, demo_db):
    demo_db.fs.put("patients/uid_rahman/alerts/a1", {"severity": "medium", "read": True, "timestamp": "2026-05-01T00:00:00Z"})
    r = client.get(f"{API}/alerts/recent?limit=5", headers=bearer("uid_rahman"))
    (a,) = r.json()["alerts"]
    assert a["severity"] == "moderate" and a["seen"] is True
    assert client.get(f"{API}/alerts/recent?limit=0", headers=bearer("uid_rahman")).status_code == 422


# --- error handling -------------------------------------------------------------

def test_unhandled_error_shape_and_cors(client, pipeline, monkeypatch):
    async def crash(*_a, **_k):
        raise RuntimeError("secret internals")
    monkeypatch.setattr(orchestrator, "run_pipeline", crash)
    monkeypatch.setattr(orchestrator.settings, "APP_ENV", "production")
    r = client.post(f"{API}/misinfo/check", json={"raw_query": "hello there"},
                    headers={**bearer("uid_rahman"), "Origin": "http://localhost:3000", "X-Session-ID": "sess-1"})
    assert r.status_code == 500
    assert r.json() == {"success": False, "error": "Internal server error", "session_id": "sess-1"}
    assert r.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert r.headers["X-Session-ID"] == "sess-1"


def test_unhandled_error_includes_message_in_development(client, monkeypatch):
    async def crash(*_a, **_k):
        raise RuntimeError("visible in dev")
    monkeypatch.setattr(orchestrator, "run_pipeline", crash)
    monkeypatch.setattr(orchestrator.settings, "APP_ENV", "development")
    r = client.post(f"{API}/misinfo/check", json={"raw_query": "hello there"}, headers=bearer("uid_rahman"))
    assert r.status_code == 500 and "visible in dev" in r.json()["message"]


# --- history endpoints / sanitized errors -------------------------------------------

def test_patient_history_endpoints(client, demo_db):
    from datetime import datetime, timedelta, timezone
    now = datetime.now(timezone.utc)
    iso = lambda dt: dt.isoformat().replace("+00:00", "Z")  # noqa: E731
    fs = demo_db.fs
    fs.put("patients/uid_rahman/meals/recent", {"name": "A", "risk_score": 10, "timestamp": iso(now - timedelta(days=1))})
    fs.put("patients/uid_rahman/meals/old", {"name": "B", "traffic_light": "red", "timestamp": iso(now - timedelta(days=60))})
    fs.put("patients/uid_rahman/meals/ancient", {"name": "C", "timestamp": iso(now - timedelta(days=200))})
    fs.put("patients/uid_rahman/glucose/g1", {"value_mmol": 7.0, "timestamp": iso(now - timedelta(days=2))})
    fs.put("patients/uid_rahman/glucose/g2", {"value_mmol": 9.0, "timestamp": iso(now - timedelta(days=40))})
    fs.put("patients/uid_rahman/alerts/a1", {"severity": "medium", "seen": False, "timestamp": iso(now)})

    r = client.get(f"{API}/patients/uid_rahman/meals", headers=bearer("uid_aisyah"))
    assert [m["meal_id"] for m in r.json()["meals"]] == ["recent", "old"]
    assert r.json()["meals"][1]["traffic_light"] == {"overall": "red"}
    r = client.get(f"{API}/patients/uid_rahman/meals?days=365&limit=2", headers=bearer("uid_rahman"))
    assert len(r.json()["meals"]) == 2
    r = client.get(f"{API}/patients/uid_rahman/glucose", headers=bearer("uid_rahman"))
    assert [g["reading_id"] for g in r.json()["glucose"]] == ["g1"]
    r = client.get(f"{API}/patients/uid_rahman/alerts?limit=5", headers=bearer("uid_aisyah"))
    assert r.json()["unseen"] == 1 and r.json()["alerts"][0]["severity"] == "moderate"
    for path in ("meals", "glucose", "alerts"):
        assert client.get(f"{API}/patients/uid_rahman/{path}", headers=bearer("uid_meiling")).status_code == 403
        assert client.get(f"{API}/patients/uid_rahman/{path}", headers=bearer("uid_other_dietitian")).status_code == 403
    assert client.get(f"{API}/patients/uid_rahman/meals?limit=9999", headers=bearer("uid_rahman")).status_code == 422


def test_dietitian_recent_alerts_merges_caseload(client, demo_db):
    demo_db.fs.put("patients/uid_rahman/alerts/a1", {"severity": "critical", "seen": False, "timestamp": "2026-12-01T00:00:00Z"})
    demo_db.fs.put("patients/uid_meiling/alerts/a2", {"severity": "minor", "seen": True, "timestamp": "2026-12-02T00:00:00Z"})
    r = client.get(f"{API}/alerts/recent", headers=bearer("uid_aisyah"))
    assert [a["alert_id"] for a in r.json()["alerts"]] == ["a2", "a1"] and r.json()["unseen"] == 1


def test_pipeline_errors_are_sanitized_in_responses(client, pipeline):
    pipeline.outputs["misinformation_query"] = {
        "errors": [{"agent": "misinfo", "error": "Error code: 401 - Incorrect API key provided: sk-proj-***kSEA"}]}
    r = client.post(f"{API}/misinfo/check", json={"raw_query": "is honey ok?"}, headers=bearer("uid_rahman"))
    assert r.json()["errors"] == [{"agent": "misinfo", "error": "Claim checking is unavailable right now."}]
    assert r.json()["success"] is False and "sk-proj" not in r.text


def test_firestore_quota_exhaustion_is_503_with_retry_after(client, monkeypatch):
    from google.api_core.exceptions import ResourceExhausted
    from backend.tools import patient_data

    def quota(*_a, **_k):
        raise ResourceExhausted("Quota exceeded.")
    monkeypatch.setattr(patient_data, "fetch_recent_alerts", quota)
    r = client.get(f"{API}/alerts/recent", headers=bearer("uid_rahman"))
    assert r.status_code == 503
    assert r.headers.get("Retry-After") == "300"
    body = r.json()
    assert body["success"] is False and "usage limit" in body["detail"]


def test_rate_limited_route_returns_429_when_enabled(client, monkeypatch):
    from backend.middleware import rate_limit as rl
    monkeypatch.setattr(rl.settings, "RATE_LIMITS_ENABLED", True)
    monkeypatch.setitem(rl.LIMITS, "misinfo", rl.Limit("health-claim checks", per_visitor=1, window_s=600, per_day=50))
    rl.reset()
    try:
        body = {"raw_query": "Bitter gourd cures diabetes"}
        first = client.post(f"{API}/misinfo/check", json=body, headers=bearer("uid_rahman"))
        assert first.status_code == 200
        second = client.post(f"{API}/misinfo/check", json=body, headers=bearer("uid_rahman"))
        assert second.status_code == 429
        assert "health-claim checks" in second.json()["detail"]
        assert int(second.headers["Retry-After"]) > 0
    finally:
        rl.reset()
