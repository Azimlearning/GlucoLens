"""
Alerts endpoints.

POST /alerts/seen    — mark alerts seen (patient: own alerts; dietitian: alerts of assigned patients),
                       in Firestore and in the caller's RTDB feed. Unknown ids are ignored.
GET  /alerts/recent  — patient: own alerts; dietitian: assigned patients' alerts. Newest first, + unseen count.
"""
from fastapi import APIRouter, Depends, Query

from backend.middleware.auth import ROLE_DIETITIAN, require_user
from backend.models.requests import AlertSeenRequest
from backend.models.responses import AlertsResponse
from backend.tools import firebase_tools, patient_data
from backend.tools.normalize import now_iso
from backend.utils.logging import agent_logger

log = agent_logger("alerts_router")

router = APIRouter(prefix="/alerts", tags=["alerts"])


def _mark_firestore_seen(owner_ids: list[str], alert_ids: list[str]) -> int:
    """Set seen=true on the alert docs that exist under any of the owners. Returns count."""
    db = firebase_tools.firestore_client()
    refs = [
        db.collection("patients").document(pid).collection("alerts").document(aid)
        for pid in owner_ids for aid in alert_ids
    ]
    if not refs:
        return 0
    seen_at = now_iso()
    batch = db.batch()
    updated = 0
    for snap in db.get_all(refs):
        if snap.exists:
            batch.update(snap.reference, {"seen": True, "seen_at": seen_at})
            updated += 1
    if updated:
        batch.commit()
        for pid in owner_ids:
            firebase_tools.mark_changed(pid, "alerts")
    return updated


def _mark_feed_seen(uid: str, alert_ids: list[str]) -> int:
    """Set seen=true on entries of /dashboard/{uid}/alerts that exist (never creates stubs)."""
    feed = firebase_tools.rtdb_ref(f"/dashboard/{uid}/alerts").get() or {}
    if not isinstance(feed, dict):
        return 0
    updates = {f"{aid}/seen": True for aid in alert_ids if aid in feed}
    if updates:
        firebase_tools.rtdb_ref(f"/dashboard/{uid}/alerts").update(updates)
    return len(updates)


@router.post("/seen")
def mark_seen(payload: AlertSeenRequest, user: dict = Depends(require_user)) -> dict:
    uid = user["uid"]
    alert_ids = list(dict.fromkeys(a for a in payload.alert_ids if a))
    owners = patient_data.assigned_patient_ids(uid) if user.get("role") == ROLE_DIETITIAN else [uid]

    updated = _mark_firestore_seen(owners, alert_ids)
    try:
        feed_updated = _mark_feed_seen(uid, alert_ids)
    except Exception as e:  # noqa: BLE001 — feed is best-effort; Firestore is the record
        log.warning("alert_feed_update_failed", error=str(e))
        feed_updated = 0
    return {"success": True, "updated": updated, "feed_updated": feed_updated}


@router.get("/recent", response_model=AlertsResponse)
def recent_alerts(limit: int = Query(20, ge=1, le=100), user: dict = Depends(require_user)) -> AlertsResponse:
    """The caller's own alerts (normalized, newest first) plus the total unseen count.

    Dietitians get the merged feed of their assigned patients' alerts.
    """
    uid = user["uid"]
    if user.get("role") == ROLE_DIETITIAN:
        alerts: list[dict] = []
        unseen = 0
        for pid in patient_data.assigned_patient_ids(uid):
            alerts += patient_data.fetch_recent_alerts(pid, limit=limit)
            unseen += patient_data.count_unseen_alerts(pid)
        alerts.sort(key=lambda a: a.get("timestamp") or "", reverse=True)
        return AlertsResponse(alerts=alerts[:limit], unseen=unseen)
    return AlertsResponse(alerts=patient_data.fetch_recent_alerts(uid, limit=limit),
                          unseen=patient_data.count_unseen_alerts(uid))
