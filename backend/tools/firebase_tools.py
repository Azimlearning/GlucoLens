"""
Firebase Admin SDK wrapper.

Initializes once on import. Exposes:
  - firestore_client()  -> firestore.Client
  - rtdb_ref(path)      -> db.Reference
  - storage_bucket()    -> storage.Bucket
  - verify_id_token(t)  -> dict (decoded token)
  - high-level helpers  -> fetch_user / fetch_patient_profile (normalized), writes

Reads of profiles and users are normalized through `profile_tools`; list reads
(meals, glucose, alerts, misinfo, caseload) live in `patient_data`.

All agent and router code should go through this module — never instantiate clients directly.
"""
import copy
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from datetime import timedelta
from typing import Any, Callable, Optional, TypeVar
from uuid import uuid4

import firebase_admin
from firebase_admin import credentials, firestore, db as rtdb_module, storage, auth

from backend.config import settings
from backend.tools.profile_tools import normalize_profile, normalize_user
from backend.utils.cache import firestore_read_cache
from backend.utils.logging import agent_logger

log = agent_logger("firebase")

_app: Optional[firebase_admin.App] = None
_firestore_client: Optional[Any] = None


def _init_app() -> firebase_admin.App:
    global _app
    if _app is not None:
        return _app
    # Newlines in PEM keys can be escaped in .env — undo that.
    private_key = settings.FIREBASE_PRIVATE_KEY.replace("\\n", "\n")
    cred = credentials.Certificate({
        "type": "service_account",
        "project_id": settings.FIREBASE_PROJECT_ID,
        "private_key": private_key,
        "client_email": settings.FIREBASE_CLIENT_EMAIL,
        "token_uri": "https://oauth2.googleapis.com/token",
    })
    app_options: dict = {"databaseURL": settings.FIREBASE_DATABASE_URL}
    if settings.FIREBASE_STORAGE_BUCKET:
        app_options["storageBucket"] = settings.FIREBASE_STORAGE_BUCKET
    _app = firebase_admin.initialize_app(cred, app_options)
    log.info("firebase_initialized", project=settings.FIREBASE_PROJECT_ID)
    return _app


def firestore_client():
    """Return a singleton Firestore client."""
    global _firestore_client
    _init_app()
    if _firestore_client is None:
        _firestore_client = firestore.client()
    return _firestore_client


def rtdb_ref(path: str):
    """Return a Realtime Database Reference at the given path."""
    _init_app()
    return rtdb_module.reference(path)


def storage_bucket():
    """Return the default Storage bucket."""
    _init_app()
    return storage.bucket()


def verify_id_token(token: str) -> dict:
    """Verify a Firebase Auth ID token. Returns the decoded token dict (uid, email, etc.)."""
    _init_app()
    return auth.verify_id_token(token)


def verify_token(token: str) -> Optional[dict]:
    """Like verify_id_token, but returns None on failure instead of raising."""
    try:
        return verify_id_token(token)
    except Exception:  # noqa: BLE001
        return None


# === Read cache ===
#
# Firestore bills per document read and the free plan stops at 50,000 a day, while every page
# needs a patient's whole recent history. Results are kept in memory and reused until that data
# changes. Several API instances can run at once, so "has it changed?" is answered by a version
# stamp in the Realtime Database (not billed per read) that every write replaces.
# Anything that writes patient data outside the helpers below must call `mark_changed`.

T = TypeVar("T")

# What `cached_read` stores per uid. Subcollections use their own name.
KIND_USER = "user"
KIND_PROFILE = "profile"
KIND_ASSIGNED = "assigned"

_VERSION_POOL = ThreadPoolExecutor(max_workers=16, thread_name_prefix="cache-version")


def _version_path(uid: str, kind: str) -> str:
    return f"/cache_version/{uid}/{kind}"


def cached_read(uid: str, kind: str, load: Callable[[], T]) -> T:
    """`load()`, or its previous result if nothing was written to (uid, kind) since."""
    key = f"{uid}/{kind}"
    try:
        # Read the stamp before the data: a write in between then only causes one extra reload.
        version = _VERSION_POOL.submit(lambda: rtdb_ref(_version_path(uid, kind)).get()) \
            .result(timeout=settings.REALTIME_PUSH_WAIT_S)
    except Exception as e:  # noqa: BLE001 - without a stamp the cache can't be trusted
        log.warning("cache_version_unavailable", kind=kind, error_type=type(e).__name__)
        return load()
    hit = firestore_read_cache.get(key)
    if hit is not None and hit[0] == version:
        return copy.deepcopy(hit[1])
    value = load()
    firestore_read_cache.set(key, (version, copy.deepcopy(value)))
    return value


def mark_changed(uid: str, *kinds: str) -> None:
    """Make every API instance reload these kinds of data for `uid`. Call after the write."""
    for kind in kinds:
        firestore_read_cache.delete(f"{uid}/{kind}")
        try:
            rtdb_ref(_version_path(uid, kind)).set(uuid4().hex)
        except Exception as e:  # noqa: BLE001 - the write itself succeeded
            log.warning("cache_version_write_failed", kind=kind, error_type=type(e).__name__)


# === High-level helpers used by agents ===

def _patient_ref(patient_id: str):
    return firestore_client().collection("patients").document(patient_id)


def fetch_user(uid: str) -> Optional[dict]:
    """`users/{uid}` normalized: always has `uid`, `name` (+ `displayName` alias) and `role`."""
    def load() -> Optional[dict]:
        doc = firestore_client().collection("users").document(uid).get()
        return normalize_user(doc.to_dict(), uid) if doc.exists else None

    return cached_read(uid, KIND_USER, load)


def fetch_patient_profile_raw(patient_id: str) -> Optional[dict]:
    """Raw profile: top-level `patients/{uid}` doc overlaid with `patients/{uid}/profile/main`.

    Both docs exist in the demo project (same legacy shape); either may be missing.
    Returns None when neither exists.
    """
    def load() -> Optional[dict]:
        ref = _patient_ref(patient_id)
        top = ref.get()
        main = ref.collection("profile").document("main").get()
        if not top.exists and not main.exists:
            return None
        top_data = (top.to_dict() or {}) if top.exists else {}
        main_data = (main.to_dict() or {}) if main.exists else {}
        return {**top_data, **main_data}

    return cached_read(patient_id, KIND_PROFILE, load)


def fetch_patient_profile(patient_id: str) -> Optional[dict]:
    """Canonical profile (see `profile_tools.normalize_profile`), or None if the patient has none."""
    raw = fetch_patient_profile_raw(patient_id)
    if raw is None:
        return None
    profile = normalize_profile(raw)
    profile["uid"] = profile["uid"] or patient_id
    return profile


def write_glucose_reading(patient_id: str, reading_id: str, payload: dict) -> None:
    _patient_ref(patient_id).collection("glucose").document(reading_id).set(payload)
    mark_changed(patient_id, "glucose")


def fetch_patient_doc(patient_id: str, subcollection: str, doc_id: str) -> Optional[dict]:
    """Read one doc from `patients/{patient_id}/{subcollection}/{doc_id}`."""
    doc = _patient_ref(patient_id).collection(subcollection).document(doc_id).get()
    return doc.to_dict() if doc.exists else None


def delete_patient_doc(patient_id: str, subcollection: str, doc_id: str) -> bool:
    """Delete one patient sub-doc. Returns False if it did not exist."""
    ref = _patient_ref(patient_id).collection(subcollection).document(doc_id)
    if not ref.get().exists:
        return False
    ref.delete()
    mark_changed(patient_id, subcollection)
    return True


def merge_patient_doc(patient_id: str, subcollection: str, doc_id: str, data: dict) -> None:
    """Merge fields into a patient sub-doc (creates it if missing — never raises NotFound)."""
    _patient_ref(patient_id).collection(subcollection).document(doc_id).set(data, merge=True)
    mark_changed(patient_id, subcollection)


def write_patient_meal(patient_id: str, meal_id: str, payload: dict) -> None:
    firestore_client().collection("patients").document(patient_id) \
        .collection("meals").document(meal_id).set(payload)
    mark_changed(patient_id, "meals")


def write_patient_alert(patient_id: str, alert_id: str, payload: dict) -> None:
    firestore_client().collection("patients").document(patient_id) \
        .collection("alerts").document(alert_id).set(payload)
    mark_changed(patient_id, "alerts")


def write_misinfo_log(patient_id: str, query_id: str, payload: dict) -> None:
    firestore_client().collection("patients").document(patient_id) \
        .collection("misinfo_log").document(query_id).set(payload)
    mark_changed(patient_id, "misinfo_log")


def write_audit_log(session_id: str, payload: dict) -> None:
    firestore_client().collection("audit_logs").document(session_id).set(payload)


_PUSH_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="rtdb-push")


def push_realtime(channel: str, payload: dict) -> None:
    """Write to RTDB, waiting at most REALTIME_PUSH_WAIT_S; a slow write finishes in the background.

    The live push is a convenience for open screens (the API response already carries the
    payload), so a slow network must not hold up the agent that triggered it.
    """
    future = _PUSH_POOL.submit(lambda: rtdb_ref(channel).set(payload))
    try:
        future.result(timeout=settings.REALTIME_PUSH_WAIT_S)
    except FutureTimeout:
        log.warning("rtdb_push_slow_continuing_in_background", channel=channel)
        future.add_done_callback(
            lambda f: f.exception() and log.warning("rtdb_push_failed", channel=channel,
                                                    error_type=type(f.exception()).__name__))


def push_realtime_child(channel: str, child_id: str, payload: dict) -> None:
    rtdb_ref(f"{channel}/{child_id}").set(payload)


def firestore_set(collection_path: str, document_id: str, data: dict) -> None:
    """Write data to any Firestore path. collection_path may be nested, e.g. 'patients/uid/meals'.

    Setup scripts only: it does not call `mark_changed`.
    """
    db = firestore_client()
    parts = collection_path.strip("/").split("/")
    ref = db
    for i, part in enumerate(parts):
        if i % 2 == 0:
            ref = ref.collection(part)
        else:
            ref = ref.document(part)
    ref.document(document_id).set(data)


def upload_bytes_to_storage(path: str, data: bytes, content_type: str,
                            signed_url_days: int = 7) -> str:
    bucket = storage_bucket()
    blob = bucket.blob(path)
    blob.upload_from_string(data, content_type=content_type)
    return blob.generate_signed_url(
        expiration=timedelta(days=signed_url_days), method="GET")
