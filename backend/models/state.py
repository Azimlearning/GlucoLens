"""
GlucoLensState — the canonical state object that flows through every LangGraph pipeline.

Every agent reads its inputs from this state and returns a partial dict update.
LangGraph merges the partials into the running state.

Agents NEVER call each other directly. They communicate exclusively via state.

`errors` and `agent_trace` are accumulating channels: they use the `merge_unique`
reducer, so a node may return either only its new entries (preferred) or the legacy
`state["errors"] + [new]` form — entries already present are never duplicated.
"""
from typing import Annotated, Optional, TypedDict


def merge_unique(left: Optional[list], right: Optional[list]) -> list:
    """LangGraph reducer: append items from `right` that are not already in `left`.

    Makes accumulation idempotent, so the legacy "return the whole list plus my new
    item" pattern and the "return only my delta" pattern both work.
    """
    merged = list(left or [])
    for item in right or []:
        if item not in merged:
            merged.append(item)
    return merged


class GlucoLensState(TypedDict, total=False):
    # === Event context ===
    event_type: str          # see EVENT_TYPES
    patient_id: str
    user_id: str             # whoever triggered the event; may differ from patient_id (dietitian case)
    dietitian_id: Optional[str]
    session_id: str
    timestamp: str           # ISO8601 UTC
    dry_run: bool            # meal_upload: analyse only — no meal write, no alerts

    # === Event-specific inputs ===
    image_base64: Optional[str]
    image_url: Optional[str]
    meal_type: Optional[str]         # "breakfast" | "lunch" | "dinner" | "snack" | "unspecified"
    meal_id: str                     # meal_confirm / persisted meal_upload: the saved meal's id
    glucose_value: Optional[float]
    glucose_context: Optional[str]   # "pre_meal" | "post_meal" | "fasting" | "random"
    reading_id: str                  # glucose_entry: the persisted reading's id
    raw_query: Optional[str]

    # === Agent 1 (Vision) outputs ===
    meal_items: list[dict]
    unrecognized_items: list[dict]
    recognition_method: str
    local_candidates: list[dict]     # local ONNX classifier top-3 [{name, confidence}]

    # === Agent 2 (Nutrition) outputs ===
    nutrition_totals: dict
    nutrition_per_item: list[dict]
    data_source: str

    # === Agent 3 (Clinical) outputs ===
    traffic_light: dict
    risk_score: int
    risk_breakdown: dict             # {nutrients: {carbs|gl|sodium|protein: {...points}}, total, targets_source}
    recommendations: list[str]
    drug_interactions: list[dict]

    # === Agent 4 (Glucose) outputs ===
    glucose_insights: list[dict]

    # === Agent 5 (Alert) outputs ===
    alerts: list[dict]

    # === Agent 6 (Report) outputs ===
    pdf_url: str

    # === Agent 7 (Dashboard) outputs ===
    dashboard_payload: dict
    view_role: str

    # === Agent 8 (Misinfo) outputs ===
    claim: str
    query_id: str
    verdict: str
    verdict_explanation: str
    verdict_confidence: float
    patient_risk: dict               # {has_risk, risk_type, risk_details[]}
    disclaimer: str
    logged_for_dietitian: bool
    evidence_sources: list[dict]

    # === Metadata (accumulating) ===
    errors: Annotated[list[dict], merge_unique]
    agent_trace: Annotated[list[dict], merge_unique]
    cached: bool


EMPTY_STATE: GlucoLensState = {
    "event_type": "",
    "patient_id": "",
    "user_id": "",
    "dietitian_id": None,
    "session_id": "",
    "timestamp": "",
    "dry_run": False,
    "image_base64": None,
    "image_url": None,
    "meal_type": None,
    "meal_id": "",
    "glucose_value": None,
    "glucose_context": None,
    "reading_id": "",
    "raw_query": None,
    "meal_items": [],
    "unrecognized_items": [],
    "recognition_method": "",
    "local_candidates": [],
    "nutrition_totals": {},
    "nutrition_per_item": [],
    "data_source": "",
    "traffic_light": {},
    "risk_score": 0,
    "risk_breakdown": {},
    "recommendations": [],
    "drug_interactions": [],
    "glucose_insights": [],
    "alerts": [],
    "pdf_url": "",
    "dashboard_payload": {},
    "view_role": "",
    "claim": "",
    "query_id": "",
    "verdict": "",
    "verdict_explanation": "",
    "verdict_confidence": 0.0,
    "patient_risk": {},
    "disclaimer": "",
    "logged_for_dietitian": False,
    "evidence_sources": [],
    "errors": [],
    "agent_trace": [],
    "cached": False,
}


# Allowed event types — used by orchestrator for validation.
EVENT_TYPES = (
    "meal_upload",
    "meal_confirm",
    "glucose_entry",
    "misinformation_query",
    "weekly_report",
    "dashboard_load",
)

# Events that change patient data — the orchestrator invalidates cached dashboards after them.
WRITE_EVENTS = frozenset({
    "meal_confirm",
    "glucose_entry",
    "misinformation_query",
    "weekly_report",
})

# Required payload keys per event — used by orchestrator.classify_event.
EVENT_REQUIREMENTS: dict[str, list[str]] = {
    "meal_upload":          ["patient_id", "image_base64"],
    "meal_confirm":         ["patient_id", "meal_id"],
    "glucose_entry":        ["patient_id", "glucose_value"],
    "misinformation_query": ["patient_id", "raw_query"],
    "weekly_report":        ["patient_id"],
    "dashboard_load":       ["user_id"],
}
