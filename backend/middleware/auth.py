"""
Authentication and authorization dependencies.

Usage in routers:
    from fastapi import Depends
    from backend.middleware.auth import require_user, require_patient

    @router.post("/meals/upload")
    async def upload(body: ..., user: dict = Depends(require_patient)):
        uid = user["uid"]

Security rule: the JWT UID ALWAYS overrides any client-supplied patient_id /
user_id. Routers pass user["uid"] into state, never trust the request body.

All dependencies here are plain `def`, so FastAPI runs their blocking Firebase calls
in its threadpool instead of on the event loop.
"""
from typing import Optional

from fastapi import Depends, HTTPException, Request, status

from backend.tools import firebase_tools
from backend.tools.profile_tools import normalize_profile
from backend.utils.cache import TTLCache
from backend.utils.logging import agent_logger

log = agent_logger("auth")

ROLE_PATIENT = "patient"
ROLE_DIETITIAN = "dietitian"

# Roles change rarely; caching avoids one Firestore read per request.
_role_cache = TTLCache(max_size=256, default_ttl_s=300)


def _bearer_token(request: Request) -> str:
    header = request.headers.get("Authorization") or ""
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or malformed Authorization header (expected 'Bearer <token>').",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return token.strip()


def get_role(uid: str) -> str:
    """Role from `users/{uid}` (default "patient"), cached for a few minutes."""
    cached = _role_cache.get(uid)
    if cached:
        return cached
    user_doc = firebase_tools.fetch_user(uid) or {}
    role = user_doc.get("role") or ROLE_PATIENT
    _role_cache.set(uid, role)
    return role


def require_user(request: Request) -> dict:
    """Verify the Firebase ID token. Returns the decoded token plus `role`."""
    token = _bearer_token(request)
    try:
        decoded = firebase_tools.verify_id_token(token)
    except Exception as e:  # noqa: BLE001
        log.warning("token_verification_failed", error_type=type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired ID token. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from e

    uid = decoded.get("uid")
    if not uid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token missing uid claim.")
    try:
        role = get_role(uid)
    except Exception as e:  # noqa: BLE001
        log.warning("role_lookup_failed", error=str(e))
        role = ROLE_PATIENT
    return {**decoded, "uid": uid, "role": role}


def require_patient(user: dict = Depends(require_user)) -> dict:
    """Only patients (their own data)."""
    if user.get("role") != ROLE_PATIENT:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="This action is only available to patients.")
    return user


def require_dietitian(user: dict = Depends(require_user)) -> dict:
    """Only dietitians."""
    if user.get("role") != ROLE_DIETITIAN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="This action is only available to dietitians.")
    return user


def _is_assigned(user_uid: str, patient_id: str, profile: dict) -> bool:
    """True if the dietitian is assigned via the profile or the patient's `users` doc."""
    if profile.get("dietitian_id") == user_uid:
        return True
    user_doc = firebase_tools.fetch_user(patient_id) or {}
    return user_uid in (user_doc.get("dietitian_id"), user_doc.get("assignedDietitian"))


def assert_can_access_patient(user: dict, patient_id: str) -> dict:
    """Allow the patient themself or their assigned dietitian. Returns the normalized profile.

    Raises 403 for anyone else, 404 if a dietitian asks for a patient that doesn't exist.
    """
    uid = user["uid"]
    profile: Optional[dict] = firebase_tools.fetch_patient_profile(patient_id)
    if uid == patient_id:
        return profile or {**normalize_profile(None), "uid": patient_id}

    if user.get("role") != ROLE_DIETITIAN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="You are not authorised to access this patient.")
    if profile is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found.")
    if not _is_assigned(uid, patient_id, profile):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="This patient is not assigned to you.")
    return profile


def require_patient_access(patient_id: str, user: dict = Depends(require_user)) -> dict:
    """Dependency for routes with a `patient_id` path param: {"user", "profile"}."""
    return {"user": user, "profile": assert_can_access_patient(user, patient_id)}
