"""
Agent 6 — Dietitian Report Agent

Job: Generate a weekly PDF clinical brief for a dietitian, one per patient.

Inputs from state:
  - event_type == "weekly_report"
  - patient_id

Outputs to state:
  - pdf_url: str   (signed Storage URL; "" when Storage is unavailable — the PDF can still be
                    streamed via `build_report_pdf(patient_id)`)

Public helpers (also used by the orchestrator / reports router for direct download):
  build_report_data(patient_id) -> dict, build_report_pdf(patient_id) -> bytes
"""
from __future__ import annotations

import statistics
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import uuid4

from backend.models.state import GlucoLensState
from backend.tools import firebase_tools, patient_data, pdf_tools
from backend.tools.normalize import to_float, try_parse_iso
from backend.tools.profile_tools import DEFAULT_TARGETS
from backend.utils.logging import agent_logger

log = agent_logger("report")

WEEK_DAYS = 7
GLUCOSE_TARGET_HIGH = 10.0
GLUCOSE_TARGET_LOW = 3.9

# Storage availability is remembered for the process lifetime so a missing bucket
# produces one warning, not one per report.
_storage_available: Optional[bool] = None


# === Tools ===

def _window(week_offset: int = 0) -> tuple[datetime, datetime]:
    end = datetime.now(timezone.utc) - timedelta(days=week_offset * WEEK_DAYS)
    return end - timedelta(days=WEEK_DAYS), end


def _in_window(items: list[dict], week_offset: int) -> list[dict]:
    start, end = _window(week_offset)
    out = []
    for it in items:
        t = try_parse_iso(it.get("timestamp"))
        if t is not None and start <= t <= end:
            out.append(it)
    return out


def fetch_week_meals(patient_id: str, week_offset: int = 0) -> list[dict]:
    """Normalized meals for a 7-day window (week_offset=0 = the 7 days ending now)."""
    days = WEEK_DAYS * (week_offset + 1)
    return _in_window(patient_data.fetch_recent_meals(patient_id, days=days), week_offset)


def fetch_week_glucose(patient_id: str, week_offset: int = 0) -> list[dict]:
    days = WEEK_DAYS * (week_offset + 1)
    return _in_window(patient_data.fetch_recent_glucose(patient_id, days=days), week_offset)


def fetch_alert_history(patient_id: str, week_offset: int = 0) -> list[dict]:
    return _in_window(patient_data.fetch_recent_alerts(patient_id, limit=200), week_offset)


def fetch_misinformation_queries(patient_id: str, week_offset: int = 0) -> list[dict]:
    return _in_window(patient_data.fetch_recent_misinfo(patient_id, limit=100), week_offset)


def _totals(meal: dict) -> dict:
    return meal.get("nutrition_totals") or {}


def calculate_week_summary(meals: list[dict], targets: dict) -> dict:
    """Adherence %, avg risk, worst/best meals. Adherence only counts meals that actually
    carry the nutrient (legacy meals have carbs but no GL/sodium)."""
    n = len(meals)
    if n == 0:
        return {"empty": True, "total_meals": 0}

    t = {**DEFAULT_TARGETS, **(targets or {})}
    limits = {
        "carbs": ("carbs_g", float(t["carbs_g_per_meal"])),
        "gl": ("glycemic_load", float(t["glycemic_load_per_meal"])),
        "sodium": ("sodium_mg", float(t["sodium_mg_per_meal"])),
    }
    adherence: dict[str, Optional[float]] = {}
    for label, (key, limit) in limits.items():
        vals = [to_float(_totals(m).get(key)) for m in meals if key in _totals(m)]
        adherence[label] = round(sum(1 for v in vals if v <= limit) / len(vals) * 100, 1) if vals else None

    risks = [to_float(m.get("risk_score")) for m in meals]
    by_risk = sorted(meals, key=lambda m: to_float(m.get("risk_score")), reverse=True)
    cals = [to_float(_totals(m).get("calories_kcal")) for m in meals if "calories_kcal" in _totals(m)]
    return {
        "total_meals":          n,
        "adherence_carbs_pct":  adherence["carbs"],
        "adherence_gl_pct":     adherence["gl"],
        "adherence_sodium_pct": adherence["sodium"],
        "avg_risk_score":       round(statistics.mean(risks), 1) if risks else 0,
        "avg_calories_kcal":    round(statistics.mean(cals)) if cals else None,
        "high_risk_meals":      sum(1 for r in risks if r >= 65),
        "worst_meals":          by_risk[:5],
        # Only meals that were actually analysed (have items) qualify as "best".
        "best_meals":           list(reversed([m for m in by_risk if m.get("meal_items")][-3:])),
        "empty":                False,
    }


def summarize_glucose(readings: list[dict]) -> dict:
    values = [to_float(r.get("value_mmol")) for r in readings if r.get("value_mmol") is not None]
    if not values:
        return {"readings": 0}
    in_range = sum(1 for v in values if GLUCOSE_TARGET_LOW <= v <= GLUCOSE_TARGET_HIGH)
    return {
        "readings": len(values),
        "avg_mmol": round(statistics.mean(values), 1),
        "min_mmol": round(min(values), 1),
        "max_mmol": round(max(values), 1),
        "time_in_range_pct": round(in_range / len(values) * 100),
        "hypos": sum(1 for v in values if v < GLUCOSE_TARGET_LOW),
        "hypers": sum(1 for v in values if v > 11.0),
    }


def build_daily_rows(meals: list[dict], glucose: list[dict]) -> list[dict]:
    """One row per calendar day (UTC) that has a meal or a reading, oldest first."""
    days: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    labels: dict[str, str] = {}
    for m in meals:
        t = try_parse_iso(m.get("timestamp"))
        if t is None:
            continue
        k = t.strftime("%Y-%m-%d")
        labels[k] = t.strftime("%a %d %b")
        tot = _totals(m)
        days[k]["meals"].append(1)
        days[k]["risk"].append(to_float(m.get("risk_score")))
        for src, dst in (("carbs_g", "carbs"), ("glycemic_load", "gl"), ("sodium_mg", "sodium")):
            if src in tot:
                days[k][dst].append(to_float(tot[src]))
    for r in glucose:
        t = try_parse_iso(r.get("timestamp"))
        if t is None or r.get("value_mmol") is None:
            continue
        k = t.strftime("%Y-%m-%d")
        labels[k] = t.strftime("%a %d %b")
        days[k]["glucose"].append(to_float(r["value_mmol"]))

    def _avg(xs: list[float]) -> Optional[float]:
        return round(statistics.mean(xs), 1) if xs else None

    return [{
        "date": k,
        "label": labels[k],
        "meals": len(d["meals"]),
        "avg_carbs": _avg(d["carbs"]),
        "avg_gl": _avg(d["gl"]),
        "avg_sodium": _avg(d["sodium"]),
        "avg_risk": _avg(d["risk"]),
        "glucose_avg": _avg(d["glucose"]),
    } for k, d in sorted(days.items())]


def generate_trend_chart(meals: list[dict], targets: dict,
                         glucose: Optional[list[dict]] = None) -> bytes:
    """Daily-trend chart PNG from meals (+ glucose if given). b"" if there is nothing to plot."""
    rows = build_daily_rows(meals, glucose or [])
    meal_rows = [r for r in rows if r["meals"]]
    g_rows = [r for r in rows if r["glucose_avg"] is not None]
    if not meal_rows and not g_rows:
        return b""
    t = {**DEFAULT_TARGETS, **(targets or {})}
    return pdf_tools.generate_trend_chart_png({
        "days":         [r["label"][:6] for r in meal_rows] or ["-"],
        "avg_carbs":    [r["avg_carbs"] or 0 for r in meal_rows] or [0],
        "avg_gl":       [r["avg_gl"] or 0 for r in meal_rows] or [0],
        "avg_sodium":   [r["avg_sodium"] or 0 for r in meal_rows] or [0],
        "target_carbs": float(t["carbs_g_per_meal"]),
        "target_gl":    float(t["glycemic_load_per_meal"]),
        "glucose_days": [r["label"][:3] for r in g_rows],
        "glucose_avg":  [r["glucose_avg"] for r in g_rows],
        "glucose_target_high": GLUCOSE_TARGET_HIGH,
    })


def compile_pdf_report(data: dict) -> bytes:
    """Render the full weekly clinical brief as PDF bytes."""
    return pdf_tools.build_weekly_brief_pdf(data)


def upload_pdf_to_storage(patient_id: str, pdf_bytes: bytes) -> str:
    """Upload PDF to Firebase Storage and return a 7-day signed URL ("" if unavailable).

    A missing bucket/credential is detected once and remembered, so repeated reports
    don't spam warnings or retry a doomed upload.
    """
    global _storage_available
    if _storage_available is False:
        return ""
    week_label = datetime.now(timezone.utc).strftime("%Y_%W")
    path = f"reports/{patient_id}/weekly_{week_label}_{uuid4().hex[:6]}.pdf"
    try:
        url = firebase_tools.upload_bytes_to_storage(
            path, pdf_bytes, content_type="application/pdf", signed_url_days=7)
        _storage_available = True
        return url or ""
    except Exception as e:  # noqa: BLE001
        if _storage_available is None:
            log.warning("report_storage_unavailable", error_type=type(e).__name__,
                        hint="PDFs are still available via the download endpoint")
        _storage_available = False if _storage_available is None else _storage_available
        return ""


def notify_dietitian(dietitian_id: str, pdf_url: str, patient_name: str, patient_id: str = "") -> None:
    """Drop an in-app notification on the dietitian's RTDB channel."""
    if not dietitian_id:
        return
    notif_id = uuid4().hex
    firebase_tools.push_realtime_child(
        f"/dashboard/{dietitian_id}/notifications",
        notif_id,
        {
            "id": notif_id,
            "type": "weekly_report_ready",
            "patient_id": patient_id,
            "patient_name": patient_name,
            "pdf_url": pdf_url,
            "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "seen": False,
        },
    )


def _format_week_range(week_offset: int = 0) -> str:
    start, end = _window(week_offset)
    return f"{start.strftime('%d %b')} – {end.strftime('%d %b %Y')}"


def build_report_data(patient_id: str, week_offset: int = 0) -> dict[str, Any]:
    """Everything the PDF needs, read from Firestore (canonical shapes)."""
    profile = firebase_tools.fetch_patient_profile(patient_id) or {}
    user = firebase_tools.fetch_user(patient_id) or {}
    targets = profile.get("targets") or {}
    meals = fetch_week_meals(patient_id, week_offset)
    glucose = fetch_week_glucose(patient_id, week_offset)
    return {
        "patient_id":      patient_id,
        "patient_name":    user.get("name") or profile.get("name") or "Patient",
        "dietitian_id":    profile.get("dietitian_id") or "",
        "profile":         profile,
        "summary":         calculate_week_summary(meals, targets),
        "glucose_summary": summarize_glucose(glucose),
        "daily_rows":      build_daily_rows(meals, glucose),
        "chart_png":       generate_trend_chart(meals, targets, glucose),
        "alerts":          fetch_alert_history(patient_id, week_offset),
        "misinfo":         fetch_misinformation_queries(patient_id, week_offset),
        "week_range":      _format_week_range(week_offset),
    }


def build_report_pdf(patient_id: str, week_offset: int = 0) -> bytes:
    """Weekly brief PDF bytes for direct download (no Storage upload)."""
    return compile_pdf_report(build_report_data(patient_id, week_offset))


# === Node entry ===

def node(state: GlucoLensState) -> dict:
    if state.get("event_type") != "weekly_report":
        return {}

    pid = state.get("patient_id", "")
    if not pid:
        return {"pdf_url": ""}

    log.info("report_entering", session_id=state.get("session_id"))

    try:
        data = build_report_data(pid)
        pdf_bytes = compile_pdf_report(data)
        pdf_url = upload_pdf_to_storage(pid, pdf_bytes)
        if pdf_url:
            try:
                notify_dietitian(data["dietitian_id"], pdf_url, data["patient_name"], pid)
            except Exception as e:  # noqa: BLE001
                log.warning("report_notify_failed", error=str(e)[:200])

        log.info("report_done", uploaded=bool(pdf_url), meals=data["summary"].get("total_meals", 0),
                 pdf_kb=len(pdf_bytes) // 1024)
        return {"pdf_url": pdf_url}

    except Exception as e:  # noqa: BLE001
        log.exception("report_failure")
        return {
            "pdf_url": "",
            "errors": [{"agent": "report", "error": str(e)[:300]}],
        }
