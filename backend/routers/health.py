from fastapi import APIRouter

from backend.config import APP_VERSION, SERVICE_NAME
from backend.models.responses import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    return HealthResponse(status="ok", service=SERVICE_NAME, version=APP_VERSION)
