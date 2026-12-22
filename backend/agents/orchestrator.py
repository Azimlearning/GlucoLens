"""
Agent 9 — Orchestrator

Job: Coordinate the multi-agent pipeline. Validates incoming events, selects the
     correct agent sequence, enforces per-node timeouts, handles failures with
     fallback state, records a per-agent execution trace and writes an audit trail.

Public entrypoints:
  - `run(state) -> GlucoLensState`            (never raises)
  - `run_pipeline(event_type, fields)`        (router convenience wrapper)
  - `generate_meeting_plan(patient_id)`       (scheduling agent, traced)
  - `render_report_pdf(patient_id) -> bytes`  (report agent, for direct PDF download)

Pipeline shape per event type is defined in `PIPELINES`. Each agent is a node that
takes the running state and returns a partial dict update — LangGraph merges them.
`errors` and `agent_trace` accumulate through the `merge_unique` reducer (see state.py).
"""
from __future__ import annotations

import asyncio
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Optional
from uuid import uuid4

from langgraph.graph import END, StateGraph

from backend.config import settings
from backend.models.state import (
    EMPTY_STATE,
    EVENT_REQUIREMENTS,
    EVENT_TYPES,
    WRITE_EVENTS,
    GlucoLensState,
)
from backend.tools import firebase_tools
from backend.tools.normalize import now_iso
from backend.tools.prompts import DISCLAIMER_TEXT
from backend.utils import deadline as llm_deadline
from backend.utils.cache import patient_profile_cache, view_state_cache
from backend.utils.logging import agent_logger
from backend.utils.timeout import AgentTimeoutError, with_timeout

from backend.agents import (
    alert_agent,
    clinical_agent,
    dashboard_agent,
    glucose_agent,
    misinfo_agent,
    nutrition_agent,
    report_agent,
    scheduling_agent,
    vision_agent,
)

log = agent_logger("orchestrator")

NodeFn = Callable[[GlucoLensState], dict]

TRACE_OK = "ok"
TRACE_FALLBACK = "fallback"
TRACE_ERROR = "error"
TRACE_SKIPPED = "skipped"


# === Pipeline definitions ===

# Order matters — each agent reads from prior agents' state writes.
PIPELINES: dict[str, list[tuple[str, NodeFn]]] = {
    "meal_upload": [
        ("vision",    vision_agent.node),
        ("nutrition", nutrition_agent.node),
        ("clinical",  clinical_agent.node),
        ("alert",     alert_agent.node),      # skipped when dry_run
        ("dashboard", dashboard_agent.node),
    ],
    "meal_confirm": [
        ("alert",     alert_agent.node),
        ("dashboard", dashboard_agent.node),
    ],
    "glucose_entry": [
        ("glucose",   glucose_agent.node),
        ("alert",     alert_agent.node),
        ("dashboard", dashboard_agent.node),
    ],
    "misinformation_query": [
        ("misinfo",   misinfo_agent.node),
        ("dashboard", dashboard_agent.node),
    ],
    "weekly_report": [
        ("report",    report_agent.node),
        ("dashboard", dashboard_agent.node),
    ],
    "dashboard_load": [
        ("glucose",   glucose_agent.node),     # surface insights on load
        ("dashboard", dashboard_agent.node),
    ],
}


# === Fallback shapes per agent if a node fails ===

FALLBACK_OUTPUTS: dict[str, dict] = {
    "vision":    {"meal_items": [], "unrecognized_items": [{"reason": "agent_failure"}],
                  "recognition_method": "error", "local_candidates": []},
    "nutrition": {"nutrition_totals": {}, "nutrition_per_item": [], "data_source": "error"},
    "clinical":  {"traffic_light": {}, "risk_score": 0, "risk_breakdown": {},
                  "recommendations": [], "drug_interactions": []},
    "glucose":   {"glucose_insights": []},
    "alert":     {"alerts": []},
    "report":    {"pdf_url": ""},
    "dashboard": {"dashboard_payload": {"error": "dashboard_unavailable"},
                  "view_role": "unknown"},
    "misinfo":   {"verdict": "error",
                  "verdict_explanation": (
                      "We couldn't verify this claim right now. Please discuss it with "
                      "your dietitian or doctor.\n\n" + DISCLAIMER_TEXT),
                  "disclaimer": DISCLAIMER_TEXT,
                  "evidence_sources": [],
                  "logged_for_dietitian": False,
                  "patient_risk": {},
                  "verdict_confidence": 0.0},
}

# Safe, user-facing text per agent. Raw exception text (which can contain SDK details such
# as masked API-key tails) stays in server logs and the audit trail only.
PUBLIC_ERROR_MESSAGES: dict[str, str] = {
    "vision":       "Food recognition is unavailable right now.",
    "nutrition":    "Nutrition lookup is unavailable right now.",
    "clinical":     "Clinical scoring is unavailable right now.",
    "glucose":      "Glucose analysis is unavailable right now.",
    "alert":        "Alerts could not be delivered right now.",
    "report":       "The weekly report could not be generated right now.",
    "dashboard":    "The dashboard could not be refreshed right now.",
    "misinfo":      "Claim checking is unavailable right now.",
    "scheduling":   "The meeting plan could not be generated right now.",
    "orchestrator": "Part of the analysis could not be completed.",
}
_GENERIC_ERROR = "Something went wrong in this step."


# === Tools ===

def classify_event(state: GlucoLensState) -> dict:
    """Validate event_type and that all required fields are present.

    Returns:
        {"valid": bool, "event_type": str, "missing": list[str], "reason": str}
    """
    event_type = state.get("event_type", "")
    if event_type not in EVENT_TYPES:
        return {
            "valid": False,
            "event_type": event_type,
            "missing": [],
            "reason": f"Unknown event_type '{event_type}'. Expected one of {EVENT_TYPES}.",
        }
    required = EVENT_REQUIREMENTS.get(event_type, [])
    missing = [f for f in required if state.get(f) in (None, "", [], {})]
    if missing:
        return {
            "valid": False,
            "event_type": event_type,
            "missing": missing,
            "reason": f"Missing required fields for {event_type}: {missing}",
        }
    return {"valid": True, "event_type": event_type, "missing": [], "reason": ""}


def build_agent_pipeline(event_type: str) -> list[tuple[str, NodeFn]]:
    """Return the agent sequence for an event type. Empty list if unknown."""
    return PIPELINES.get(event_type, [])


def skip_reason(agent_name: str, state: GlucoLensState) -> Optional[str]:
    """Why a node should not run for this state, or None to run it."""
    if agent_name == "alert" and state.get("dry_run"):
        return "dry run — alerts are raised when the meal is confirmed"
    return None


def handle_agent_failure(agent_name: str, error: Exception) -> dict:
    """Fallback partial-state update (delta form) for a node that raised or timed out."""
    log.error("agent_failed", agent=agent_name, error=str(error))
    fallback = dict(FALLBACK_OUTPUTS.get(agent_name, {}))
    fallback["errors"] = [{
        "agent": agent_name,
        "error": str(error) or type(error).__name__,
        "timestamp": now_iso(),
    }]
    return fallback


def trace_entry(agent: str, status: str, duration_ms: int, note: str = "") -> dict:
    """One `agent_trace` item for the frontend pipeline UI."""
    entry: dict = {"agent": agent, "status": status, "duration_ms": duration_ms}
    if note:
        entry["note"] = note[:160]
    return entry


def audit_log(session_id: str, payload: dict) -> None:
    """Persist a session-level audit record to Firestore. Never raises."""
    try:
        firebase_tools.write_audit_log(session_id, payload)
    except Exception as e:  # noqa: BLE001
        log.warning("audit_log_failed", error=str(e))


_audit_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="audit")


def audit_log_async(session_id: str, payload: dict) -> None:
    """Fire-and-forget audit write so it never delays the response."""
    try:
        _audit_pool.submit(audit_log, session_id, payload)
    except RuntimeError:  # pool shut down (interpreter exit)
        pass


def human_in_the_loop_check(state: GlucoLensState) -> bool:
    """Flag for human review: critical alerts + risk_score >= 80."""
    risk = state.get("risk_score", 0) or 0
    has_critical = any(
        (a or {}).get("severity") == "critical"
        for a in (state.get("alerts") or [])
    )
    return has_critical and risk >= 80


# === Dashboard view cache (cost optimizer) ===

def _cache_key(user_id: str, patient_id: str) -> str:
    return f"{user_id}|{patient_id}"


def cost_optimizer(state: GlucoLensState) -> dict:
    """Pre-pipeline check for a cached dashboard payload (dashboard_load only).

    Keyed by (user_id, patient_id) so a dietitian viewing a patient never gets a
    different view's payload.
    """
    if state.get("event_type") != "dashboard_load":
        return {"short_circuit": False}
    user_id = state.get("user_id") or ""
    patient_id = state.get("patient_id") or user_id
    cached = view_state_cache.get(_cache_key(user_id, patient_id)) if user_id else None
    if cached:
        return {"short_circuit": True, "cached_payload": cached}
    return {"short_circuit": False}


def invalidate_dashboard_cache(*uids: str) -> int:
    """Drop cached dashboards that involve any of `uids` (as viewer or as patient)."""
    targets = {u for u in uids if u}
    if not targets:
        return 0
    return view_state_cache.delete_where(lambda key: bool(targets & set(key.split("|"))))


def _invalidate_after_write(state: GlucoLensState) -> None:
    patient_id = state.get("patient_id") or ""
    profile = patient_profile_cache.get(patient_id) or {}
    invalidate_dashboard_cache(
        patient_id,
        state.get("user_id") or "",
        profile.get("dietitian_id") or state.get("dietitian_id") or "",
    )


def _is_write_event(state: GlucoLensState) -> bool:
    event = state.get("event_type")
    return event in WRITE_EVENTS or (event == "meal_upload" and not state.get("dry_run"))


# === Node wrapper: timeout, fallback, trace ===

def _new_errors(result: dict, state: GlucoLensState) -> list[dict]:
    """Errors the node added (agents may return the full list or only their delta)."""
    existing = state.get("errors") or []
    return [e for e in (result.get("errors") or []) if e not in existing]


def node_timeout_s(name: str) -> float:
    """Per-node timeout: vision and misinfo get longer (multimodal model / evidence search)."""
    return {
        "vision": settings.VISION_NODE_TIMEOUT_S,
        "misinfo": settings.MISINFO_NODE_TIMEOUT_S,
    }.get(name, settings.AGENT_NODE_TIMEOUT_S)


def _with_llm_deadline(fn: Callable, timeout_s: float) -> Callable:
    """Run `fn` with an LLM deadline just inside `timeout_s`, so its LLM calls give up in time
    for the agent's own fallback to run (see backend/utils/deadline.py)."""
    def _run(*args, **kwargs):
        with llm_deadline.deadline(timeout_s):
            return fn(*args, **kwargs)
    return _run


async def _run_node_with_timeout(name: str, fn: NodeFn, state: GlucoLensState) -> dict:
    """Run a sync agent node off the event loop with a per-node timeout.

    Always returns a delta-form update that includes exactly one `agent_trace` entry.
    """
    reason = skip_reason(name, state)
    if reason:
        return {"agent_trace": [trace_entry(name, TRACE_SKIPPED, 0, reason)]}

    started = time.perf_counter()
    try:
        timeout_s = node_timeout_s(name)
        result = await with_timeout(
            asyncio.to_thread(_with_llm_deadline(fn, timeout_s), state),
            timeout_s=timeout_s,
            label=f"agent.{name}",
        )
        result = dict(result) if isinstance(result, dict) else {}
        new_errors = _new_errors(result, state)
        result["errors"] = new_errors
        status = TRACE_FALLBACK if new_errors else TRACE_OK
        note = public_error_message(name) if new_errors else ""
    except AgentTimeoutError as e:
        result = handle_agent_failure(name, e)
        status, note = TRACE_ERROR, "Timed out — fallback output used."
    except Exception as e:  # noqa: BLE001
        result = handle_agent_failure(name, e)
        status, note = TRACE_ERROR, public_error_message(name)

    duration_ms = int((time.perf_counter() - started) * 1000)
    result["agent_trace"] = [trace_entry(name, status, duration_ms, note)]
    return result


def _make_async_node(name: str, fn: NodeFn) -> Callable:
    """Wrap an agent node so LangGraph can use it as an async node with timeout + fallback."""
    async def _node(state: GlucoLensState) -> dict:
        return await _run_node_with_timeout(name, fn, state)
    _node.__name__ = f"node_{name}"
    return _node


# === LangGraph builders (cached per event type) ===

_GRAPH_CACHE: dict[str, object] = {}


def _build_graph(event_type: str):
    """Build (and cache) a compiled StateGraph for the given event type."""
    if event_type in _GRAPH_CACHE:
        return _GRAPH_CACHE[event_type]

    pipeline = build_agent_pipeline(event_type)
    if not pipeline:
        raise ValueError(f"No pipeline defined for event_type '{event_type}'")

    builder = StateGraph(GlucoLensState)
    for name, fn in pipeline:
        builder.add_node(name, _make_async_node(name, fn))

    # Chain: pipeline[0] -> pipeline[1] -> ... -> END
    builder.set_entry_point(pipeline[0][0])
    for i in range(len(pipeline) - 1):
        builder.add_edge(pipeline[i][0], pipeline[i + 1][0])
    builder.add_edge(pipeline[-1][0], END)

    graph = builder.compile()
    _GRAPH_CACHE[event_type] = graph
    return graph


def _orchestrator_error(message: str) -> dict:
    return {"agent": "orchestrator", "error": message, "timestamp": now_iso()}


async def _execute_graph(state: GlucoLensState) -> GlucoLensState:
    """Stream the graph, keeping the latest full state so a pipeline timeout still
    returns everything (outputs, errors, trace) produced before the cut-off."""
    graph = _build_graph(state["event_type"])
    latest: dict = dict(state)

    async def _consume() -> None:
        nonlocal latest
        async for snapshot in graph.astream(
            state,
            config={"recursion_limit": settings.PIPELINE_RECURSION_LIMIT},
            stream_mode="values",
        ):
            if isinstance(snapshot, dict):
                latest = snapshot

    try:
        await with_timeout(_consume(), timeout_s=settings.PIPELINE_TIMEOUT_S, label="pipeline")
    except AgentTimeoutError as e:
        log.error("orchestrator_pipeline_timeout", error=str(e))
        latest = {**latest, "errors": (latest.get("errors") or []) + [
            _orchestrator_error(f"Pipeline timeout: {e}")]}
    except Exception as e:  # noqa: BLE001
        log.exception("orchestrator_pipeline_failure")
        latest = {**latest, "errors": (latest.get("errors") or []) + [
            _orchestrator_error(f"Pipeline failure: {e}")]}
    return {**state, **latest}


def _audit_payload(state: GlucoLensState, outcome: str, duration_ms: int, **extra) -> dict:
    return {
        "event_type":  state.get("event_type"),
        "session_id":  state.get("session_id"),
        "patient_id":  state.get("patient_id"),
        "user_id":     state.get("user_id"),
        "outcome":     outcome,
        "duration_ms": duration_ms,
        "timestamp":   now_iso(),
        **extra,
    }


# === Public entry: orchestrator.run ===

async def run(input_state: GlucoLensState) -> GlucoLensState:
    """Run the orchestrator end-to-end. Always returns a state — never raises.

    Errors are accumulated in `state["errors"]`; per-agent execution data in
    `state["agent_trace"]`.
    """
    state: GlucoLensState = {**EMPTY_STATE, **(input_state or {})}
    state["session_id"] = state.get("session_id") or uuid4().hex
    state["timestamp"] = state.get("timestamp") or now_iso()
    state["errors"] = list(state.get("errors") or [])
    state["agent_trace"] = list(state.get("agent_trace") or [])

    log.info("orchestrator_start", pipeline_event=state.get("event_type"),
             session_id=state["session_id"])
    started_at = time.perf_counter()

    def _elapsed_ms() -> int:
        return int((time.perf_counter() - started_at) * 1000)

    # 1. Validate
    validation = classify_event(state)
    if not validation["valid"]:
        state["errors"] = state["errors"] + [_orchestrator_error(validation["reason"])]
        audit_log_async(state["session_id"], _audit_payload(
            state, "validation_failed", _elapsed_ms(), reason=validation["reason"]))
        log.warning("orchestrator_validation_failed", reason=validation["reason"])
        return state

    # 2. Cost-optimizer short-circuit (dashboard_load with a fresh cached view)
    optim = cost_optimizer(state)
    if optim.get("short_circuit"):
        payload = optim["cached_payload"]
        state["dashboard_payload"] = payload
        state["view_role"] = payload.get("view", "patient")
        state["cached"] = True
        state["agent_trace"] = [trace_entry("dashboard", TRACE_SKIPPED, 0, "served from cache")]
        audit_log_async(state["session_id"], _audit_payload(state, "cache_hit", _elapsed_ms()))
        log.info("orchestrator_cache_short_circuit", session_id=state["session_id"])
        return state

    # 3. Run the graph (soft overall timeout, partial results kept)
    state = await _execute_graph(state)

    # 4. Cache maintenance
    if _is_write_event(state):
        _invalidate_after_write(state)
    elif state["event_type"] == "dashboard_load" and state.get("dashboard_payload") \
            and not state["dashboard_payload"].get("error"):
        view_state_cache.set(
            _cache_key(state["user_id"], state.get("patient_id") or state["user_id"]),
            state["dashboard_payload"], ttl_s=300)

    # 5. Human-in-the-loop flag
    if human_in_the_loop_check(state):
        state["errors"] = state["errors"] + [{
            **_orchestrator_error("flagged_for_human_review"), "severity": "info"}]
        log.info("orchestrator_human_in_loop", session_id=state["session_id"])

    # 6. Audit (fire-and-forget)
    duration_ms = _elapsed_ms()
    real_errors = blocking_errors(state)
    audit_log_async(state["session_id"], _audit_payload(
        state, "success" if not real_errors else "partial", duration_ms,
        errors=state.get("errors") or [],
        agent_trace=state.get("agent_trace") or [],
        risk_score=state.get("risk_score"),
        verdict=state.get("verdict"),
    ))
    log.info("orchestrator_done", session_id=state["session_id"],
             duration_ms=duration_ms, errors=len(real_errors))
    return state


def public_error_message(agent: str, raw: str = "") -> str:
    """Safe message for an agent failure (never includes exception text)."""
    if agent == "orchestrator":
        if raw.startswith("Pipeline timeout"):
            return "The analysis took too long; partial results are shown."
        if raw.startswith(("Missing required fields", "Unknown event_type")):
            return "The request was incomplete."
    return PUBLIC_ERROR_MESSAGES.get(agent, _GENERIC_ERROR)


def public_errors(state: GlucoLensState) -> list[dict]:
    """`errors` as safe for API responses: {agent, error[, severity]} with mapped messages."""
    out: list[dict] = []
    for e in state.get("errors") or []:
        e = e or {}
        agent = str(e.get("agent") or "orchestrator")
        if e.get("severity") == "info":  # informational flags are our own fixed strings
            out.append({"agent": agent, "error": str(e.get("error", "")), "severity": "info"})
            continue
        entry = {"agent": agent, "error": public_error_message(agent, str(e.get("error") or ""))}
        if entry not in out:
            out.append(entry)
    return out


def blocking_errors(state: GlucoLensState) -> list[dict]:
    """Errors excluding informational flags (e.g. flagged_for_human_review)."""
    return [e for e in (state.get("errors") or []) if (e or {}).get("severity") != "info"]


def run_sync(input_state: GlucoLensState) -> GlucoLensState:
    """Synchronous wrapper for `run()`. Useful for scripts and CLI usage."""
    return asyncio.run(run(input_state))


async def run_pipeline(event_type: str, fields: dict) -> GlucoLensState:
    """Convenience wrapper used by routers: merges event_type + fields into state and runs."""
    return await run({**fields, "event_type": event_type})


# === Non-graph agent calls (still routed through the orchestrator) ===

async def generate_meeting_plan(patient_id: str) -> tuple[dict, list[dict]]:
    """Run the scheduling agent with a timeout. Returns (meeting_plan, agent_trace)."""
    started = time.perf_counter()
    try:
        plan = await with_timeout(
            asyncio.to_thread(_with_llm_deadline(scheduling_agent.generate_meeting_plan,
                                                 settings.SCHEDULING_TIMEOUT_S), patient_id),
            timeout_s=settings.SCHEDULING_TIMEOUT_S + 5, label="agent.scheduling")
        status, note = TRACE_OK, ""
        if isinstance(plan, dict) and plan.get("fallback"):
            status = TRACE_FALLBACK
    except Exception as e:  # noqa: BLE001
        log.error("meeting_plan_failed", error=str(e))
        plan, status, note = {}, TRACE_ERROR, public_error_message("scheduling")
    duration_ms = int((time.perf_counter() - started) * 1000)
    return (plan if isinstance(plan, dict) else {}), [
        trace_entry("scheduling", status, duration_ms, note)]


def render_report_pdf(patient_id: str) -> bytes:
    """Weekly PDF bytes for direct download (no Storage upload). Blocking — run in a thread."""
    return report_agent.build_report_pdf(patient_id)


def rescore_meal(patient_id: str, items: list[dict]) -> Optional[dict]:
    """Recompute totals and the clinical score for a meal the patient edited before saving.

    Deterministic (no LLM): nutrition totals from each item's per-100 g values × portion, then
    the Clinical agent's traffic light, risk score, breakdown and drug-food interactions.
    Returns None when the items carry no per-100 g data (the client's analysed values are kept).
    """
    if not items or not any(isinstance(i, dict) and i.get("nutrition_per_100g") for i in items):
        return None
    totals = nutrition_agent.aggregate_meal_totals(items)
    scored = clinical_agent.score_meal(patient_id, items, totals)
    return {
        "nutrition_totals": totals,
        "traffic_light": scored["traffic_light"],
        "risk_score": float(scored["risk_score"]),
        "risk_breakdown": scored["risk_breakdown"],
        "drug_interactions": scored["drug_interactions"],
    }

