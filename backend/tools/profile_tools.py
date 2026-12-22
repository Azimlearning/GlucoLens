"""
Canonical shapes for patient profiles, meals, alerts, glucose readings and misinfo
log entries.

Firestore holds a mix of legacy (seeded) and current document shapes. Every read path
runs documents through these normalizers so agents, routers and the frontend only ever
see one canonical shape. All functions are pure and never raise on odd input.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

# MOH Malaysia CPG (T2DM, 2020) per-meal defaults, used when a profile has no explicit targets.
DEFAULT_TARGETS: dict[str, float] = {
    "carbs_g_per_meal": 45.0,
    "glycemic_load_per_meal": 15.0,
    "sodium_mg_per_meal": 600.0,
    "protein_g_per_meal_min": 15.0,
    "calories_kcal_daily": 1800.0,
    "carbs_g_daily": 135.0,
}

# Legacy flat profile fields that map onto canonical `targets` keys.
_LEGACY_TARGET_FIELDS: dict[str, str] = {
    "daily_calorie_target": "calories_kcal_daily",
    "daily_carb_target_g": "carbs_g_daily",
}

SEVERITIES = ("minor", "moderate", "critical")
_SEVERITY_ALIASES: dict[str, str] = {
    "low": "minor",
    "info": "minor",
    "minor": "minor",
    "medium": "moderate",
    "moderate": "moderate",
    "warning": "moderate",
    "high": "critical",
    "severe": "critical",
    "critical": "critical",
}

# Legacy meals stored a single colour string; "amber" is the old name for "yellow".
_BAND_ALIASES: dict[str, str] = {"amber": "yellow", "orange": "yellow"}

GLUCOSE_CONTEXTS = ("pre_meal", "post_meal", "fasting", "random")


# === Primitive coercion helpers ===

def parse_timestamp(value: Any) -> Optional[datetime]:
    """Parse an ISO string ("Z" or "+00:00"), epoch number or datetime into an aware UTC datetime."""
    if value is None or value == "":
        return None
    try:
        if isinstance(value, datetime):
            dt = value
        elif isinstance(value, (int, float)):
            seconds = value / 1000 if value > 1e11 else value  # tolerate epoch millis
            dt = datetime.fromtimestamp(seconds, tz=timezone.utc)
        elif isinstance(value, str):
            s = value.strip()
            if s.endswith("Z"):
                s = s[:-1] + "+00:00"
            dt = datetime.fromisoformat(s)
        else:
            return None
    except (ValueError, TypeError, OverflowError, OSError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def to_iso(value: Any) -> str:
    """Canonical timestamp string: ISO8601 UTC with a trailing "Z". "" if unparseable."""
    dt = parse_timestamp(value)
    if dt is None:
        return ""
    return dt.isoformat().replace("+00:00", "Z")


def _num(value: Any) -> Optional[float]:
    """Coerce to float, or None if not numeric."""
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _int(value: Any) -> Optional[int]:
    n = _num(value)
    return int(n) if n is not None else None


def _first(raw: dict, *keys: str) -> Any:
    """First non-empty value among `keys`."""
    for k in keys:
        v = raw.get(k)
        if v is not None and v != "":
            return v
    return None


def _as_list(value: Any) -> list:
    if value is None:
        return []
    if isinstance(value, (list, tuple, set)):
        return list(value)
    return [value]


# === Profiles ===

def normalize_medications(value: Any) -> list[dict]:
    """Medications as [{name, dose}] — accepts plain strings or dicts."""
    meds: list[dict] = []
    for m in _as_list(value):
        if isinstance(m, str) and m.strip():
            meds.append({"name": m.strip(), "dose": ""})
        elif isinstance(m, dict) and (m.get("name") or "").strip():
            meds.append({"name": str(m["name"]).strip(), "dose": str(m.get("dose") or "").strip()})
    return meds


def normalize_targets(raw: dict) -> dict[str, float]:
    """Explicit `targets` dict wins, then legacy daily_* fields, then MOH defaults."""
    targets = dict(DEFAULT_TARGETS)
    for legacy_key, canonical_key in _LEGACY_TARGET_FIELDS.items():
        n = _num(raw.get(legacy_key))
        if n and n > 0:
            targets[canonical_key] = n
    explicit = raw.get("targets")
    if isinstance(explicit, dict):
        for k, v in explicit.items():
            n = _num(v)
            if n is not None and n > 0:
                targets[k] = n
    return targets


def normalize_profile(raw: Optional[dict]) -> dict:
    """Canonical patient profile, tolerant of the legacy flat shape.

    Returns: {uid, name, age, sex, hba1c, diagnosed, bmi, weight_kg, height_cm,
              medications[{name, dose}], allergens[], targets{...}, dietitian_id,
              assigned_dietitian (alias of dietitian_id), language_preference}
    """
    raw = raw if isinstance(raw, dict) else {}

    sex = _first(raw, "sex", "gender")
    allergens: list[str] = []
    for a in _as_list(raw.get("allergens")) + _as_list(raw.get("allergies")):
        if isinstance(a, str) and a.strip() and a.strip().lower() not in allergens:
            allergens.append(a.strip().lower())

    dietitian_id = _first(raw, "dietitian_id", "assigned_dietitian", "assignedDietitian") or ""

    return {
        "uid": raw.get("uid") or "",
        "name": _first(raw, "name", "displayName") or "",
        "age": _int(raw.get("age")),
        "sex": str(sex).lower() if sex else "",
        "hba1c": _num(_first(raw, "hba1c", "hba1c_percent")),
        "diagnosed": _int(_first(raw, "diagnosed", "diagnosis_year", "diagnosed_year")),
        "bmi": _num(raw.get("bmi")),
        "weight_kg": _num(raw.get("weight_kg")),
        "height_cm": _num(raw.get("height_cm")),
        "medications": normalize_medications(raw.get("medications")),
        "allergens": allergens,
        "targets": normalize_targets(raw),
        "dietitian_id": dietitian_id,
        "assigned_dietitian": dietitian_id,
        "language_preference": raw.get("language_preference") or "en",
    }


def normalize_user(raw: Optional[dict], uid: str = "") -> dict:
    """Canonical `users/{uid}` doc: guarantees `uid`, `name` (and `displayName` alias), `role`."""
    raw = dict(raw) if isinstance(raw, dict) else {}
    name = _first(raw, "name", "displayName") or ""
    raw["uid"] = raw.get("uid") or uid
    raw["name"] = name
    raw["displayName"] = name
    raw["role"] = raw.get("role") or "patient"
    return raw


# === Meals ===

def _normalize_band(value: Any) -> str:
    s = str(value or "").strip().lower()
    return _BAND_ALIASES.get(s, s)


def normalize_traffic_light(value: Any) -> dict[str, str]:
    """Dict of nutrient → band. A legacy single string becomes {"overall": band}."""
    if isinstance(value, dict):
        return {str(k): _normalize_band(v) for k, v in value.items() if v}
    if isinstance(value, str) and value.strip():
        return {"overall": _normalize_band(value)}
    return {}


def complete_meal_item(item: dict) -> dict:
    """Ensure a meal item carries `nutrition` (for its portion) and `match` before it is saved.

    Recomputes `nutrition` from `nutrition_per_100g` × `portion_g` when both are present, so a
    portion the patient adjusted on the confirm screen is reflected in the stored item.
    """
    out = dict(item) if isinstance(item, dict) else {}
    per_100g = out.get("nutrition_per_100g")
    portion = _num(out.get("portion_g"))
    if isinstance(per_100g, dict) and portion is not None and portion >= 0:
        out["nutrition"] = {k: round((_num(v) or 0.0) * portion / 100.0, 1) for k, v in per_100g.items()}
    elif not isinstance(out.get("nutrition"), dict):
        out["nutrition"] = {}
    if not isinstance(out.get("match"), dict):
        out["match"] = {}
    return out


def normalize_meal(raw: dict, doc_id: str = "") -> dict:
    """Canonical meal: adds `meal_id`, `name`, `timestamp`, float `risk_score`,
    dict `traffic_light`, `nutrition_totals` (built from legacy calories/carbs_g if absent),
    and list `meal_items` / `recommendations` / `drug_interactions`."""
    meal = dict(raw) if isinstance(raw, dict) else {}
    items = [i for i in _as_list(meal.get("meal_items")) if isinstance(i, dict)]

    totals = meal.get("nutrition_totals") if isinstance(meal.get("nutrition_totals"), dict) else {}
    totals = dict(totals)
    if "calories_kcal" not in totals and _num(meal.get("calories")) is not None:
        totals["calories_kcal"] = _num(meal.get("calories"))
    if "carbs_g" not in totals and _num(meal.get("carbs_g")) is not None:
        totals["carbs_g"] = _num(meal.get("carbs_g"))

    risk = _num(_first(meal, "risk_score", "meal_risk_score"))
    item_names = ", ".join(str(i.get("name")) for i in items[:3] if i.get("name"))

    meal.update({
        "meal_id": meal.get("meal_id") or meal.get("id") or doc_id,
        "name": meal.get("name") or item_names or "Meal",
        "meal_type": meal.get("meal_type") or "unspecified",
        "timestamp": to_iso(meal.get("timestamp")),
        "risk_score": risk if risk is not None else 0.0,
        "traffic_light": normalize_traffic_light(meal.get("traffic_light")),
        "nutrition_totals": totals,
        "meal_items": items,
        "recommendations": _as_list(meal.get("recommendations")),
        "drug_interactions": _as_list(meal.get("drug_interactions")),
    })
    return meal


# === Alerts ===

def normalize_severity(value: Any) -> str:
    return _SEVERITY_ALIASES.get(str(value or "").strip().lower(), "moderate")


def normalize_alert(raw: dict, doc_id: str = "") -> dict:
    """Canonical alert: `alert_id`, bool `seen` (falls back to legacy `read`),
    `severity` ∈ {minor, moderate, critical}, `breach_type` (falls back to `type`), `timestamp`."""
    alert = dict(raw) if isinstance(raw, dict) else {}
    seen = alert.get("seen")
    if seen is None:
        seen = alert.get("read")
    breach_type = alert.get("breach_type") or alert.get("type") or "unknown"
    alert.update({
        "alert_id": alert.get("alert_id") or alert.get("id") or doc_id,
        "seen": bool(seen),
        "severity": normalize_severity(alert.get("severity")),
        "breach_type": breach_type,
        "message": alert.get("message") or str(breach_type).replace("_", " ").capitalize(),
        "timestamp": to_iso(alert.get("timestamp")),
        "meal_id": alert.get("meal_id") or "",
    })
    return alert


# === Glucose readings ===

def normalize_glucose(raw: dict, doc_id: str = "") -> dict:
    """Canonical reading: `reading_id`, float `value_mmol`, `context`, `timestamp`."""
    reading = dict(raw) if isinstance(raw, dict) else {}
    value = _num(_first(reading, "value_mmol", "glucose_value", "value"))
    context = str(reading.get("context") or "").strip().lower()
    reading.update({
        "reading_id": reading.get("reading_id") or reading.get("id") or doc_id,
        "value_mmol": round(value, 2) if value is not None else None,
        "context": context if context in GLUCOSE_CONTEXTS else "random",
        "timestamp": to_iso(reading.get("timestamp")),
    })
    return reading


# === Misinformation log ===

def normalize_misinfo(raw: dict, doc_id: str = "") -> dict:
    """Canonical misinfo log entry: `query_id`, `claim`, `verdict`, `explanation`, bool `seen`/`discussed`,
    list `sources`, `timestamp`."""
    entry = dict(raw) if isinstance(raw, dict) else {}
    entry.update({
        "query_id": entry.get("query_id") or entry.get("id") or doc_id,
        "claim": entry.get("claim") or entry.get("raw_query") or "",
        "verdict": entry.get("verdict") or "",
        "explanation": entry.get("explanation") or entry.get("verdict_explanation") or "",
        "seen": bool(entry.get("seen")),
        "discussed": bool(entry.get("discussed")),
        "sources": [s for s in _as_list(entry.get("sources")) if isinstance(s, dict)],
        "timestamp": to_iso(entry.get("timestamp")),
    })
    return entry
