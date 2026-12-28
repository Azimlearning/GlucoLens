"""
Read helpers for patient data (meals, glucose, alerts, misinfo log, caseload, overview).

Every function returns normalized dicts (see `profile_tools`), newest first, and never
raises — failures are logged and yield [] / {}.

Timestamps in Firestore are a mix of "Z" and "+00:00" ISO strings, so string range
queries are unreliable. We fetch the newest N docs per subcollection (ordered by the
timestamp string, which sorts correctly at second resolution) and do the time-window
filtering in Python on parsed datetimes.
"""
from __future__ import annotations

import statistics
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional

from google.cloud.firestore_v1.base_query import FieldFilter

from backend.tools import firebase_tools
from backend.tools.profile_tools import (
    normalize_alert,
    normalize_glucose,
    normalize_meal,
    normalize_misinfo,
    normalize_profile,
    normalize_user,
    parse_timestamp,
)
from backend.utils.errors import is_quota_error
from backend.utils.logging import agent_logger

log = agent_logger("patient_data")

# Upper bound of docs read per subcollection per call (demo-scale; keeps reads bounded).
MAX_DOCS = 1000
# Docs read to count unseen alerts when aggregation queries are unavailable.
UNSEEN_FALLBACK_DOCS = 200

# Time-in-range band for T2DM (international consensus), mmol/L.
TIR_LOW_MMOL = 3.9
TIR_HIGH_MMOL = 10.0

# Caseload risk bands on the 0–100 meal risk score.
RISK_BAND_MODERATE = 35.0
RISK_BAND_HIGH = 65.0

Normalizer = Callable[[dict, str], dict]

# (collection, field) pairs that can carry a patient → dietitian assignment.
_ASSIGNMENT_FIELDS = (
    ("patients", "dietitian_id"),
    ("patients", "assigned_dietitian"),
    ("users", "dietitian_id"),
    ("users", "assignedDietitian"),
)


# === Internal helpers ===

def _stream_subcollection(patient_id: str, name: str, normalizer: Normalizer,
                          max_docs: int = MAX_DOCS) -> list[dict]:
    """Newest-first normalized docs of `patients/{patient_id}/{name}`."""
    coll = firebase_tools.firestore_client().collection("patients") \
        .document(patient_id).collection(name)
    try:
        docs = list(coll.order_by("timestamp", direction="DESCENDING").limit(max_docs).stream())
    except Exception as e:  # noqa: BLE001 — e.g. missing index; fall back to an unordered read
        log.warning("ordered_read_failed", collection=name, error=str(e))
        docs = list(coll.limit(max_docs).stream())
    items = [normalizer(d.to_dict() or {}, d.id) for d in docs]
    return _sort_newest_first(items)


def _sort_newest_first(items: list[dict]) -> list[dict]:
    epoch = datetime.min.replace(tzinfo=timezone.utc)
    return sorted(items, key=lambda x: parse_timestamp(x.get("timestamp")) or epoch, reverse=True)


def _within_days(items: list[dict], days: Optional[int]) -> list[dict]:
    if days is None:
        return items
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    return [x for x in items if (parse_timestamp(x.get("timestamp")) or cutoff) > cutoff]


def _safe(label: str, fn: Callable[[], list[dict]]) -> list[dict]:
    try:
        return fn()
    except Exception as e:  # noqa: BLE001
        if is_quota_error(e):
            raise  # surfaces as a 503 instead of silently empty lists
        log.warning("patient_data_read_failed", what=label, error=str(e))
        return []


def _mean(values: list[float], ndigits: int = 1) -> Optional[float]:
    return round(statistics.mean(values), ndigits) if values else None


def risk_band(score: float) -> str:
    """Map a 0–100 risk score onto low / moderate / high."""
    if score >= RISK_BAND_HIGH:
        return "high"
    if score >= RISK_BAND_MODERATE:
        return "moderate"
    return "low"


# === Public read helpers ===

def fetch_recent_meals(patient_id: str, days: Optional[int] = 14,
                       limit: Optional[int] = None) -> list[dict]:
    """Meals from the last `days` days (None = no window), newest first."""
    # With no time window only the newest `limit` docs are needed, so read just those.
    max_docs = limit if (limit and days is None) else MAX_DOCS
    meals = _safe("meals", lambda: _within_days(
        _stream_subcollection(patient_id, "meals", normalize_meal, max_docs=max_docs), days))
    return meals[:limit] if limit else meals


def fetch_recent_glucose(patient_id: str, days: Optional[int] = 14) -> list[dict]:
    """Glucose readings from the last `days` days, newest first (readings without a value dropped)."""
    readings = _safe("glucose", lambda: _within_days(
        _stream_subcollection(patient_id, "glucose", normalize_glucose), days))
    return [r for r in readings if r.get("value_mmol") is not None]


def fetch_recent_alerts(patient_id: str, limit: Optional[int] = 20, days: Optional[int] = None) -> list[dict]:
    """Most recent alerts, newest first: at most `limit` of them, and only the last `days` days if given."""
    # A time window is applied after the read, so read the full set for it.
    max_docs = max(limit, 1) if (limit and days is None) else MAX_DOCS
    alerts = _safe("alerts", lambda: _within_days(_stream_subcollection(
        patient_id, "alerts", normalize_alert, max_docs=max_docs), days))
    return alerts[:limit] if limit else alerts


def fetch_recent_misinfo(patient_id: str, limit: int = 20) -> list[dict]:
    """Most recent misinformation checks, newest first."""
    return _safe("misinfo", lambda: _stream_subcollection(
        patient_id, "misinfo_log", normalize_misinfo, max_docs=max(limit, 1)))[:limit]


def _count(query) -> int:
    """Server-side COUNT aggregation (billed ~1 read per 1000 matches, not 1 per doc)."""
    result = query.count(alias="n").get()
    return int(result[0][0].value) if result and result[0] else 0


def count_unseen_alerts(patient_id: str) -> int:
    """Unseen alerts, counted with aggregation queries instead of reading every alert doc.

    Current docs carry `seen`; legacy docs carry only `read` (and get `seen: true` once marked).
    unseen = seen==false  +  read==false  −  (read==false and seen==true).
    Falls back to reading the newest docs if aggregation is unavailable.
    """
    coll = firebase_tools.firestore_client().collection("patients") \
        .document(patient_id).collection("alerts")
    try:
        unseen = _count(coll.where(filter=FieldFilter("seen", "==", False)))
        legacy = _count(coll.where(filter=FieldFilter("read", "==", False)))
        if legacy:
            legacy -= _count(coll.where(filter=FieldFilter("read", "==", False))
                             .where(filter=FieldFilter("seen", "==", True)))
        return unseen + max(legacy, 0)
    except Exception as e:  # noqa: BLE001
        if is_quota_error(e):
            raise
        log.warning("unseen_count_aggregation_failed", error=str(e))
    alerts = _safe("alerts", lambda: _stream_subcollection(
        patient_id, "alerts", normalize_alert, max_docs=UNSEEN_FALLBACK_DOCS))
    return sum(1 for a in alerts if not a.get("seen"))


# === Caseload ===

def assigned_patient_ids(dietitian_id: str) -> list[str]:
    """Patient uids assigned to a dietitian via `dietitian_id` or `assigned_dietitian`.

    Uses equality queries on the top-level `patients/{uid}` docs and `users/{uid}` docs
    (single-field indexes, no N+1). Only if those find nobody do we fall back to scanning
    `patients/*/profile/main`, for projects where only the profile sub-doc is populated.
    """
    db = firebase_tools.firestore_client()
    ids: set[str] = set()
    for collection, field in _ASSIGNMENT_FIELDS:
        try:
            for doc in db.collection(collection).where(filter=FieldFilter(field, "==", dietitian_id)).stream():
                ids.add(doc.id)
        except Exception as e:  # noqa: BLE001
            log.warning("caseload_query_failed", collection=collection, field=field, error=str(e))
    if ids:
        return sorted(ids)

    log.info("caseload_fallback_scan", dietitian_id=dietitian_id)
    for patient_ref in db.collection("patients").list_documents():
        main = patient_ref.collection("profile").document("main").get()
        if main.exists and normalize_profile(main.to_dict()).get("dietitian_id") == dietitian_id:
            ids.add(patient_ref.id)
    return sorted(ids)


def _caseload_entry(patient_id: str) -> dict:
    """One GET /patients item for a patient."""
    profile = firebase_tools.fetch_patient_profile(patient_id) or normalize_profile(None)
    user = firebase_tools.fetch_user(patient_id) or normalize_user(None, patient_id)
    meals = fetch_recent_meals(patient_id, days=None, limit=50)
    week = _within_days(meals, 7)
    weekly_risk = _mean([float(m["risk_score"]) for m in week]) or 0.0
    return {
        "patient_id": patient_id,
        "name": user.get("name") or profile.get("name") or patient_id,
        "age": profile.get("age"),
        "sex": profile.get("sex"),
        "hba1c": profile.get("hba1c"),
        "diagnosed": profile.get("diagnosed"),
        "weekly_risk_score": weekly_risk,
        "meals_logged_recent": len(week),
        "last_meal_at": meals[0]["timestamp"] if meals else None,
        "unseen_alerts": count_unseen_alerts(patient_id),
        "risk_band": risk_band(weekly_risk),
    }


def fetch_caseload(dietitian_id: str) -> list[dict]:
    """Caseload summaries for a dietitian, sorted by weekly risk (highest first)."""
    try:
        patient_ids = assigned_patient_ids(dietitian_id)
        if not patient_ids:
            return []
        with ThreadPoolExecutor(max_workers=min(8, len(patient_ids))) as pool:
            entries = list(pool.map(_caseload_entry, patient_ids))
        return sorted(entries, key=lambda e: e["weekly_risk_score"], reverse=True)
    except Exception as e:  # noqa: BLE001
        if is_quota_error(e):
            raise
        log.warning("caseload_fetch_failed", error=str(e))
        return []


# === Overview ===

def compute_stats(meals: list[dict], glucose: list[dict], alerts_unseen: int) -> dict:
    """Summary stats for an overview window."""
    values = [float(r["value_mmol"]) for r in glucose if r.get("value_mmol") is not None]
    in_range = [v for v in values if TIR_LOW_MMOL <= v <= TIR_HIGH_MMOL]
    return {
        "avg_risk": _mean([float(m.get("risk_score") or 0) for m in meals]),
        "meals_count": len(meals),
        "avg_glucose": _mean(values),
        "time_in_range_pct": round(len(in_range) / len(values) * 100, 1) if values else None,
        "alerts_unseen": alerts_unseen,
    }


def build_overview(patient_id: str) -> dict:
    """Everything a patient-detail view needs in one call (GET /patients/{id}/overview)."""
    try:
        # Independent Firestore reads run in parallel (a slow network made them add up to 15-30 s).
        jobs = {
            "profile": lambda: firebase_tools.fetch_patient_profile(patient_id),
            "user": lambda: firebase_tools.fetch_user(patient_id),
            "meals": lambda: fetch_recent_meals(patient_id, days=14),
            "glucose": lambda: fetch_recent_glucose(patient_id, days=14),
            "alerts": lambda: fetch_recent_alerts(patient_id, limit=20),
            "unseen": lambda: count_unseen_alerts(patient_id),
            "misinfo": lambda: fetch_recent_misinfo(patient_id, limit=20),
        }
        with ThreadPoolExecutor(max_workers=len(jobs), thread_name_prefix="overview") as pool:
            futures = {k: pool.submit(fn) for k, fn in jobs.items()}
            got = {k: f.result() for k, f in futures.items()}
        profile = got["profile"] or normalize_profile(None)
        user = got["user"] or normalize_user(None, patient_id)
        meals, glucose, misinfo = got["meals"], got["glucose"], got["misinfo"]
        alerts = got["alerts"] or []
        unseen = int(got["unseen"] or 0)
        dietitian_id = profile.get("dietitian_id") or ""
        dietitian = (firebase_tools.fetch_user(dietitian_id) if dietitian_id else None) or {}
        return {
            "user": user,
            "profile": profile,
            "dietitian": {"uid": dietitian_id, "name": dietitian.get("name") or ""},
            "meals": meals,
            "glucose": glucose,
            "alerts": alerts,
            "misinfo": misinfo,
            "stats": compute_stats(meals, glucose, unseen),
        }
    except Exception as e:  # noqa: BLE001
        if is_quota_error(e):
            raise
        log.warning("overview_failed", error=str(e))
        return {}
