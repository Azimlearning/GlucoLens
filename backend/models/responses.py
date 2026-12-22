"""
Pydantic response models. Shapes mirror what agents produce.

Every pipeline-backed response carries `agent_trace`: one entry per agent that the
orchestrator scheduled — {agent, status: ok|fallback|error|skipped, duration_ms, note?}.
"""
from pydantic import BaseModel, ConfigDict, Field


class AgentTraceEntry(BaseModel):
    agent: str
    status: str
    duration_ms: int = 0
    note: str | None = None


class NutritionTotals(BaseModel):
    model_config = ConfigDict(extra="allow")

    calories_kcal: float = 0
    carbs_g: float = 0
    protein_g: float = 0
    fat_g: float = 0
    fiber_g: float = 0
    sodium_mg: float = 0
    glycemic_load: float = 0


class PipelineResponse(BaseModel):
    success: bool = True
    session_id: str = ""
    errors: list[dict] = Field(default_factory=list)
    agent_trace: list[AgentTraceEntry] = Field(default_factory=list)


class MealUploadResponse(PipelineResponse):
    meal_id: str = ""                       # set only when dry_run=false (meal persisted)
    meal_items: list[dict] = Field(default_factory=list)
    unrecognized_items: list[dict] = Field(default_factory=list)
    recognition_method: str = ""
    # On-device Malaysian-dish classifier top-3: [{"name": <DB dish>, "confidence": 0-1}]
    local_candidates: list[dict] = Field(default_factory=list)
    data_source: str = ""
    nutrition_totals: NutritionTotals = Field(default_factory=NutritionTotals)
    traffic_light: dict[str, str] = Field(default_factory=dict)   # {} when analysis failed
    risk_score: float = 0
    risk_breakdown: dict = Field(default_factory=dict)
    recommendations: list[str] = Field(default_factory=list)
    drug_interactions: list[dict] = Field(default_factory=list)
    alerts: list[dict] = Field(default_factory=list)
    dashboard_payload: dict = Field(default_factory=dict)


class MealConfirmResponse(PipelineResponse):
    meal_id: str
    risk_score: float = 0
    risk_breakdown: dict = Field(default_factory=dict)
    # Recomputed from the saved portions (they may differ from the analysis if the patient edited them)
    nutrition_totals: dict = Field(default_factory=dict)
    traffic_light: dict = Field(default_factory=dict)
    drug_interactions: list[dict] = Field(default_factory=list)
    alerts: list[dict] = Field(default_factory=list)


class MisinfoResponse(PipelineResponse):
    query_id: str = ""
    claim: str = ""
    verdict: str = ""
    verdict_explanation: str = ""
    verdict_confidence: float = 0
    patient_risk: dict = Field(default_factory=dict)
    disclaimer: str = ""
    evidence_sources: list[dict] = Field(default_factory=list)
    logged_for_dietitian: bool = False


class WeeklyReportResponse(PipelineResponse):
    pdf_url: str = ""


class DashboardResponse(PipelineResponse):
    dashboard_payload: dict = Field(default_factory=dict)
    view_role: str = "patient"
    cached: bool = False


class GlucoseEntryResponse(PipelineResponse):
    reading_id: str = ""
    glucose_insights: list[dict] = Field(default_factory=list)
    alerts: list[dict] = Field(default_factory=list)


class MeetingPlanResponse(BaseModel):
    success: bool = True
    meeting_plan: dict = Field(default_factory=dict)
    agent_trace: list[AgentTraceEntry] = Field(default_factory=list)


class PatientMealsResponse(BaseModel):
    meals: list[dict] = Field(default_factory=list)


class PatientGlucoseResponse(BaseModel):
    glucose: list[dict] = Field(default_factory=list)


class AlertsResponse(BaseModel):
    alerts: list[dict] = Field(default_factory=list)
    unseen: int = 0


class HealthResponse(BaseModel):
    status: str = "ok"
    service: str = "glucolens-api"
    version: str
