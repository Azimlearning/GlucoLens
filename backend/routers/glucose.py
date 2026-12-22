"""
Glucose endpoints (patients only).

POST /glucose/entry — persist a reading to patients/{uid}/glucose, then run glucose → alert → dashboard.
"""
import asyncio
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request

from backend.agents import orchestrator
from backend.middleware.auth import require_patient
from backend.middleware.rate_limit import rate_limit
from backend.models.requests import GlucoseEntryRequest
from backend.models.responses import GlucoseEntryResponse
from backend.routers.common import envelope, session_id_for
from backend.tools import firebase_tools
from backend.tools.normalize import now_iso
from backend.tools.profile_tools import parse_timestamp, to_iso

router = APIRouter(prefix="/glucose", tags=["glucose"])

# Allow small client clock skew for "now" readings.
_MAX_FUTURE_SKEW = timedelta(minutes=5)
_UNPROCESSABLE = 422


def _reading_timestamp(raw: str | None) -> str:
    """Validated canonical timestamp for a reading (server time when omitted)."""
    if not raw:
        return now_iso()
    parsed = parse_timestamp(raw)
    if parsed is None:
        raise HTTPException(status_code=_UNPROCESSABLE,
                            detail="timestamp must be an ISO 8601 date-time.")
    if parsed > datetime.now(timezone.utc) + _MAX_FUTURE_SKEW:
        raise HTTPException(status_code=_UNPROCESSABLE,
                            detail="timestamp cannot be in the future.")
    return to_iso(parsed)


@router.post("/entry", response_model=GlucoseEntryResponse, dependencies=[Depends(rate_limit("write"))])
async def log_glucose(body: GlucoseEntryRequest, request: Request,
                      user: dict = Depends(require_patient)) -> GlucoseEntryResponse:
    uid = user["uid"]
    session_id = session_id_for(request)
    reading_id = str(uuid4())
    timestamp = _reading_timestamp(body.timestamp)

    await asyncio.to_thread(firebase_tools.write_glucose_reading, uid, reading_id, {
        "reading_id": reading_id,
        "patient_id": uid,
        "value_mmol": round(body.glucose_value, 2),
        "context":    body.context,
        "timestamp":  timestamp,
        "source":     "manual",
    })

    result = await orchestrator.run_pipeline("glucose_entry", {
        "session_id": session_id,
        "patient_id": uid,
        "user_id": uid,
        "reading_id": reading_id,
        "glucose_value": body.glucose_value,
        "glucose_context": body.context,
        "timestamp": timestamp,
    })
    return GlucoseEntryResponse(
        **envelope(result, session_id),
        reading_id=reading_id,
        glucose_insights=result.get("glucose_insights") or [],
        alerts=result.get("alerts") or [],
    )
