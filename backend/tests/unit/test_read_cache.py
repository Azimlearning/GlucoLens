"""firebase_tools.cached_read: unchanged data costs no Firestore reads, changed data is never served stale."""
import pytest
from google.api_core.exceptions import ResourceExhausted

from backend.tools import firebase_tools, patient_data
from backend.tools.normalize import now_iso
from backend.utils.cache import firestore_read_cache

UID = "uid_rahman"


@pytest.fixture
def opened(demo_db, monkeypatch) -> list:
    """Every time the code reaches for Firestore, one entry is added."""
    calls: list = []

    def client():
        calls.append(1)
        return demo_db.fs
    monkeypatch.setattr(firebase_tools, "firestore_client", client)
    return calls


def _meal(meal_id: str) -> dict:
    return {"meal_id": meal_id, "name": "Satay", "risk_score": 10, "timestamp": now_iso()}


def _ids() -> set[str]:
    return {m["meal_id"] for m in patient_data.fetch_recent_meals(UID)}


def test_unchanged_data_is_read_once(demo_db, opened):
    demo_db.fs.put(f"patients/{UID}/meals/m1", _meal("m1"))
    first = patient_data.build_overview(UID)
    opened.clear()
    assert patient_data.build_overview(UID) == first
    assert patient_data.fetch_recent_meals(UID, days=None, limit=1)
    assert opened == []


def test_own_write_and_delete_show_at_once(demo_db):
    assert _ids() == set()
    firebase_tools.write_patient_meal(UID, "m1", _meal("m1"))
    assert _ids() == {"m1"}
    firebase_tools.delete_patient_doc(UID, "meals", "m1")
    assert _ids() == set()


def test_write_by_another_instance_shows_at_once(demo_db):
    assert _ids() == set()
    mine = dict(firestore_read_cache._store)
    firebase_tools.write_patient_meal(UID, "m1", _meal("m1"))
    firestore_read_cache._store.update(mine)  # as if the write had happened in another process
    assert _ids() == {"m1"}


def test_one_kind_changing_keeps_the_rest(demo_db, opened):
    patient_data.build_overview(UID)
    firebase_tools.write_glucose_reading(UID, "g1", {"value_mmol": 6.0, "timestamp": now_iso()})
    opened.clear()
    patient_data.fetch_recent_meals(UID)
    assert opened == []
    assert len(patient_data.fetch_recent_glucose(UID)) == 1


def test_without_a_version_stamp_firestore_is_read_directly(demo_db, monkeypatch):
    def down(_path):
        raise RuntimeError("rtdb down")
    monkeypatch.setattr(firebase_tools, "rtdb_ref", down)
    assert _ids() == set()
    firebase_tools.write_patient_meal(UID, "m1", _meal("m1"))
    demo_db.fs.put(f"patients/{UID}/meals/m2", _meal("m2"))
    assert _ids() == {"m1", "m2"}


def test_callers_cannot_change_the_cached_copy(demo_db):
    demo_db.fs.put(f"patients/{UID}/meals/m1", _meal("m1"))
    patient_data.fetch_recent_meals(UID)[0]["name"] = "changed"
    assert patient_data.fetch_recent_meals(UID)[0]["name"] == "Satay"


def _new_instance() -> None:
    """Forget everything held in memory, as a freshly started API instance would."""
    firestore_read_cache.clear()


def _over_quota():
    raise ResourceExhausted("Quota exceeded.")


def test_a_new_instance_starts_from_the_shared_snapshot(demo_db, opened):
    demo_db.fs.put(f"patients/{UID}/meals/m1", _meal("m1"))
    first = patient_data.build_overview(UID)
    _new_instance()
    opened.clear()
    assert patient_data.build_overview(UID) == first
    assert opened == []


def test_a_snapshot_older_than_the_last_write_is_not_used(demo_db):
    assert _ids() == set()
    firebase_tools.write_patient_meal(UID, "m1", _meal("m1"))
    _new_instance()
    assert _ids() == {"m1"}


def test_an_expired_snapshot_is_reloaded(demo_db, monkeypatch):
    assert _ids() == set()
    demo_db.fs.put(f"patients/{UID}/meals/m1", _meal("m1"))  # edited outside the API: no new stamp
    _new_instance()
    assert _ids() == set()
    monkeypatch.setattr(firebase_tools, "SNAPSHOT_MAX_AGE_S", 0)
    _new_instance()
    assert _ids() == {"m1"}


def test_over_quota_serves_the_last_snapshot(demo_db, monkeypatch):
    firebase_tools.write_patient_meal(UID, "m1", _meal("m1"))
    assert _ids() == {"m1"}
    firebase_tools.mark_changed(UID, "meals")
    _new_instance()
    monkeypatch.setattr(firebase_tools, "firestore_client", _over_quota)
    assert _ids() == {"m1"}


def test_over_quota_without_a_snapshot_is_still_an_error(demo_db, monkeypatch):
    monkeypatch.setattr(firebase_tools, "firestore_client", _over_quota)
    with pytest.raises(ResourceExhausted):
        patient_data.fetch_recent_meals(UID)
