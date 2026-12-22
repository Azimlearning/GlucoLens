"""
Misinformation check (patients only).

POST /misinfo/check — misinfo → dashboard. The verdict explanation always ends with the
clinical disclaimer (enforced by the misinfo agent and the orchestrator's fallback).
"""
from fastapi import APIRouter, Depends, Request

from backend.agents import orchestrator
from backend.middleware.auth import require_patient
from backend.middleware.rate_limit import rate_limit
from backend.models.requests import MisinfoRequest
from backend.models.responses import MisinfoResponse
from backend.routers.common import envelope, session_id_for

router = APIRouter(prefix="/misinfo", tags=["misinfo"])


@router.post("/check", response_model=MisinfoResponse, dependencies=[Depends(rate_limit("misinfo"))])
async def check_misinfo(body: MisinfoRequest, request: Request,
                        user: dict = Depends(require_patient)) -> MisinfoResponse:
    uid = user["uid"]
    session_id = session_id_for(request)
    result = await orchestrator.run_pipeline("misinformation_query", {
        "session_id": session_id,
        "patient_id": uid,
        "user_id": uid,
        "raw_query": body.raw_query,
    })
    return MisinfoResponse(
        **envelope(result, session_id),
        query_id=result.get("query_id") or "",
        claim=result.get("claim") or "",
        verdict=result.get("verdict") or "",
        verdict_explanation=result.get("verdict_explanation") or "",
        verdict_confidence=float(result.get("verdict_confidence") or 0),
        patient_risk=result.get("patient_risk") or {},
        disclaimer=result.get("disclaimer") or "",
        evidence_sources=result.get("evidence_sources") or [],
        logged_for_dietitian=bool(result.get("logged_for_dietitian")),
    )
