"""
Patient endpoints.

GET  /patients                                          — dietitian's caseload (dietitians only)
GET  /patients/{patient_id}                             — {user, profile}            (self or assigned dietitian)
GET  /patients/{patient_id}/overview                    — everything for a detail view (self or assigned dietitian)
GET  /patients/{patient_id}/meals?days=90&limit=200     — meal history, newest first   (self or assigned dietitian)
GET  /patients/{patient_id}/glucose?days=30             — glucose readings, newest first (self or assigned dietitian)
GET  /patients/{patient_id}/alerts?limit=50             — alerts, newest first          (self or assigned dietitian)
POST /patients/{patient_id}/misinfo/{query_id}/discussed — mark a misinfo check discussed (assigned dietitian)
"""
from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.agents import orchestrator
from backend.middleware.auth import ROLE_DIETITIAN, require_dietitian, require_patient_access
from backend.tools import firebase_tools, patient_data
from backend.tools.normalize import now_iso
from backend.models.responses import AlertsResponse, PatientGlucoseResponse, PatientMealsResponse
from backend.tools.profile_tools import normalize_user

router = APIRouter(prefix="/patients", tags=["patients"])


@router.get("")
def my_caseload(user: dict = Depends(require_dietitian)) -> dict:
    return {"caseload": patient_data.fetch_caseload(user["uid"])}


@router.get("/{patient_id}")
def patient_detail(patient_id: str, access: dict = Depends(require_patient_access)) -> dict:
    user_doc = firebase_tools.fetch_user(patient_id) or normalize_user(None, patient_id)
    return {"user": user_doc, "profile": access["profile"]}


@router.get("/{patient_id}/overview")
def patient_overview(patient_id: str, _access: dict = Depends(require_patient_access)) -> dict:
    overview = patient_data.build_overview(patient_id)
    if not overview:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail="Patient data is temporarily unavailable. Please retry.")
    return overview


@router.get("/{patient_id}/meals", response_model=PatientMealsResponse)
def patient_meals(patient_id: str, days: int = Query(90, ge=1, le=365), limit: int = Query(200, ge=1, le=500),
                  _access: dict = Depends(require_patient_access)) -> PatientMealsResponse:
    return PatientMealsResponse(meals=patient_data.fetch_recent_meals(patient_id, days=days, limit=limit))


@router.get("/{patient_id}/glucose", response_model=PatientGlucoseResponse)
def patient_glucose(patient_id: str, days: int = Query(30, ge=1, le=365),
                    _access: dict = Depends(require_patient_access)) -> PatientGlucoseResponse:
    return PatientGlucoseResponse(glucose=patient_data.fetch_recent_glucose(patient_id, days=days))


@router.get("/{patient_id}/alerts", response_model=AlertsResponse)
def patient_alerts(patient_id: str, limit: int = Query(50, ge=1, le=200),
                   _access: dict = Depends(require_patient_access)) -> AlertsResponse:
    return AlertsResponse(alerts=patient_data.fetch_recent_alerts(patient_id, limit=limit),
                          unseen=patient_data.count_unseen_alerts(patient_id))


@router.post("/{patient_id}/misinfo/{query_id}/discussed")
def mark_misinfo_discussed(patient_id: str, query_id: str,
                           access: dict = Depends(require_patient_access)) -> dict:
    user = access["user"]
    if user.get("role") != ROLE_DIETITIAN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Only the assigned dietitian can mark a query as discussed.")
    if firebase_tools.fetch_patient_doc(patient_id, "misinfo_log", query_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Query not found.")
    discussed_at = now_iso()
    firebase_tools.merge_patient_doc(patient_id, "misinfo_log", query_id, {
        "discussed": True, "discussed_at": discussed_at, "discussed_by": user["uid"], "seen": True,
    })
    orchestrator.invalidate_dashboard_cache(patient_id, user["uid"])
    return {"success": True, "query_id": query_id, "discussed": True, "discussed_at": discussed_at}
