"""Shared helpers for routers: request session ids and pipeline result envelopes."""
from uuid import uuid4

from fastapi import Request

from backend.agents.orchestrator import blocking_errors, public_errors
from backend.models.state import GlucoLensState


def session_id_for(request: Request) -> str:
    """The id assigned by the request_context middleware (falls back to a fresh uuid)."""
    return getattr(request.state, "session_id", "") or uuid4().hex


def envelope(result: GlucoLensState, session_id: str) -> dict:
    """Common PipelineResponse fields from an orchestrator result (errors sanitized)."""
    return {
        "success": not blocking_errors(result),
        "session_id": result.get("session_id") or session_id,
        "errors": public_errors(result),
        "agent_trace": result.get("agent_trace") or [],
    }
