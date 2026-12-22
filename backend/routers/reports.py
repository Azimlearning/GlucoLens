"""
Weekly report endpoints.

POST /reports/weekly                 — patient: run the report pipeline for themself
GET  /reports/download               — patient: stream their PDF
POST /reports/weekly/{patient_id}    — patient self or assigned dietitian
GET  /reports/download/{patient_id}  — patient self or assigned dietitian
"""
import asyncio

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from backend.agents import orchestrator
from backend.middleware.auth import require_patient, require_patient_access
from backend.middleware.rate_limit import rate_limit
from backend.models.responses import WeeklyReportResponse
from backend.routers.common import envelope, session_id_for

router = APIRouter(prefix="/reports", tags=["reports"])


async def _run_report(patient_id: str, user_id: str, session_id: str) -> WeeklyReportResponse:
    result = await orchestrator.run_pipeline("weekly_report", {
        "session_id": session_id,
        "patient_id": patient_id,
        "user_id": user_id,
    })
    return WeeklyReportResponse(**envelope(result, session_id), pdf_url=result.get("pdf_url") or "")


async def _pdf_response(patient_id: str) -> Response:
    pdf_bytes = await asyncio.to_thread(orchestrator.render_report_pdf, patient_id)
    filename = f"glucolens_weekly_{patient_id.removeprefix('uid_')[:16]}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/weekly", response_model=WeeklyReportResponse, dependencies=[Depends(rate_limit("report"))])
async def generate_weekly_report(request: Request,
                                 user: dict = Depends(require_patient)) -> WeeklyReportResponse:
    return await _run_report(user["uid"], user["uid"], session_id_for(request))


@router.get("/download")
async def download_weekly_report(user: dict = Depends(require_patient)) -> Response:
    return await _pdf_response(user["uid"])


@router.post("/weekly/{patient_id}", response_model=WeeklyReportResponse,
             dependencies=[Depends(rate_limit("report"))])
async def generate_weekly_report_for_patient(
    patient_id: str, request: Request, access: dict = Depends(require_patient_access),
) -> WeeklyReportResponse:
    return await _run_report(patient_id, access["user"]["uid"], session_id_for(request))


@router.get("/download/{patient_id}")
async def download_weekly_report_for_patient(
    patient_id: str, _access: dict = Depends(require_patient_access),
) -> Response:
    return await _pdf_response(patient_id)
