"""
Agent 10 — Clinical Meeting Scheduler

Job: Generate a structured dietitian-patient meeting agenda based on the patient's
     recent nutrition data, glucose readings, alerts, misinformation checks and profile.

Follows: Malaysian Dietary Guidelines 2020, MOH CPG for T2DM, PDM guidelines.

Inputs: patient_id (called directly via orchestrator.generate_meeting_plan, not a graph node)
Outputs: meeting_plan dict
  {meeting_date_suggestion, priority: routine|urgent|critical, duration_min, agenda_items[
   {order, topic, duration_min, talking_points[], clinical_basis}], key_concerns[],
   dietary_targets_to_review[{nutrient, current_avg, target, unit, status}],
   recommended_actions[], follow_up_interval_weeks, patient_id, patient_name, generated_at,
   data_window{meals, glucose_readings, alerts, misinfo}, fallback: bool}
"""
from __future__ import annotations

import statistics
from typing import Any

from backend.tools import firebase_tools, openai_tools, patient_data
from backend.tools.normalize import med_label, now_iso, to_float
from backend.tools.profile_tools import DEFAULT_TARGETS
from backend.tools.prompts import MEETING_AGENDA_PROMPT, MEETING_SYSTEM_PROMPT
from backend.utils.logging import agent_logger

log = agent_logger("scheduling")

LOOKBACK_DAYS = 14
PRIORITIES = ("routine", "urgent", "critical")


# === Tools ===

def fetch_recent_meals(patient_id: str, limit: int = 20) -> list[dict]:
    """Every meal from the last 14 days; if none, the most recent `limit` meals ever logged."""
    meals = patient_data.fetch_recent_meals(patient_id, days=LOOKBACK_DAYS)
    return meals or patient_data.fetch_recent_meals(patient_id, days=None, limit=limit)


def fetch_recent_glucose(patient_id: str, limit: int = 40) -> list[dict]:
    """Every reading from the last 14 days; if none, the most recent `limit` readings ever logged."""
    readings = patient_data.fetch_recent_glucose(patient_id, days=LOOKBACK_DAYS)
    return readings or patient_data.fetch_recent_glucose(patient_id, days=None)[:limit]


def fetch_recent_alerts(patient_id: str) -> list[dict]:
    return patient_data.fetch_recent_alerts(patient_id, limit=None, days=LOOKBACK_DAYS)


def fetch_recent_misinfo(patient_id: str, limit: int = 5) -> list[dict]:
    return patient_data.fetch_recent_misinfo(patient_id, limit=limit)


def _avg(values: list[float]) -> float:
    return round(statistics.mean(values), 1) if values else 0.0


def meal_stats(meals: list[dict]) -> dict:
    tot = [m.get("nutrition_totals") or {} for m in meals]
    risks = [to_float(m.get("risk_score")) for m in meals]
    return {
        "count": len(meals),
        "avg_risk": _avg(risks),
        "high_risk": sum(1 for r in risks if r >= 65),
        "avg_calories": _avg([to_float(t["calories_kcal"]) for t in tot if "calories_kcal" in t]),
        "avg_carbs": _avg([to_float(t["carbs_g"]) for t in tot if "carbs_g" in t]),
        "avg_gl": _avg([to_float(t["glycemic_load"]) for t in tot if "glycemic_load" in t]),
        "avg_sodium": _avg([to_float(t["sodium_mg"]) for t in tot if "sodium_mg" in t]),
    }


def _summarise_meals(meals: list[dict]) -> str:
    if not meals:
        return "No meals logged in the recent period."
    s = meal_stats(meals)
    worst = sorted(meals, key=lambda m: to_float(m.get("risk_score")), reverse=True)[:3]
    worst_txt = "; ".join(f"{m.get('name', 'Meal')} (risk {int(to_float(m.get('risk_score')))})" for m in worst)
    return (
        f"{s['count']} meals logged. Avg risk score: {s['avg_risk']}/100. "
        f"High-risk meals: {s['high_risk']}. Avg per meal: {round(s['avg_calories'])} kcal, "
        f"{round(s['avg_carbs'])} g carbs, GL {s['avg_gl']}, {round(s['avg_sodium'])} mg sodium. "
        f"Highest-risk meals: {worst_txt}."
    )


def _summarise_glucose(readings: list[dict]) -> str:
    values = [to_float(r.get("value_mmol")) for r in readings if r.get("value_mmol") is not None]
    if not values:
        return "No glucose readings available."
    hypos = sum(1 for v in values if v < 3.9)
    hypers = sum(1 for v in values if v > 11.0)
    tir = round(sum(1 for v in values if 3.9 <= v <= 10.0) / len(values) * 100)
    return (
        f"{len(values)} readings. Avg: {_avg(values)} mmol/L (range {round(min(values), 1)}–"
        f"{round(max(values), 1)}). Time in range (3.9–10.0): {tir}%. "
        f"Hypoglycaemia events (<3.9): {hypos}. Hyperglycaemia events (>11.0): {hypers}."
    )


def _summarise_alerts(alerts: list[dict]) -> str:
    if not alerts:
        return "No recent alerts."
    critical = sum(1 for a in alerts if a.get("severity") == "critical")
    moderate = sum(1 for a in alerts if a.get("severity") == "moderate")
    types = sorted({str(a.get("breach_type") or "?").replace("_", " ") for a in alerts})
    return (f"{len(alerts)} alerts. Critical: {critical}. Moderate: {moderate}. "
            f"Types: {', '.join(types[:6])}.")


def _summarise_misinfo(entries: list[dict]) -> str:
    if not entries:
        return "None."
    return "; ".join(
        f"\"{(e.get('claim') or '')[:120]}\" → {str(e.get('verdict') or '?').replace('_', ' ')}"
        f"{'' if e.get('discussed') else ' (not yet discussed)'}"
        for e in entries[:5]
    )


def _build_patient_summary(profile: dict, user: dict) -> str:
    name = user.get("name") or profile.get("name") or "Patient"
    meds = ", ".join(med_label(m) for m in profile.get("medications") or []) or "None"
    t = {**DEFAULT_TARGETS, **(profile.get("targets") or {})}
    return (
        f"Name: {name}, Age: {profile.get('age') or '?'}, Sex: {profile.get('sex') or '?'}, "
        f"BMI: {profile.get('bmi') or '?'}, HbA1c: {profile.get('hba1c') or '?'}%, "
        f"T2DM since: {profile.get('diagnosed') or '?'}. Medications: {meds}. "
        f"Allergens: {', '.join(profile.get('allergens') or []) or 'None'}. "
        f"Targets: {round(t['calories_kcal_daily'])} kcal/day, {round(t['carbs_g_daily'])} g carbs/day, "
        f"per meal ≤{round(t['carbs_g_per_meal'])} g carbs, GL ≤{round(t['glycemic_load_per_meal'])}, "
        f"sodium ≤{round(t['sodium_mg_per_meal'])} mg, protein ≥{round(t['protein_g_per_meal_min'])} g."
    )


def _str_list(value: Any, limit: int = 8) -> list[str]:
    return [str(x).strip() for x in (value if isinstance(value, list) else []) if str(x).strip()][:limit]


def validate_meeting_plan(raw: Any) -> dict | None:
    """Coerce the LLM plan into the documented schema; None if it is unusable."""
    if not isinstance(raw, dict):
        return None
    items_in = raw.get("agenda_items")
    if not isinstance(items_in, list) or not items_in:
        return None
    items: list[dict] = []
    for n, it in enumerate(items_in[:8], start=1):
        if not isinstance(it, dict) or not str(it.get("topic") or "").strip():
            continue
        items.append({
            "order": n,
            "topic": str(it["topic"]).strip()[:120],
            "duration_min": max(1, min(60, int(to_float(it.get("duration_min"), 5)))),
            "talking_points": _str_list(it.get("talking_points"), 6),
            "clinical_basis": str(it.get("clinical_basis") or "MOH CPG T2DM 2020")[:120],
        })
    if not items:
        return None
    targets: list[dict] = []
    for t in raw.get("dietary_targets_to_review") or []:
        if isinstance(t, dict) and t.get("nutrient"):
            status = str(t.get("status") or "").lower()
            targets.append({
                "nutrient": str(t["nutrient"]),
                "current_avg": round(to_float(t.get("current_avg")), 1),
                "target": round(to_float(t.get("target")), 1),
                "unit": str(t.get("unit") or ""),
                "status": status if status in ("over", "under", "on_target") else "on_target",
            })
    priority = str(raw.get("priority") or "routine").lower()
    return {
        "meeting_date_suggestion": str(raw.get("meeting_date_suggestion") or "within 2 weeks")[:60],
        "priority": priority if priority in PRIORITIES else "routine",
        "duration_min": max(10, min(120, int(to_float(raw.get("duration_min"),
                                                       sum(i["duration_min"] for i in items))))),
        "agenda_items": items,
        "key_concerns": _str_list(raw.get("key_concerns")),
        "dietary_targets_to_review": targets[:8],
        "recommended_actions": _str_list(raw.get("recommended_actions")),
        "follow_up_interval_weeks": max(1, min(26, int(to_float(raw.get("follow_up_interval_weeks"), 4)))),
    }


def fallback_meeting_plan(profile: dict, meals: list[dict], readings: list[dict],
                          alerts: list[dict], misinfo: list[dict]) -> dict:
    """Deterministic, data-driven plan used when the LLM is unavailable."""
    s = meal_stats(meals)
    t = {**DEFAULT_TARGETS, **(profile.get("targets") or {})}
    values = [to_float(r.get("value_mmol")) for r in readings if r.get("value_mmol") is not None]
    hypos = sum(1 for v in values if v < 3.9)
    critical = sum(1 for a in alerts if a.get("severity") == "critical")
    undiscussed = [m for m in misinfo if not m.get("discussed")]

    concerns: list[str] = []
    if not meals:
        concerns.append("Insufficient meal data — encourage daily meal logging")
    if s["avg_carbs"] > t["carbs_g_per_meal"]:
        concerns.append(f"Average carbs {round(s['avg_carbs'])} g/meal exceed the {round(t['carbs_g_per_meal'])} g target")
    if s["avg_sodium"] > t["sodium_mg_per_meal"]:
        concerns.append(f"Average sodium {round(s['avg_sodium'])} mg/meal exceeds the {round(t['sodium_mg_per_meal'])} mg target")
    if hypos:
        concerns.append(f"{hypos} hypoglycaemic reading(s) — review medication timing and meal regularity")
    if undiscussed:
        concerns.append(f"{len(undiscussed)} health claim(s) checked by the patient not yet discussed")

    items = [
        {"order": 1, "topic": "Glucose control review", "duration_min": 10,
         "talking_points": ["Review recent readings and time in range", "Discuss any lows or highs and their context"],
         "clinical_basis": "MOH CPG T2DM 2020"},
        {"order": 2, "topic": "Dietary intake review", "duration_min": 10,
         "talking_points": ["Review highest-risk meals together", "Agree on practical portion and preparation swaps"],
         "clinical_basis": "Malaysian Dietary Guidelines 2020"},
        {"order": 3, "topic": "Medication, lifestyle and questions", "duration_min": 10,
         "talking_points": ["Medication adherence and timing with meals", "Physical activity",
                            *(["Discuss the health claims the patient looked up"] if undiscussed else [])],
         "clinical_basis": "PDM guideline"},
    ]
    targets_review = [
        {"nutrient": "carbs", "current_avg": s["avg_carbs"], "target": t["carbs_g_per_meal"], "unit": "g/meal",
         "status": "over" if s["avg_carbs"] > t["carbs_g_per_meal"] else "on_target"},
        {"nutrient": "sodium", "current_avg": s["avg_sodium"], "target": t["sodium_mg_per_meal"], "unit": "mg/meal",
         "status": "over" if s["avg_sodium"] > t["sodium_mg_per_meal"] else "on_target"},
    ] if meals else []
    priority = "critical" if critical or hypos >= 2 else ("urgent" if s["high_risk"] >= 3 or hypos else "routine")
    return {
        "meeting_date_suggestion": "within 1 week" if priority != "routine" else "within 2 weeks",
        "priority": priority,
        "duration_min": 30,
        "agenda_items": items,
        "key_concerns": concerns or ["No major concerns in the recent data"],
        "dietary_targets_to_review": targets_review,
        "recommended_actions": ["Continue daily meal and glucose logging",
                                "Schedule a follow-up review of glucose trends"],
        "follow_up_interval_weeks": 2 if priority != "routine" else 4,
    }


def generate_meeting_plan(patient_id: str) -> dict:
    """Generate a clinical meeting agenda for a patient. Main public function."""
    log.info("scheduling_entering")

    profile = firebase_tools.fetch_patient_profile(patient_id) or {}
    user = firebase_tools.fetch_user(patient_id) or {}
    meals = fetch_recent_meals(patient_id)
    glucose = fetch_recent_glucose(patient_id)
    alerts = fetch_recent_alerts(patient_id)
    misinfo = fetch_recent_misinfo(patient_id)

    prompt = MEETING_AGENDA_PROMPT.format(
        patient_summary=_build_patient_summary(profile, user),
        nutrition_summary=_summarise_meals(meals),
        glucose_summary=_summarise_glucose(glucose),
        alerts_summary=_summarise_alerts(alerts),
        misinfo_summary=_summarise_misinfo(misinfo),
    )

    raw = openai_tools.json_with_retry(
        lambda system: openai_tools.chat_json(system, prompt, fallback=None),
        MEETING_SYSTEM_PROMPT,
        validate=lambda r: validate_meeting_plan(r) is not None,
        label="scheduling_plan",
    )
    plan = validate_meeting_plan(raw)
    used_fallback = plan is None
    if plan is None:
        log.warning("scheduling_fallback_plan")
        plan = fallback_meeting_plan(profile, meals, glucose, alerts, misinfo)

    plan.update({
        "patient_id": patient_id,
        "patient_name": user.get("name") or profile.get("name") or "",
        "generated_at": now_iso(),
        "data_window": {"meals": len(meals), "glucose_readings": len(glucose),
                        "alerts": len(alerts), "misinfo": len(misinfo)},
        "fallback": used_fallback,
    })
    log.info("scheduling_done", priority=plan.get("priority"), fallback=used_fallback)
    return plan
