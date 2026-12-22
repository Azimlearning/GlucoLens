"""Orchestrator: trace recording, error accumulation through LangGraph, skips, timeouts, cache."""
import asyncio
import time

import pytest

from backend.agents import orchestrator
from backend.models.state import merge_unique
from backend.utils.cache import view_state_cache


@pytest.fixture
def fake_pipelines(monkeypatch):
    """Swap PIPELINES for fake nodes; returns a setter."""
    def _set(event_type: str, nodes: list):
        monkeypatch.setitem(orchestrator.PIPELINES, event_type, nodes)
        orchestrator._GRAPH_CACHE.pop(event_type, None)
    yield _set
    orchestrator._GRAPH_CACHE.clear()


def run(state: dict) -> dict:
    return asyncio.run(orchestrator.run(state))


def test_merge_unique_reducer_is_idempotent():
    a = {"agent": "x", "error": "boom"}
    b = {"agent": "y", "error": "bang"}
    assert merge_unique([a], [a, b]) == [a, b]       # legacy "full list + new" form
    assert merge_unique([a], [b]) == [a, b]          # delta form
    assert merge_unique(None, None) == []


def test_trace_records_every_node_and_legacy_error_pattern_does_not_duplicate(fake_pipelines):
    def vision(state):
        return {"meal_items": [{"name": "nasi lemak"}]}

    def nutrition(state):  # legacy agent pattern: returns the whole list + its new error
        return {"nutrition_totals": {}, "errors": (state.get("errors") or []) + [{"agent": "nutrition", "error": "db miss"}]}

    def clinical(state):
        assert state["meal_items"] == [{"name": "nasi lemak"}]
        return {"risk_score": 10, "errors": (state.get("errors") or []) + [{"agent": "clinical", "error": "llm"}]}

    def crash(state):
        raise RuntimeError("kaboom")

    fake_pipelines("meal_upload", [("vision", vision), ("nutrition", nutrition),
                                   ("clinical", clinical), ("alert", crash), ("dashboard", lambda s: {})])
    out = run({"event_type": "meal_upload", "patient_id": "p", "image_base64": "x"})

    assert [t["agent"] for t in out["agent_trace"]] == ["vision", "nutrition", "clinical", "alert", "dashboard"]
    assert [t["status"] for t in out["agent_trace"]] == ["ok", "fallback", "fallback", "error", "ok"]
    assert all(isinstance(t["duration_ms"], int) for t in out["agent_trace"])
    assert out["agent_trace"][3]["note"] == "Alerts could not be delivered right now."   # no raw text
    assert any(e["error"] == "kaboom" for e in out["errors"])  # raw text kept server-side
    assert [e["agent"] for e in out["errors"]] == ["nutrition", "clinical", "alert"]
    assert out["alerts"] == []          # fallback output applied for the crashed node
    assert out["risk_score"] == 10


def test_alert_node_is_skipped_on_dry_run(fake_pipelines):
    called = []
    fake_pipelines("meal_upload", [("vision", lambda s: {}), ("alert", lambda s: called.append(1) or {"alerts": [{"x": 1}]})])
    out = run({"event_type": "meal_upload", "patient_id": "p", "image_base64": "x", "dry_run": True})
    assert called == []
    assert out["alerts"] == []
    assert out["agent_trace"][1]["status"] == "skipped"


def test_node_timeout_becomes_error_with_fallback(fake_pipelines, monkeypatch):
    monkeypatch.setattr(orchestrator.settings, "AGENT_NODE_TIMEOUT_S", 0.05)
    fake_pipelines("glucose_entry", [("glucose", lambda s: time.sleep(0.3) or {"glucose_insights": [1]}),
                                     ("alert", lambda s: {"alerts": []})])
    out = run({"event_type": "glucose_entry", "patient_id": "p", "glucose_value": 5.0})
    assert out["agent_trace"][0]["status"] == "error"
    assert out["glucose_insights"] == []
    assert out["agent_trace"][1]["status"] == "ok"


def test_pipeline_timeout_keeps_partial_results(fake_pipelines, monkeypatch):
    monkeypatch.setattr(orchestrator.settings, "PIPELINE_TIMEOUT_S", 0.2)
    fake_pipelines("misinformation_query", [("misinfo", lambda s: {"verdict": "false"}),
                                            ("dashboard", lambda s: time.sleep(0.5) or {})])
    out = run({"event_type": "misinformation_query", "patient_id": "p", "raw_query": "abc"})
    assert out["verdict"] == "false"
    assert out["agent_trace"][0]["agent"] == "misinfo"
    assert any("Pipeline timeout" in e["error"] for e in out["errors"])


def test_validation_failure_returns_error_without_running(fake_pipelines):
    out = run({"event_type": "meal_confirm", "patient_id": "p"})
    assert out["errors"][0]["agent"] == "orchestrator" and "meal_id" in out["errors"][0]["error"]
    assert out["agent_trace"] == []
    out = run({"event_type": "nope"})
    assert "Unknown event_type" in out["errors"][0]["error"]


def test_meal_confirm_pipeline_is_alert_then_dashboard():
    assert [n for n, _ in orchestrator.PIPELINES["meal_confirm"]] == ["alert", "dashboard"]


def test_misinfo_fallback_keeps_mandatory_disclaimer():
    fb = orchestrator.FALLBACK_OUTPUTS["misinfo"]
    assert fb["verdict_explanation"].endswith(orchestrator.DISCLAIMER_TEXT)
    assert fb["disclaimer"] == orchestrator.DISCLAIMER_TEXT


def test_dashboard_cache_keyed_by_user_and_patient_and_invalidated_by_writes(fake_pipelines):
    calls = []

    def dashboard(state):
        calls.append(state["patient_id"])
        return {"dashboard_payload": {"view": "patient", "for": state["patient_id"]}, "view_role": "patient"}

    fake_pipelines("dashboard_load", [("dashboard", dashboard)])
    fake_pipelines("glucose_entry", [("glucose", lambda s: {})])

    first = run({"event_type": "dashboard_load", "user_id": "d", "patient_id": "p1"})
    second = run({"event_type": "dashboard_load", "user_id": "d", "patient_id": "p1"})
    other = run({"event_type": "dashboard_load", "user_id": "d", "patient_id": "p2"})
    assert calls == ["p1", "p2"]
    assert second["cached"] is True and second["dashboard_payload"]["for"] == "p1"
    assert second["agent_trace"][0]["status"] == "skipped"
    assert other["dashboard_payload"]["for"] == "p2" and not first["cached"]

    run({"event_type": "glucose_entry", "patient_id": "p1", "user_id": "p1", "glucose_value": 6.0})
    assert view_state_cache.get("d|p1") is None
    assert view_state_cache.get("d|p2") is not None


def test_human_review_flag_does_not_count_as_failure(fake_pipelines):
    fake_pipelines("meal_confirm", [("alert", lambda s: {"alerts": [{"severity": "critical"}]})])
    out = run({"event_type": "meal_confirm", "patient_id": "p", "meal_id": "m", "risk_score": 90})
    assert any(e["error"] == "flagged_for_human_review" for e in out["errors"])
    assert orchestrator.blocking_errors(out) == []


def test_meeting_plan_wrapper_traces(monkeypatch):
    monkeypatch.setattr(orchestrator.scheduling_agent, "generate_meeting_plan", lambda pid: {"agenda": [pid]})
    plan, trace = asyncio.run(orchestrator.generate_meeting_plan("p"))
    assert plan == {"agenda": ["p"]} and trace[0]["agent"] == "scheduling" and trace[0]["status"] == "ok"

    def boom(pid):
        raise RuntimeError("llm down")
    monkeypatch.setattr(orchestrator.scheduling_agent, "generate_meeting_plan", boom)
    plan, trace = asyncio.run(orchestrator.generate_meeting_plan("p"))
    assert plan == {} and trace[0]["status"] == "error"


def test_public_errors_never_leak_raw_sdk_text():
    leaky = "Error code: 401 - Incorrect API key provided: sk-proj-****kSEA"
    state = {"errors": [
        {"agent": "vision", "error": leaky, "timestamp": "t"},
        {"agent": "vision", "error": "second failure"},
        {"agent": "orchestrator", "error": "Pipeline timeout: pipeline exceeded 45s timeout"},
        {"agent": "weird_agent", "error": leaky},
        {"agent": "orchestrator", "error": "flagged_for_human_review", "severity": "info"},
    ]}
    out = orchestrator.public_errors(state)
    assert out == [
        {"agent": "vision", "error": "Food recognition is unavailable right now."},
        {"agent": "orchestrator", "error": "The analysis took too long; partial results are shown."},
        {"agent": "weird_agent", "error": "Something went wrong in this step."},
        {"agent": "orchestrator", "error": "flagged_for_human_review", "severity": "info"},
    ]
    assert "sk-proj" not in str(out)


def test_render_report_pdf_delegates_to_report_agent(monkeypatch):
    monkeypatch.setattr(orchestrator.report_agent, "build_report_pdf", lambda pid: b"%PDF " + pid.encode())
    assert orchestrator.render_report_pdf("p1") == b"%PDF p1"
