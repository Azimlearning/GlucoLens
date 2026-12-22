"""
Dashboard endpoint.

GET /dashboard/?patient_id= — the caller's own dashboard, or (assigned dietitian only)
a patient's. Cached for a few minutes by the orchestrator; invalidated on writes.
"""
import asyncio

from fastapi import APIRouter, Depends, Query, Request

from backend.agents import orchestrator
from backend.middleware.auth import assert_can_access_patient, require_user
from backend.models.responses import DashboardResponse
from backend.routers.common import envelope, session_id_for

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("", response_model=DashboardResponse, include_in_schema=False)
@router.get("/", response_model=DashboardResponse)
async def get_dashboard(
    request: Request,
    patient_id: str | None = Query(None, description="Defaults to the caller."),
    user: dict = Depends(require_user),
) -> DashboardResponse:
    uid = user["uid"]
    target = patient_id or uid
    if target != uid:
        await asyncio.to_thread(assert_can_access_patient, user, target)
    session_id = session_id_for(request)
    result = await orchestrator.run_pipeline("dashboard_load", {
        "session_id": session_id,
        "user_id": uid,
        "patient_id": target,
    })
    return DashboardResponse(
        **envelope(result, session_id),
        dashboard_payload=result.get("dashboard_payload") or {},
        view_role=result.get("view_role") or user.get("role") or "patient",
        cached=bool(result.get("cached")),
    )
