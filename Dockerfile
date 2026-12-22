# GlucoLens API (FastAPI + LangGraph + on-device ONNX food model) for Google Cloud Run.
# Build context = repo root (the code imports the `backend` package). Secrets come from
# Cloud Run environment variables; no .env file is copied into the image.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MPLBACKEND=Agg

WORKDIR /app

COPY backend/requirements.txt backend/constraints.txt backend/
RUN pip install -r backend/requirements.txt -c backend/constraints.txt

COPY backend backend

RUN useradd --create-home app && chown -R app /app
USER app

# Cloud Run sets $PORT. Proxy headers let the rate limiter see the client IP.
CMD exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers --forwarded-allow-ips="*"
