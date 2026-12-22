"""
GlucoLens API — FastAPI entrypoint. Mounts routers, CORS, request context and error handling.

Error contract:
  - HTTPException          → {"detail": "<human message>"} with its status code
  - validation errors      → 422 {"detail": [...]} (FastAPI default)
  - Firestore quota hit    → 503 {"success": false, "error": ..., "detail": "<try again later>"} + Retry-After
  - anything unhandled     → 500 {"success": false, "error": "Internal server error", "session_id": ...}
                             (+ "message" with the exception text only when APP_ENV=development)
Every response carries X-Request-ID / X-Session-ID headers and, for allowed origins,
CORS headers — including 500s.
"""
import uuid
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.config import APP_VERSION, settings
from backend.routers import (
    alerts,
    dashboard,
    glucose,
    health,
    meals,
    misinfo,
    patients,
    reports,
    scheduling,
)
from backend.utils.errors import QUOTA_MESSAGE, is_quota_error
from backend.utils.logging import agent_logger, configure_logging

log = agent_logger("api")

REQUEST_ID_HEADER = "X-Request-ID"
SESSION_ID_HEADER = "X-Session-ID"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    configure_logging()
    log.info("api_started", version=APP_VERSION, env=settings.APP_ENV)
    yield


app = FastAPI(title="GlucoLens API", version=APP_VERSION, lifespan=lifespan)


def _error_response(request: Request, exc: Exception) -> JSONResponse:
    session_id = getattr(request.state, "session_id", "") or str(uuid.uuid4())
    if is_quota_error(exc):
        # Firestore daily quota exhausted: a temporary condition, not a server bug.
        return JSONResponse(status_code=503, headers={"Retry-After": "300"}, content={
            "success": False, "error": "Service temporarily unavailable",
            "detail": QUOTA_MESSAGE, "session_id": session_id})
    content: dict = {"success": False, "error": "Internal server error", "session_id": session_id}
    if settings.is_development:
        content["message"] = f"{type(exc).__name__}: {exc}"
    return JSONResponse(status_code=500, content=content)


@app.middleware("http")
async def request_context(request: Request, call_next):
    """Assign request/session ids, bind them to logs, and turn crashes into the JSON 500 shape.

    Registered before CORSMiddleware, so it runs *inside* CORS and error responses still
    get CORS headers (Starlette's ServerErrorMiddleware sits outside CORS and would not).
    """
    request_id = request.headers.get(REQUEST_ID_HEADER) or uuid.uuid4().hex
    session_id = request.headers.get(SESSION_ID_HEADER) or request_id
    request.state.request_id = request_id
    request.state.session_id = session_id
    structlog.contextvars.bind_contextvars(request_id=request_id)
    try:
        response = await call_next(request)
    except Exception as exc:  # noqa: BLE001
        log.exception("unhandled_exception", path=request.url.path, method=request.method)
        response = _error_response(request, exc)
    finally:
        structlog.contextvars.unbind_contextvars("request_id")
    response.headers[REQUEST_ID_HEADER] = request_id
    response.headers[SESSION_ID_HEADER] = session_id
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[REQUEST_ID_HEADER, SESSION_ID_HEADER, "Content-Disposition"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Backstop for anything that escapes the request_context middleware."""
    log.exception("unhandled_exception_backstop", path=request.url.path)
    return _error_response(request, exc)


app.include_router(health.router)
app.include_router(meals.router, prefix="/api/v1")
app.include_router(glucose.router, prefix="/api/v1")
app.include_router(misinfo.router, prefix="/api/v1")
app.include_router(reports.router, prefix="/api/v1")
app.include_router(dashboard.router, prefix="/api/v1")
app.include_router(alerts.router, prefix="/api/v1")
app.include_router(patients.router, prefix="/api/v1")
app.include_router(scheduling.router, prefix="/api/v1")
