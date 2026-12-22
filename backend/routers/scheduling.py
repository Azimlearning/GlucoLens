"""
Meeting scheduling / clinical agenda.

POST /scheduling/meeting-plan/{patient_id} — patient self or assigned dietitian.
"""
from fastapi import APIRouter, Depends

from backend.agents import orchestrator
from backend.middleware.auth import require_patient_access
from backend.middleware.rate_limit import rate_limit
from backend.models.responses import MeetingPlanResponse

router = APIRouter(prefix="/scheduling", tags=["scheduling"])


@router.post("/meeting-plan/{patient_id}", response_model=MeetingPlanResponse,
             dependencies=[Depends(rate_limit("plan"))])
async def generate_meeting_plan(
    patient_id: str, _access: dict = Depends(require_patient_access),
) -> MeetingPlanResponse:
    plan, trace = await orchestrator.generate_meeting_plan(patient_id)
    return MeetingPlanResponse(success=bool(plan), meeting_plan=plan, agent_trace=trace)
