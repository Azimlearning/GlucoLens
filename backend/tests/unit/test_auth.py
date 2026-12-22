"""Access control: patient self, assigned dietitian (via legacy dietitian_id), strangers."""
import pytest
from fastapi import HTTPException

from backend.middleware.auth import assert_can_access_patient


def _user(uid: str, role: str) -> dict:
    return {"uid": uid, "role": role}


def test_patient_can_access_self(demo_db):
    profile = assert_can_access_patient(_user("uid_rahman", "patient"), "uid_rahman")
    assert profile["name"] == "Rahman bin Abdullah"


def test_patient_without_profile_gets_empty_profile(demo_db):
    profile = assert_can_access_patient(_user("uid_stranger", "patient"), "uid_stranger")
    assert profile["uid"] == "uid_stranger" and profile["medications"] == []


def test_assigned_dietitian_via_legacy_dietitian_id(demo_db):
    profile = assert_can_access_patient(_user("uid_aisyah", "dietitian"), "uid_rahman")
    assert profile["dietitian_id"] == "uid_aisyah"


def test_assigned_dietitian_via_users_doc_only(demo_db):
    fs = demo_db.fs
    fs.put("patients/uid_rahman", {"name": "Rahman"})
    fs.put("patients/uid_rahman/profile/main", {"name": "Rahman"})
    assert assert_can_access_patient(_user("uid_aisyah", "dietitian"), "uid_rahman")["name"] == "Rahman"


@pytest.mark.parametrize("user,expected", [
    (_user("uid_stranger", "patient"), 403),
    (_user("uid_meiling", "patient"), 403),
    (_user("uid_other_dietitian", "dietitian"), 403),
])
def test_strangers_are_forbidden(demo_db, user, expected):
    with pytest.raises(HTTPException) as exc:
        assert_can_access_patient(user, "uid_rahman")
    assert exc.value.status_code == expected


def test_dietitian_unknown_patient_is_404(demo_db):
    with pytest.raises(HTTPException) as exc:
        assert_can_access_patient(_user("uid_aisyah", "dietitian"), "uid_nobody")
    assert exc.value.status_code == 404
