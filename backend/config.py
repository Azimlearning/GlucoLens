"""
GlucoLens backend configuration.
Loads environment variables (and `backend/.env`) into a typed Pydantic Settings object.
Import the `settings` singleton from anywhere in the codebase.
"""
from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_ENV_FILE = Path(__file__).parent / ".env"

# Single source of truth for the API version (FastAPI metadata + /health).
APP_VERSION = "1.1.0"
SERVICE_NAME = "glucolens-api"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(_ENV_FILE), env_file_encoding="utf-8", extra="ignore")

    # === LLM provider (OpenAI or any OpenAI-compatible API, e.g. OpenRouter) ===
    OPENAI_API_KEY: str
    OPENAI_BASE_URL: str = ""          # empty = api.openai.com; e.g. https://openrouter.ai/api/v1
    OPENAI_MODEL: str = "gpt-4o-2024-08-06"
    OPENAI_VISION_MODEL: str = "gpt-4o"
    # OpenRouter only: comma-separated models tried in order if the primary is unavailable or rate-limited
    OPENAI_MODEL_FALLBACKS: str = ""
    OPENAI_VISION_MODEL_FALLBACKS: str = ""
    OPENAI_TEMPERATURE: float = 0.1
    OPENAI_TIMEOUT_S: int = 30
    OPENAI_VISION_TIMEOUT_S: int = 25     # per vision request; free models can be slow
    OPENAI_VISION_BUDGET_S: int = 32      # all vision retries together must finish inside this

    # === Tavily ===
    TAVILY_API_KEY: str

    # === Firebase Admin ===
    FIREBASE_PROJECT_ID: str
    FIREBASE_PRIVATE_KEY: str
    FIREBASE_CLIENT_EMAIL: str
    FIREBASE_DATABASE_URL: str
    FIREBASE_STORAGE_BUCKET: str = ""

    # === Feature flags ===
    MYDIETCAM_ENABLED: bool = False
    TELEGRAM_ENABLED: bool = False
    EMAIL_ENABLED: bool = False

    # === App ===
    APP_ENV: str = "development"
    LOG_LEVEL: str = "INFO"
    BACKEND_URL: str = "http://localhost:8000"
    FRONTEND_URL: str = "http://localhost:3000"
    CORS_EXTRA_ORIGINS: str = ""      # comma-separated, e.g. a deployed frontend URL
    RATE_LIMITS_ENABLED: bool = False  # true on the hosted app (see middleware/rate_limit.py)

    # === Pipeline ===
    AGENT_NODE_TIMEOUT_S: int = 20
    VISION_NODE_TIMEOUT_S: int = 40       # vision calls a slower multimodal model, then may fall back locally
    MISINFO_NODE_TIMEOUT_S: int = 45      # parallel evidence search (10 s cap) + the verdict LLM call
    SCHEDULING_TIMEOUT_S: int = 45        # meeting-plan LLM call; a rule-based plan is used if it runs out
    LLM_DEADLINE_MARGIN_S: float = 3.0    # time an agent keeps for its fallback after an LLM call gives up
    REALTIME_PUSH_WAIT_S: float = 3.0     # RTDB pushes finish in the background after this
    PIPELINE_TIMEOUT_S: int = 75
    PIPELINE_RECURSION_LIMIT: int = 12

    @field_validator("FIREBASE_PRIVATE_KEY")
    @classmethod
    def _unescape_private_key(cls, v: str) -> str:
        """Accept the PEM key with literal "\\n" escapes and/or wrapping quotes, as .env files often have."""
        return v.strip().strip('"').strip("'").replace("\\n", "\n")

    @field_validator("FIREBASE_STORAGE_BUCKET")
    @classmethod
    def _bare_bucket_name(cls, v: str) -> str:
        """Accept "gs://bucket" as well as "bucket"."""
        return v.strip().removeprefix("gs://").rstrip("/")

    @property
    def is_development(self) -> bool:
        return self.APP_ENV.lower() in ("development", "dev", "local")

    @property
    def cors_origins(self) -> list[str]:
        origins = {self.FRONTEND_URL.rstrip("/")}
        origins.update(o.strip().rstrip("/") for o in self.CORS_EXTRA_ORIGINS.split(",") if o.strip())
        if self.is_development:
            # Any localhost port Next.js might pick (3000–3010).
            for port in range(3000, 3011):
                origins.update({f"http://localhost:{port}", f"http://127.0.0.1:{port}"})
        return sorted(origins)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


# Convenience: most modules just import this.
settings = get_settings()
