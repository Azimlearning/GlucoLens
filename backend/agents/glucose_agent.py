"""
Agent 4 — Glucose Correlation Agent

Job: (a) give an immediate, plain-language read-out of a newly logged glucose reading
     against the patient's targets, and (b) correlate post-meal glucose readings with
     meal logs to identify patient-specific trigger foods.

Inputs from state:
  - event_type in ("glucose_entry", "dashboard_load")
  - patient_id (or user_id for dashboard_load)
  - glucose_value, glucose_context (glucose_entry)

Outputs to state:
  - glucose_insights: list[dict]  each {kind: "reading"|"trend"|"trigger_food", headline,
                                  subheadline, severity: "high"|"medium"|"low", action, ...}
                                  The reading insight (glucose_entry) is always first.
"""
from __future__ import annotations

import statistics
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from backend.models.state import GlucoLensState
from backend.tools import firebase_tools, patient_data
from backend.tools.drug_food_interactions import resolve_med_key
from backend.tools.normalize import food_tokens, normalize_food_name, to_float, try_parse_iso
from backend.tools.population_averages import POPULATION_AVERAGES
from backend.utils.cache import patient_profile_cache
from backend.utils.logging import agent_logger

log = agent_logger("glucose")


# === Constants ===

POST_MEAL_WINDOW_MIN = (90, 150)   # 90-150 minutes after meal (2hr peak)
PRE_MEAL_WINDOW_MIN = 30           # 0-30 minutes before meal
LOOKBACK_DAYS = 14

# MOH Malaysia CPG T2DM (2020) self-monitoring targets, mmol/L.
HYPO_MMOL = 3.9          # matches the alert agent's hypo threshold
SEVERE_HYPO_MMOL = 3.0
HYPER_MMOL = 11.0        # matches the alert agent's hyperglycaemia threshold
TARGET_LOW_MMOL = 4.4
TARGET_HIGH_BY_CONTEXT = {"fasting": 7.0, "pre_meal": 7.0, "post_meal": 8.5, "random": 10.0}
CONTEXT_LABEL = {
    "fasting": "fasting", "pre_meal": "before-meal",
    "post_meal": "after-meal", "random": "random",
}

_SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2}
_KIND_ORDER = {"reading": 0, "trend": 1, "trigger_food": 2}

# Spelling variants that should map to the same population-average key.
_SPELLING = {"kway": "kuey", "koay": "kuey", "kueh": "kuih", "kuay": "kuey", "biryani": "briyani"}
_POP_STOP = {"avg", "plain"}


# === Tools ===

def fetch_glucose_log(patient_id: str, days: int = LOOKBACK_DAYS) -> list[dict]:
    """Normalized glucose readings ({value_mmol, context, timestamp}) from the last N days."""
    return patient_data.fetch_recent_glucose(patient_id, days=days)


def fetch_meals(patient_id: str, days: int = LOOKBACK_DAYS) -> list[dict]:
    """Normalized meals from the last N days."""
    return patient_data.fetch_recent_meals(patient_id, days=days)


def classify_reading(value_mmol: float, context: str = "random") -> dict:
    """Band a single reading against MOH targets for its context."""
    ctx = context if context in TARGET_HIGH_BY_CONTEXT else "random"
    upper = TARGET_HIGH_BY_CONTEXT[ctx]
    v = to_float(value_mmol)
    if v < SEVERE_HYPO_MMOL:
        status = "very_low"
    elif v < HYPO_MMOL:
        status = "low"
    elif v <= upper:
        status = "in_range"
    elif v <= HYPER_MMOL:
        status = "high"
    else:
        status = "very_high"
    return {"status": status, "context": ctx, "target_low": TARGET_LOW_MMOL, "target_high": upper,
            "value_mmol": round(v, 1)}


def _on_insulin_or_sulfonylurea(profile: dict) -> bool:
    return any(resolve_med_key((m or {}).get("name", "") if isinstance(m, dict) else str(m))
               in ("sulfonylurea", "insulin", "glipizide", "gliclazide", "gliclazide_mr",
                   "glibenclamide", "glimepiride")
               for m in profile.get("medications") or [])


def reading_insight(value_mmol: float, context: str, profile: Optional[dict] = None) -> dict:
    """Immediate insight card for a just-logged reading."""
    c = classify_reading(value_mmol, context)
    v, label, upper = c["value_mmol"], CONTEXT_LABEL[c["context"]], c["target_high"]
    target_txt = f"target {TARGET_LOW_MMOL}–{upper} mmol/L {label}"
    hypo_risk_med = _on_insulin_or_sulfonylurea(profile or {})

    if c["status"] == "very_low":
        headline = f"{v} mmol/L is dangerously low"
        severity = "high"
        action = ("Take 15 g of fast sugar now (e.g. 3 teaspoons of sugar in water or half a glass of juice), "
                  "re-check in 15 minutes, and seek help if it stays low.")
    elif c["status"] == "low":
        headline = f"{v} mmol/L is below your safe range"
        severity = "high"
        action = ("Have 15 g of fast-acting carbohydrate and re-check in 15 minutes."
                  + (" Your glucose-lowering medication can cause lows — let your dietitian know."
                     if hypo_risk_med else ""))
    elif c["status"] == "in_range":
        headline = f"{v} mmol/L — within your {label} target"
        severity = "low"
        action = "Nice work — keep up the balanced meals and regular checks."
    elif c["status"] == "high":
        headline = f"{v} mmol/L is above your {label} target"
        severity = "medium"
        action = ("A short walk and water can help bring it down; look at the carbs in your last meal."
                  if c["context"] in ("post_meal", "random") else
                  "Review last night's dinner and snacks — heavy late carbs often raise morning readings.")
    else:
        headline = f"{v} mmol/L is very high"
        severity = "high"
        action = ("Drink water, avoid sugary food and drinks, and re-check in 2 hours. "
                  "If it stays above 15 mmol/L or you feel unwell, contact your clinic.")
    return {
        "kind": "reading",
        "headline": headline,
        "subheadline": f"Logged just now · {target_txt}",
        "severity": severity,
        "action": action,
        **c,
    }


def trend_insight(readings: list[dict]) -> Optional[dict]:
    """Time-in-range summary over the lookback window (needs ≥3 readings)."""
    values = [to_float(r.get("value_mmol")) for r in readings if r.get("value_mmol") is not None]
    if len(values) < 3:
        return None
    in_range = sum(1 for v in values if HYPO_MMOL <= v <= 10.0)
    tir = round(in_range / len(values) * 100)
    avg = round(statistics.mean(values), 1)
    lows = sum(1 for v in values if v < HYPO_MMOL)
    highs = sum(1 for v in values if v > HYPER_MMOL)
    severity = "low" if tir >= 70 and not lows else ("high" if tir < 50 or lows >= 2 else "medium")
    if lows:
        action = f"You had {lows} low reading{'s' if lows > 1 else ''} — discuss medication timing with your care team."
    elif highs:
        action = f"{highs} reading{'s were' if highs > 1 else ' was'} above {HYPER_MMOL} mmol/L — check what you ate beforehand."
    else:
        action = "Keep logging — consistent readings make your trigger-food insights more accurate."
    return {
        "kind": "trend",
        "headline": f"{tir}% of your readings were in range",
        "subheadline": f"{len(values)} readings over the last {LOOKBACK_DAYS} days · average {avg} mmol/L",
        "severity": severity,
        "action": action,
        "time_in_range_pct": tir,
        "avg_mmol": avg,
        "readings": len(values),
    }


def _meal_dish(meal: dict) -> str:
    items = meal.get("meal_items") or []
    if items and isinstance(items[0], dict) and items[0].get("name"):
        return str(items[0]["name"])
    return str(meal.get("name") or "unknown")


def correlate_meal_glucose(meals: list[dict], glucose: list[dict]) -> list[dict]:
    """Pair each meal with pre- and post-meal glucose readings."""
    results: list[dict] = []
    if not meals or not glucose:
        return results
    parsed = [(t, r) for r in glucose
              if (t := try_parse_iso(r.get("timestamp"))) is not None and r.get("value_mmol") is not None]

    for meal in meals:
        m_time = try_parse_iso(meal.get("timestamp"))
        if m_time is None:
            continue
        pre = _closest_before(parsed, m_time, PRE_MEAL_WINDOW_MIN)
        post = _closest_in_window(
            parsed,
            m_time + timedelta(minutes=POST_MEAL_WINDOW_MIN[0]),
            m_time + timedelta(minutes=POST_MEAL_WINDOW_MIN[1]),
        )
        if pre and post:
            items = meal.get("meal_items") or []
            pre_v, post_v = to_float(pre["value_mmol"]), to_float(post["value_mmol"])
            results.append({
                "meal_id": meal.get("meal_id") or meal.get("id"),
                "meal_summary": ", ".join(i.get("name", "?") for i in items[:3]) or meal.get("name", ""),
                "pre_glucose_mmol": pre_v,
                "post_glucose_mmol": post_v,
                "delta_mmol": round(post_v - pre_v, 2),
                "primary_dish": _meal_dish(meal),
                "timestamp": meal.get("timestamp"),
            })
    return results


def detect_trigger_foods(correlations: list[dict]) -> list[dict]:
    """Dishes (≥2 occurrences) whose mean post-meal delta is in the top quartile.
    Dish names are grouped case/spelling-insensitively."""
    by_dish: dict[str, list[float]] = defaultdict(list)
    display: dict[str, str] = {}
    for c in correlations:
        key = normalize_food_name(c["primary_dish"])
        by_dish[key].append(c["delta_mmol"])
        display.setdefault(key, c["primary_dish"])

    means = [
        (display[k], statistics.mean(deltas), len(deltas))
        for k, deltas in by_dish.items()
        if len(deltas) >= 2
    ]
    if len(means) < 2:
        return [{"dish": d, "avg_delta_mmol": round(m, 2), "occurrences": n} for d, m, n in means]

    threshold = statistics.quantiles([m for _, m, _ in means], n=4)[-1]
    return [
        {"dish": d, "avg_delta_mmol": round(m, 2), "occurrences": n}
        for d, m, n in means
        if m >= threshold
    ]


def _pop_tokens(name: str) -> set[str]:
    return {_SPELLING.get(t, t) for t in food_tokens(name)} - _POP_STOP


def population_key(dish: str) -> Optional[str]:
    """Best POPULATION_AVERAGES key for a dish name (exact, then token subset)."""
    key = normalize_food_name(dish)
    if key in POPULATION_AVERAGES:
        return key
    q = _pop_tokens(dish)
    best: Optional[tuple[int, str]] = None
    for k in POPULATION_AVERAGES:
        toks = _pop_tokens(k.replace("_", " "))
        if toks and toks <= q and (best is None or len(toks) > best[0]):
            best = (len(toks), k)
    return best[1] if best else None


def compare_to_population_average(patient_avg: float, dish: str) -> dict:
    """Compare this patient's avg post-meal delta against the population average for the dish."""
    k = population_key(dish)
    pop = POPULATION_AVERAGES.get(k) if k else None
    if not pop or not pop.get("avg_delta_mmol"):
        return {"comparable": False}
    pct_diff = ((patient_avg - pop["avg_delta_mmol"]) / pop["avg_delta_mmol"]) * 100
    return {
        "comparable": True,
        "patient_avg": round(patient_avg, 2),
        "population_avg": pop["avg_delta_mmol"],
        "population_n": pop["n"],
        "pct_difference": round(pct_diff, 1),
    }


def generate_insight_card(trigger: dict, comparison: dict) -> dict:
    """Compose a structured trigger-food insight for the patient dashboard."""
    pct = comparison["pct_difference"]
    severity = "high" if pct > 20 else "medium" if pct > 10 else "low"
    return {
        "kind": "trigger_food",
        "headline": (
            f"You spike {pct}% more than average from {trigger['dish']}"
            if pct > 0 else
            f"You handle {trigger['dish']} better than average ({abs(pct)}% lower spike)"
        ),
        "subheadline": (
            f"Based on {trigger['occurrences']} meals over the last {LOOKBACK_DAYS} days "
            f"(vs {comparison['population_n']} population samples)"
        ),
        "severity": severity,
        "action": (
            f"Consider reducing your portion of {trigger['dish']} or pairing it with "
            f"high-fibre sides to blunt the spike."
            if pct > 0 else
            f"Keep doing what works — your response to {trigger['dish']} is favourable."
        ),
        "dish": trigger["dish"],
        "patient_avg_delta": comparison["patient_avg"],
        "population_avg_delta": comparison["population_avg"],
        "pct_difference": pct,
    }


# === Internal helpers ===

def _closest_before(parsed: list[tuple[datetime, dict]], target: datetime,
                    max_minutes: int) -> Optional[dict]:
    earliest = target - timedelta(minutes=max_minutes)
    candidates = [(t, r) for t, r in parsed if earliest <= t <= target]
    if not candidates:
        return None
    return max(candidates, key=lambda x: x[0])[1]


def _closest_in_window(parsed: list[tuple[datetime, dict]], start: datetime,
                       end: datetime) -> Optional[dict]:
    candidates = [(t, r) for t, r in parsed if start <= t <= end]
    if not candidates:
        return None
    midpoint = start + (end - start) / 2
    return min(candidates, key=lambda x: abs(x[0] - midpoint))[1]


def _fetch_profile(patient_id: str) -> dict:
    cached = patient_profile_cache.get(patient_id)
    if cached:
        return cached
    try:
        profile = firebase_tools.fetch_patient_profile(patient_id) or {}
    except Exception:  # noqa: BLE001
        return {}
    if profile:
        patient_profile_cache.set(patient_id, profile)
    return profile


def _sort_key(i: dict) -> tuple[Any, ...]:
    return (
        _KIND_ORDER.get(i.get("kind", ""), 9),
        _SEVERITY_ORDER.get(i.get("severity", "low"), 3),
        -abs(to_float(i.get("pct_difference"))),
    )


# === Node entry ===

def node(state: GlucoLensState) -> dict:
    event = state.get("event_type")
    if event not in ("glucose_entry", "dashboard_load"):
        return {}

    patient_id = state.get("patient_id") or state.get("user_id") or ""
    if not patient_id:
        return {"glucose_insights": []}

    log.info("glucose_entering", pipeline_event=event)

    insights: list[dict] = []
    try:
        if event == "glucose_entry" and state.get("glucose_value") is not None:
            insights.append(reading_insight(
                to_float(state.get("glucose_value")),
                state.get("glucose_context") or "random",
                _fetch_profile(patient_id),
            ))

        meals = fetch_meals(patient_id)
        glucose = fetch_glucose_log(patient_id)

        trend = trend_insight(glucose)
        if trend:
            insights.append(trend)

        for t in detect_trigger_foods(correlate_meal_glucose(meals, glucose)):
            comparison = compare_to_population_average(t["avg_delta_mmol"], t["dish"])
            if comparison["comparable"]:
                insights.append(generate_insight_card(t, comparison))

        insights.sort(key=_sort_key)
        log.info("glucose_done", insights=len(insights), meals=len(meals), readings=len(glucose))
        return {"glucose_insights": insights}

    except Exception as e:  # noqa: BLE001
        log.exception("glucose_failure")
        return {
            "glucose_insights": insights,  # keep the reading insight if we got that far
            "errors": [{"agent": "glucose", "error": str(e)[:300]}],
        }
