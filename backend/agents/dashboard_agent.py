"""
Agent 7 — Reflection & Dashboard Agent (UI Brain)

Job: Synthesize outputs from Agents 1-6/8 into the correct view payload for the
     viewer (patient vs dietitian) and push it to the live dashboard channel.

Role-aware: the same agent outputs become different presentations.

Inputs from state:
  - All other agents' outputs, event_type, dry_run
  - user_id (viewer), patient_id

Outputs to state:
  - dashboard_payload: dict
  - view_role: str

Patient payload (also pushed to RTDB /dashboard/{patient_id}/live unless dry_run):
  {view: "patient", user_id, patient_id, last_event, summary, timestamp, preview,
   latest_meal{name, meal_type, traffic_light, risk_score, risk_breakdown, nutrition_totals,
               items[], recommendations[], drug_interactions[], unrecognized_items[], timestamp},
   glucose_insights[], alerts[], latest_misinfo{claim, verdict, explanation, disclaimer, sources[]},
   report{pdf_url, timestamp}, cards[...legacy card list built from the sections above]}
  Each event only updates ITS sections; the rest are carried over from the previous live
  payload, so e.g. a misinfo check never blanks the meal cards.

Dietitian payload (pushed to /dashboard/{dietitian_id}/live):
  {view: "dietitian", user_id, caseload[], recent_alerts[], misinfo_log[], pdf_url,
   stats{patients, high_risk, unseen_alerts, undiscussed_misinfo}, summary, timestamp}

Summaries are templated (instant) for meal/glucose/misinfo/report events; an LLM sentence
is generated only on dashboard_load and cached.
"""
from __future__ import annotations

import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Optional

from backend.models.state import GlucoLensState
from backend.tools import firebase_tools, openai_tools, patient_data
from backend.tools.profile_tools import normalize_alert
from backend.tools.prompts import (
    UI_SUMMARY_DIETITIAN_PROMPT,
    UI_SUMMARY_PATIENT_PROMPT,
    VERDICT_DISPLAY,
)
from backend.utils.cache import TTLCache
from backend.utils.logging import agent_logger

log = agent_logger("dashboard")

SUMMARY_CACHE_TTL_S = 1800
_summary_cache = TTLCache(max_size=256, default_ttl_s=SUMMARY_CACHE_TTL_S)

MEAL_EVENTS = ("meal_upload", "meal_confirm")
SECTION_KEYS = ("latest_meal", "glucose_insights", "alerts", "latest_misinfo", "report")


# === Tools ===

def fetch_agent_outputs(state: GlucoLensState) -> dict:
    """Collect all agent outputs from the running state."""
    keys = [
        "traffic_light", "risk_score", "risk_breakdown", "recommendations", "drug_interactions",
        "alerts", "glucose_insights",
        "claim", "query_id", "verdict", "verdict_explanation", "disclaimer", "evidence_sources",
        "nutrition_per_item", "nutrition_totals",
        "meal_items", "unrecognized_items", "meal_type", "meal_id",
        "pdf_url",
        "errors",
    ]
    return {k: state.get(k) for k in keys}


def determine_user_role(user_id: str) -> str:
    """Lookup the user's role in Firestore. Defaults to 'patient'."""
    user = firebase_tools.fetch_user(user_id) or {}
    return user.get("role") or "patient"


def fetch_dietitian_caseload(dietitian_id: str) -> list[dict]:
    """Caseload summaries (GET /patients item schema), highest risk first."""
    return patient_data.fetch_caseload(dietitian_id)


def fetch_caseload_activity(caseload: list[dict], alerts_per_patient: int = 10,
                            misinfo_per_patient: int = 10, limit: int = 20) -> tuple[list[dict], list[dict]]:
    """Recent alerts and misinfo queries across a caseload, fetched once, in parallel.
    Returns (alerts, misinfo), each newest first and tagged with patient_id/patient_name."""
    if not caseload:
        return [], []

    def _one(p: dict) -> tuple[list[dict], list[dict]]:
        pid, name = p["patient_id"], p.get("name") or p["patient_id"]
        tag = {"patient_id": pid, "patient_name": name}
        alerts = [{**a, **tag} for a in patient_data.fetch_recent_alerts(pid, limit=alerts_per_patient)]
        misinfo = [{**m, **tag} for m in patient_data.fetch_recent_misinfo(pid, limit=misinfo_per_patient)]
        return alerts, misinfo

    with ThreadPoolExecutor(max_workers=min(8, len(caseload))) as pool:
        parts = list(pool.map(_one, caseload))
    alerts = sorted((a for p in parts for a in p[0]), key=lambda a: a.get("timestamp", ""), reverse=True)
    misinfo = sorted((m for p in parts for m in p[1]), key=lambda m: m.get("timestamp", ""), reverse=True)
    return alerts[:limit], misinfo[:limit]


def fetch_recent_alerts_for_dietitian(dietitian_id: str, limit: int = 20) -> list[dict]:
    """Recent alerts from the dietitian's RTDB channel (normalized, newest first)."""
    try:
        data = firebase_tools.rtdb_ref(f"/dashboard/{dietitian_id}/alerts").get() or {}
        if not isinstance(data, dict):
            return []
        alerts = [normalize_alert(a, k) for k, a in data.items() if isinstance(a, dict)]
        alerts.sort(key=lambda a: a.get("timestamp", ""), reverse=True)
        return alerts[:limit]
    except Exception:  # noqa: BLE001
        return []


def fetch_previous_live(patient_id: str) -> dict:
    """The patient's current live payload (so unrelated events don't blank sections)."""
    try:
        data = firebase_tools.rtdb_ref(f"/dashboard/{patient_id}/live").get()
        return data if isinstance(data, dict) and data.get("view") == "patient" else {}
    except Exception:  # noqa: BLE001
        return {}


def _latest_meal_from_state(outputs: dict, timestamp: str) -> dict:
    items = outputs.get("nutrition_per_item") or outputs.get("meal_items") or []
    names = [str(i.get("name")) for i in items if isinstance(i, dict) and i.get("name")]
    return {
        "meal_id": outputs.get("meal_id") or "",
        "name": ", ".join(names[:3]) or "Meal",
        "meal_type": outputs.get("meal_type") or "unspecified",
        "traffic_light": outputs.get("traffic_light") or {},
        "risk_score": outputs.get("risk_score") or 0,
        "risk_breakdown": outputs.get("risk_breakdown") or {},
        "nutrition_totals": outputs.get("nutrition_totals") or {},
        "items": items,
        "recommendations": outputs.get("recommendations") or [],
        "drug_interactions": outputs.get("drug_interactions") or [],
        "unrecognized_items": outputs.get("unrecognized_items") or [],
        "timestamp": timestamp,
    }


def _latest_meal_from_db(meal: dict) -> dict:
    return {
        "meal_id": meal.get("meal_id", ""),
        "name": meal.get("name", "Meal"),
        "meal_type": meal.get("meal_type", "unspecified"),
        "traffic_light": meal.get("traffic_light") or {},
        "risk_score": meal.get("risk_score") or 0,
        "risk_breakdown": meal.get("risk_breakdown") or {},
        "nutrition_totals": meal.get("nutrition_totals") or {},
        "items": meal.get("meal_items") or [],
        "recommendations": meal.get("recommendations") or [],
        "drug_interactions": meal.get("drug_interactions") or [],
        "unrecognized_items": [],
        "timestamp": meal.get("timestamp", ""),
    }


def _misinfo_from_state(outputs: dict) -> dict:
    if not outputs.get("verdict"):
        return {}
    return {
        "query_id": outputs.get("query_id") or "",
        "claim": outputs.get("claim") or "",
        "verdict": outputs.get("verdict"),
        "verdict_label": VERDICT_DISPLAY.get(outputs["verdict"], {}).get("label", ""),
        "explanation": outputs.get("verdict_explanation") or "",
        "disclaimer": outputs.get("disclaimer") or "",
        "sources": outputs.get("evidence_sources") or [],
    }


def _misinfo_from_db(entry: dict) -> dict:
    return {
        "query_id": entry.get("query_id", ""),
        "claim": entry.get("claim", ""),
        "verdict": entry.get("verdict", ""),
        "verdict_label": VERDICT_DISPLAY.get(entry.get("verdict", ""), {}).get("label", ""),
        "explanation": entry.get("explanation") or "",
        "disclaimer": "",
        "sources": entry.get("sources") or [],
        "timestamp": entry.get("timestamp", ""),
    }


def build_patient_sections(outputs: dict, event: str, patient_id: str, previous: dict,
                           dry_run: bool = False) -> dict:
    """Event-scoped section update over the previous payload's sections."""
    now = _now_iso()
    sections = {k: previous.get(k) for k in SECTION_KEYS if previous.get(k) is not None}

    if event in MEAL_EVENTS:
        if outputs.get("nutrition_per_item") or outputs.get("meal_items"):
            sections["latest_meal"] = _latest_meal_from_state(outputs, now)
        if not dry_run and outputs.get("alerts") is not None:
            sections["alerts"] = outputs.get("alerts") or sections.get("alerts") or []
    elif event == "glucose_entry":
        sections["glucose_insights"] = outputs.get("glucose_insights") or []
        if outputs.get("alerts"):
            sections["alerts"] = outputs["alerts"]
    elif event == "misinformation_query":
        mi = _misinfo_from_state(outputs)
        if mi:
            sections["latest_misinfo"] = {**mi, "timestamp": now}
    elif event == "weekly_report":
        sections["report"] = {"pdf_url": outputs.get("pdf_url") or "", "timestamp": now}
    elif event == "dashboard_load":
        # Full rebuild from persisted data (sources of truth), fetched in parallel.
        # Only the (non-persisted) report link is carried over.
        sections = {"report": previous["report"]} if previous.get("report") else {}
        with ThreadPoolExecutor(max_workers=3) as pool:
            meals_f = pool.submit(patient_data.fetch_recent_meals, patient_id, None, 1)
            alerts_f = pool.submit(patient_data.fetch_recent_alerts, patient_id, 10)
            misinfo_f = pool.submit(patient_data.fetch_recent_misinfo, patient_id, 1)
            meals, alerts, misinfo = meals_f.result(), alerts_f.result(), misinfo_f.result()
        if meals:
            sections["latest_meal"] = _latest_meal_from_db(meals[0])
        sections["alerts"] = alerts
        if misinfo:
            sections["latest_misinfo"] = _misinfo_from_db(misinfo[0])
        sections["glucose_insights"] = outputs.get("glucose_insights") or []
    return sections


def _cards(sections: dict) -> list[dict]:
    """Legacy card list (kept for backwards compatibility with older UI code)."""
    meal = sections.get("latest_meal") or {}
    mi = sections.get("latest_misinfo") or {}
    return [
        {"type": "traffic_light",      "data": meal.get("traffic_light") or {}},
        {"type": "meal_breakdown",     "data": meal.get("items") or []},
        {"type": "nutrition_totals",   "data": meal.get("nutrition_totals") or {}},
        {"type": "risk_score",         "data": meal.get("risk_score") or 0},
        {"type": "recommendations",    "data": meal.get("recommendations") or []},
        {"type": "drug_interactions",  "data": meal.get("drug_interactions") or []},
        {"type": "alert_feed",         "data": sections.get("alerts") or []},
        {"type": "glucose_insights",   "data": sections.get("glucose_insights") or []},
        {"type": "misinfo_verdict",    "data": {"verdict": mi.get("verdict"),
                                                "explanation": mi.get("explanation"),
                                                "disclaimer": mi.get("disclaimer"),
                                                "sources": mi.get("sources") or []} if mi else {}},
        {"type": "unrecognized_items", "data": meal.get("unrecognized_items") or []},
    ]


def build_patient_view(outputs: dict, patient_id: str, *, event: str = "dashboard_load",
                       viewer_id: str = "", previous: Optional[dict] = None,
                       dry_run: bool = False) -> dict:
    """Assemble the patient-facing dashboard payload."""
    sections = build_patient_sections(outputs, event, patient_id, previous or {}, dry_run)
    return {
        "view": "patient",
        "user_id": viewer_id or patient_id,
        "patient_id": patient_id,
        "last_event": event,
        "preview": bool(dry_run),
        **sections,
        "cards": _cards(sections),
        "summary": generate_ui_summary(sections, role="patient", event=event, cache_key=patient_id,
                                       state_outputs=outputs),
        "timestamp": _now_iso(),
    }


def build_dietitian_view(outputs: dict, dietitian_id: str, *, event: str = "dashboard_load") -> dict:
    """Assemble the dietitian-facing dashboard payload (caseload read ONCE)."""
    caseload = fetch_dietitian_caseload(dietitian_id)
    alerts, misinfo = fetch_caseload_activity(caseload)
    stats = {
        "patients": len(caseload),
        "high_risk": sum(1 for p in caseload if p.get("risk_band") == "high"),
        "unseen_alerts": sum(int(p.get("unseen_alerts") or 0) for p in caseload),
        "undiscussed_misinfo": sum(1 for m in misinfo if not m.get("discussed")),
    }
    return {
        "view": "dietitian",
        "user_id": dietitian_id,
        "last_event": event,
        "caseload": caseload,
        "recent_alerts": alerts,
        "misinfo_log": misinfo,
        "pdf_url": outputs.get("pdf_url") or "",
        "stats": stats,
        "summary": generate_ui_summary(
            {"stats": stats, "top_patients": [
                {"name": p.get("name"), "risk": p.get("weekly_risk_score"), "band": p.get("risk_band"),
                 "unseen_alerts": p.get("unseen_alerts")} for p in caseload[:3]]},
            role="dietitian", event=event, cache_key=dietitian_id,
        ),
        "timestamp": _now_iso(),
    }


def push_realtime_to_firebase(channel: str, payload: dict) -> None:
    """Write the payload to RTDB so the frontend listener picks it up."""
    firebase_tools.push_realtime(channel, payload)


def format_for_chart(data: Any, chart_type: str) -> list:
    """Transform agent outputs into Recharts-friendly data arrays."""
    if chart_type == "nutrient_breakdown" and isinstance(data, dict):
        return [
            {"name": "Carbs (g)",   "value": float(data.get("carbs_g", 0))},
            {"name": "Protein (g)", "value": float(data.get("protein_g", 0))},
            {"name": "Fat (g)",     "value": float(data.get("fat_g", 0))},
            {"name": "Fiber (g)",   "value": float(data.get("fiber_g", 0))},
        ]
    if chart_type == "meal_items":
        return [
            {"name": i.get("name", "?"), "portion": float(i.get("portion_g", 0)),
             "gl": float(i.get("gl", 0))}
            for i in data or []
        ]
    return []


def templated_summary(sections: dict, event: str, outputs: Optional[dict] = None) -> str:
    """Instant, deterministic one-liner for event-driven updates (no LLM latency)."""
    outputs = outputs or {}
    if event in MEAL_EVENTS:
        meal = sections.get("latest_meal") or {}
        tl = meal.get("traffic_light") or {}
        risk = meal.get("risk_score") or 0
        red = [k for k, v in tl.items() if v == "red"]
        names = {"carbs": "carbs", "gl": "glycaemic load", "sodium": "sodium", "protein": "protein"}
        if meal.get("drug_interactions"):
            d = meal["drug_interactions"][0]
            return f"Heads up: {d.get('food', 'an item').replace('_', ' ')} in this meal may interact with your {d.get('medication', 'medication')}."
        if not tl:
            return "We couldn't analyse that meal — try another photo."
        if red:
            return (f"This meal scored {int(risk)}/100 risk — {', '.join(names.get(r, r) for r in red)} "
                    f"{'is' if len(red) == 1 else 'are'} well over your target.")
        if any(v == "yellow" for v in tl.values()):
            return f"Close to target (risk {int(risk)}/100) — a small tweak will make this meal even better."
        return f"Great choice — this meal is within your targets (risk {int(risk)}/100)."
    if event == "glucose_entry":
        insights = sections.get("glucose_insights") or []
        return insights[0]["headline"] + "." if insights else "Reading saved."
    if event == "misinformation_query":
        mi = sections.get("latest_misinfo") or {}
        label = mi.get("verdict_label") or "Checked"
        return f"Claim checked — {label.lower()}. Your dietitian can see this check."
    if event == "weekly_report":
        return "Your weekly report is ready." if outputs.get("pdf_url") else "Your weekly report has been generated."
    return ""


def _dietitian_template(outputs: dict) -> str:
    s = outputs.get("stats") or {}
    n, high, unseen = s.get("patients", 0), s.get("high_risk", 0), s.get("unseen_alerts", 0)
    if not n:
        return "No patients are assigned to you yet."
    parts = [f"{n} patient{'s' if n != 1 else ''} in your caseload"]
    if high:
        parts.append(f"{high} at high risk")
    if unseen:
        parts.append(f"{unseen} unseen alert{'s' if unseen != 1 else ''}")
    return ", ".join(parts) + "."


def generate_ui_summary(outputs: dict, role: str, *, event: str = "dashboard_load",
                        cache_key: str = "", state_outputs: Optional[dict] = None) -> str:
    """One-sentence insight. Templated for event updates; LLM (cached) only on dashboard_load."""
    if role == "dietitian":
        fallback = _dietitian_template(outputs)
    else:
        fallback = templated_summary(outputs, event, state_outputs)
    if event != "dashboard_load":
        return localize_strings(fallback)

    if role == "patient":
        meal = outputs.get("latest_meal") or {}
        snapshot = {
            "latest_meal": {"name": meal.get("name"), "risk_score": meal.get("risk_score"),
                            "traffic_light": meal.get("traffic_light")} if meal else None,
            "glucose": [i.get("headline") for i in (outputs.get("glucose_insights") or [])[:2]],
            "unseen_alerts": sum(1 for a in outputs.get("alerts") or [] if not a.get("seen")),
        }
        if not snapshot["latest_meal"] and not snapshot["glucose"]:
            return localize_strings("Log a meal or a glucose reading to get personalised insights.")
        payload, prompt = snapshot, UI_SUMMARY_PATIENT_PROMPT
        system = "You write one short friendly sentence. Plain text only."
    else:
        payload, prompt = outputs, UI_SUMMARY_DIETITIAN_PROMPT
        system = "You write one short clinical sentence. Plain text only."

    digest = hashlib.sha1(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()[:16]
    key = f"{role}|{cache_key}|{digest}"
    cached = _summary_cache.get(key)
    if cached:
        return cached
    try:
        text = openai_tools.chat_completion(
            system=system,
            user=prompt.format(results=json.dumps(payload, default=str), stats=json.dumps(payload, default=str)),
            max_retries=2,
            max_tokens=80,
        )
        text = " ".join(text.split()).strip().strip('"').strip()[:220]
    except Exception:  # noqa: BLE001
        log.warning("ui_summary_llm_failed")
        text = ""
    text = text or fallback
    _summary_cache.set(key, text)
    return localize_strings(text)


def localize_strings(text: str, _language: str = "en") -> str:
    """Stub. Production hook for a translation service."""
    return text


# === Internal helpers ===

def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


# === Node entry ===

def node(state: GlucoLensState) -> dict:
    user_id = state.get("user_id") or state.get("patient_id") or ""
    if not user_id:
        log.warning("dashboard_no_user")
        return {"dashboard_payload": {}, "view_role": "unknown"}

    event = state.get("event_type") or "dashboard_load"
    patient_id = state.get("patient_id") or user_id
    dry_run = bool(state.get("dry_run")) and event == "meal_upload"
    log.info("dashboard_entering", pipeline_event=event)

    try:
        role = determine_user_role(user_id)
        outputs = fetch_agent_outputs(state)

        if role == "dietitian" and not (event == "dashboard_load" and patient_id != user_id):
            payload = build_dietitian_view(outputs, user_id, event=event)
            push_realtime_to_firebase(f"/dashboard/{user_id}/live", payload)
            view_role = "dietitian"
        else:
            # Patient view (also what a dietitian sees when opening one patient's dashboard).
            previous = fetch_previous_live(patient_id)
            payload = build_patient_view(outputs, patient_id, event=event, viewer_id=user_id,
                                         previous=previous, dry_run=dry_run)
            if not dry_run:
                push_realtime_to_firebase(f"/dashboard/{patient_id}/live", payload)
            view_role = "patient"  # the payload is a patient view, whoever is looking at it

        log.info("dashboard_done", role=view_role, pipeline_event=event, pushed=not dry_run)
        return {"dashboard_payload": payload, "view_role": view_role}

    except Exception as e:  # noqa: BLE001
        log.exception("dashboard_failure")
        return {
            "dashboard_payload": {"error": "dashboard_unavailable"},
            "view_role": "unknown",
            "errors": [{"agent": "dashboard", "error": str(e)[:300]}],
        }
