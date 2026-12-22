"""
Agent 5 — Alert Manager

Job: Monitor meal/glucose events and push alerts to the dashboard feed when clinical
     thresholds are breached.

Output channels (this build): Firebase Realtime DB push to /dashboard/{uid}/alerts.
Stubs prepared for: Telegram, email, WebSocket.

Runs for: meal_upload (only when NOT dry_run), meal_confirm, glucose_entry.

Inputs from state:
  - event_type, dry_run
  - patient_id, meal_id (meal events), reading_id (glucose)
  - nutrition_totals (meal events), glucose_value / glucose_context (glucose)

Outputs to state:
  - alerts: list[dict]
"""
from __future__ import annotations

from uuid import uuid4

from backend.config import settings
from backend.models.state import GlucoLensState
from backend.tools import firebase_tools
from backend.tools.normalize import now_iso
from backend.tools.profile_tools import normalize_severity
from backend.utils.cache import patient_profile_cache
from backend.utils.logging import agent_logger

log = agent_logger("alert")


# === Threshold rules ===

SEVERITY_RULES = [
    {"key": "carbs_g",       "target_key": "carbs_g_per_meal",       "tolerance_pct": 0,  "severity": "moderate"},
    {"key": "glycemic_load", "target_key": "glycemic_load_per_meal", "tolerance_pct": 33, "severity": "critical"},
    {"key": "sodium_mg",     "target_key": "sodium_mg_per_meal",     "tolerance_pct": 17, "severity": "moderate"},
]

GLUCOSE_THRESHOLDS = {
    "hypo_mmol":         3.9,
    "hyperglycemia_mmol":11.0,
}


# === Tools ===

def check_threshold_breach(meal_totals: dict, patient_targets: dict) -> list[dict]:
    """Return list of breach descriptors for a meal."""
    breaches: list[dict] = []
    for rule in SEVERITY_RULES:
        actual = float(meal_totals.get(rule["key"], 0) or 0)
        target = float(patient_targets.get(rule["target_key"], 0) or 0)
        if target <= 0:
            continue
        threshold = target * (1 + rule["tolerance_pct"] / 100.0)
        if actual > threshold:
            breaches.append({
                "nutrient":  rule["key"],
                "actual":    round(actual, 1),
                "target":    target,
                "delta_pct": round(((actual - target) / target) * 100, 1),
                "severity":  rule["severity"],
            })
    return breaches


def check_glucose_breach(glucose_value: float, context: str = "random") -> list[dict]:
    """Return alert dict for hypoglycemia/hyperglycemia if value crosses threshold."""
    if glucose_value is None:
        return []
    breaches = []
    if glucose_value < GLUCOSE_THRESHOLDS["hypo_mmol"]:
        breaches.append({
            "nutrient": "glucose_hypo",
            "actual":   glucose_value,
            "target":   GLUCOSE_THRESHOLDS["hypo_mmol"],
            "delta_pct": 0,
            "severity": "critical",
            "context":  context,
        })
    elif glucose_value > GLUCOSE_THRESHOLDS["hyperglycemia_mmol"]:
        breaches.append({
            "nutrient": "glucose_hyper",
            "actual":   glucose_value,
            "target":   GLUCOSE_THRESHOLDS["hyperglycemia_mmol"],
            "delta_pct": round(
                ((glucose_value - GLUCOSE_THRESHOLDS["hyperglycemia_mmol"])
                 / GLUCOSE_THRESHOLDS["hyperglycemia_mmol"]) * 100, 1),
            "severity": "moderate",
            "context":  context,
        })
    return breaches


def calculate_breach_severity(breach: dict) -> str:
    """Upgrade severity if the delta is extreme."""
    d = breach.get("delta_pct", 0)
    if breach.get("severity") == "critical":
        return "critical"
    if d > 100:
        return "critical"
    if d > 50:
        return "moderate"
    return breach.get("severity", "minor")


BREACH_LABELS = {
    "carbs_g":       ("Carbohydrates", "g"),
    "glycemic_load": ("Glycaemic load", ""),
    "sodium_mg":     ("Sodium", "mg"),
    "glucose_hypo":  ("Low blood glucose", "mmol/L"),
    "glucose_hyper": ("High blood glucose", "mmol/L"),
}


def alert_message(breach: dict) -> str:
    """Human-readable one-liner for an alert."""
    nutrient = breach["nutrient"]
    label, unit = BREACH_LABELS.get(nutrient, (nutrient.replace("_", " ").capitalize(), ""))
    unit = f" {unit}" if unit else ""
    if nutrient == "glucose_hypo":
        return f"{label}: {breach['actual']}{unit} (below {breach['target']}{unit})"
    if nutrient == "glucose_hyper":
        return f"{label}: {breach['actual']}{unit} (above {breach['target']}{unit})"
    return (f"{label} {breach['actual']}{unit} is {breach['delta_pct']}% over "
            f"the {breach['target']:g}{unit} per-meal target")


def create_alert_payload(breach: dict, patient: dict, dietitian_id: str | None,
                         meal_id: str | None = None, reading_id: str | None = None) -> dict:
    """Build a structured alert object (canonical shape: see profile_tools.normalize_alert)."""
    severity = normalize_severity(calculate_breach_severity(breach))
    return {
        "alert_id":      str(uuid4()),
        "timestamp":     now_iso(),
        "patient_id":    patient.get("uid", ""),
        "patient_name":  patient.get("name") or patient.get("displayName") or "",
        "dietitian_id":  dietitian_id or "",
        "breach_type":   breach["nutrient"],
        "severity":      severity,
        "message":       alert_message(breach),
        "actual":        breach["actual"],
        "target":        breach["target"],
        "meal_id":       meal_id or "",
        "reading_id":    reading_id or "",
        "seen":          False,
    }


def push_to_dashboard_feed(alert: dict) -> None:
    """Push the alert to both patient and dietitian RTDB channels."""
    pid = alert["patient_id"]
    did = alert.get("dietitian_id")
    firebase_tools.push_realtime_child(f"/dashboard/{pid}/alerts", alert["alert_id"], alert)
    if did:
        firebase_tools.push_realtime_child(f"/dashboard/{did}/alerts", alert["alert_id"], alert)


def send_telegram_alert(alert: dict) -> None:
    """Stub. Active when TELEGRAM_ENABLED=true."""
    if not settings.TELEGRAM_ENABLED:
        log.debug("telegram_stub_skipped", alert_id=alert["alert_id"])
        return
    # Production: telegram_client.send_message(...)


def send_email_alert(alert: dict) -> None:
    """Stub. Active when EMAIL_ENABLED=true."""
    if not settings.EMAIL_ENABLED:
        log.debug("email_stub_skipped", alert_id=alert["alert_id"])
        return
    # Production: smtp_client.send(...)


def log_alert_history(patient_id: str, alert: dict) -> None:
    """Persist alert to Firestore."""
    firebase_tools.write_patient_alert(patient_id, alert["alert_id"], alert)


# === Node entry ===

MEAL_EVENTS = ("meal_upload", "meal_confirm")


def _fetch_profile(patient_id: str) -> dict:
    profile = patient_profile_cache.get(patient_id)
    if profile is None:
        profile = firebase_tools.fetch_patient_profile(patient_id) or {}
        if profile:
            patient_profile_cache.set(patient_id, profile)
    return profile


def log_alert_history_for(alert: dict) -> None:
    log_alert_history(alert["patient_id"], alert)


def _deliver(alert: dict) -> None:
    """Persist + fan out one alert. Each channel fails independently."""
    for channel in (log_alert_history_for, push_to_dashboard_feed, send_telegram_alert, send_email_alert):
        try:
            channel(alert)
        except Exception as e:  # noqa: BLE001
            log.warning("alert_channel_failed", channel=channel.__name__, error=str(e))


def node(state: GlucoLensState) -> dict:
    event = state.get("event_type")
    if event not in (*MEAL_EVENTS, "glucose_entry") or state.get("dry_run"):
        return {"alerts": []}

    patient_id = state.get("patient_id", "")
    if not patient_id:
        return {"alerts": []}

    log.info("alert_entering", pipeline_event=event)

    try:
        profile = _fetch_profile(patient_id)
        user = firebase_tools.fetch_user(patient_id) or {}
        patient = {"uid": patient_id, "name": user.get("name") or profile.get("name") or ""}
        dietitian_id = profile.get("dietitian_id") or user.get("dietitian_id") or ""

        if event in MEAL_EVENTS:
            breaches = check_threshold_breach(
                state.get("nutrition_totals") or {},
                profile.get("targets") or {},
            )
        else:
            breaches = check_glucose_breach(
                state.get("glucose_value"),
                state.get("glucose_context") or "random",
            )

        alerts = [
            create_alert_payload(
                b, patient, dietitian_id,
                meal_id=state.get("meal_id") if event in MEAL_EVENTS else None,
                reading_id=state.get("reading_id") if event == "glucose_entry" else None,
            )
            for b in breaches
        ]
        for alert in alerts:
            _deliver(alert)

        log.info("alert_done", n_alerts=len(alerts))
        return {"alerts": alerts}

    except Exception as e:  # noqa: BLE001
        log.exception("alert_failure")
        return {"alerts": [], "errors": [{"agent": "alert", "error": str(e)}]}
