"""
Pydantic request models for FastAPI endpoints.

Identity is never taken from a request body: routers use the uid from the verified JWT.
"""
import re
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

MealType = Literal["breakfast", "lunch", "dinner", "snack", "unspecified"]
GlucoseContext = Literal["pre_meal", "post_meal", "fasting", "random"]

_DATA_URL_PREFIX = re.compile(r"^data:image/[a-zA-Z0-9.+-]+;base64,")

# ~10 MB of image bytes once base64-encoded.
MAX_IMAGE_BASE64_CHARS = 14_000_000


class MealUploadRequest(BaseModel):
    image_base64: str = Field(..., min_length=100, max_length=MAX_IMAGE_BASE64_CHARS,
                              description="Base64-encoded JPG/PNG bytes. A data: URL prefix is stripped.")
    meal_type: MealType = Field("unspecified")
    dry_run: bool = Field(True, description="True = analyse only (no meal saved, no alerts). "
                                            "Call /meals/confirm to save.")

    @field_validator("image_base64")
    @classmethod
    def _strip_data_url(cls, v: str) -> str:
        return _DATA_URL_PREFIX.sub("", v.strip())


class MealConfirmRequest(BaseModel):
    meal_name: str = Field(..., min_length=1, max_length=200, description="Human-readable meal name.")
    meal_type: MealType = Field("unspecified")
    nutrition_totals: dict = Field(..., description="Possibly adjusted nutrition totals.")
    meal_items: list[dict] = Field(default_factory=list)
    traffic_light: dict = Field(default_factory=dict)
    risk_score: float = Field(0, ge=0, le=100)
    risk_breakdown: dict = Field(default_factory=dict, description="From the analysis, saved with the meal.")
    recommendations: list[str] = Field(default_factory=list)
    drug_interactions: list[dict] = Field(default_factory=list)
    applied_swaps: list[str] = Field(default_factory=list, description="Swap suggestions the patient applied.")


class GlucoseEntryRequest(BaseModel):
    glucose_value: float = Field(..., ge=1, le=33.3, description="Glucose reading in mmol/L.")
    context: GlucoseContext = Field("random")
    timestamp: Optional[str] = Field(None, description="ISO8601 UTC; server fills in if omitted.")


class MisinfoRequest(BaseModel):
    raw_query: str = Field(..., min_length=3, max_length=2000)

    @field_validator("raw_query")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 3:
            raise ValueError("Please enter at least 3 characters.")
        return v


class AlertSeenRequest(BaseModel):
    alert_ids: list[str] = Field(..., min_length=1, max_length=200)


class WeeklyReportRequest(BaseModel):
    pass
