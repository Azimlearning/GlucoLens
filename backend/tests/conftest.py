"""
Shared pytest fixtures. The suite runs fully offline:

- `fake_db` replaces Firestore and the Realtime DB with small in-memory fakes that
  support the subset of the Admin SDK API the backend uses.
- `verify_id_token` is patched so a bearer token equal to a uid authenticates as it.
- Audit logging is disabled and all in-process caches are cleared between tests.
"""
from __future__ import annotations

import copy
from typing import Any, Iterator, Optional

import pytest

from backend.agents import orchestrator
from backend.middleware import auth
from backend.tools import firebase_tools
from backend.utils import cache

# ---------------------------------------------------------------------------
# In-memory Firestore
# ---------------------------------------------------------------------------


def _ts_key(value: Any) -> tuple:
    """Firestore-like ordering: None < numbers < strings."""
    if value is None:
        return (0, "")
    if isinstance(value, (int, float)):
        return (1, value)
    return (2, str(value))


class FakeSnapshot:
    def __init__(self, ref: "FakeDocRef", data: Optional[dict]):
        self.reference = ref
        self.id = ref.id
        self._data = data

    @property
    def exists(self) -> bool:
        return self._data is not None

    def to_dict(self) -> Optional[dict]:
        return copy.deepcopy(self._data) if self._data is not None else None


class FakeDocRef:
    def __init__(self, db: "FakeFirestore", path: tuple[str, ...]):
        self._db = db
        self.path = path
        self.id = path[-1]

    def collection(self, name: str) -> "FakeQuery":
        return FakeQuery(self._db, self.path + (name,))

    def get(self) -> FakeSnapshot:
        return FakeSnapshot(self, self._db.docs.get(self.path))

    def set(self, data: dict, merge: bool = False) -> None:
        current = self._db.docs.get(self.path) if merge else None
        self._db.docs[self.path] = {**(current or {}), **copy.deepcopy(data)}

    def update(self, data: dict) -> None:
        if self.path not in self._db.docs:
            raise KeyError(f"No document to update: {'/'.join(self.path)}")
        self._db.docs[self.path].update(copy.deepcopy(data))

    def delete(self) -> None:
        self._db.docs.pop(self.path, None)


class FakeQuery:
    """Collection reference and query in one (filters/order/limit are immutable chains)."""

    def __init__(self, db: "FakeFirestore", path: tuple[str, ...], filters=(), order=None, limit_n=None):
        self._db = db
        self.path = path
        self._filters = filters
        self._order = order
        self._limit = limit_n

    def document(self, doc_id: str) -> FakeDocRef:
        return FakeDocRef(self._db, self.path + (doc_id,))

    def where(self, field: Optional[str] = None, op: Optional[str] = None, value: Any = None,
              *, filter: Any = None) -> "FakeQuery":
        if filter is not None:  # google.cloud.firestore FieldFilter
            field, op, value = filter.field_path, filter.op_string, filter.value
        assert op == "==", "fake only supports equality filters"
        return FakeQuery(self._db, self.path, self._filters + ((field, value),), self._order, self._limit)

    def order_by(self, field: str, direction: str = "ASCENDING") -> "FakeQuery":
        return FakeQuery(self._db, self.path, self._filters, (field, direction), self._limit)

    def limit(self, n: int) -> "FakeQuery":
        return FakeQuery(self._db, self.path, self._filters, self._order, n)

    def _children(self) -> list[tuple[tuple[str, ...], dict]]:
        depth = len(self.path) + 1
        return [(p, d) for p, d in self._db.docs.items() if len(p) == depth and p[:-1] == self.path]

    def stream(self) -> Iterator[FakeSnapshot]:
        rows = [(p, d) for p, d in self._children()
                if all(d.get(f) == v for f, v in self._filters)]
        if self._order:
            field, direction = self._order
            rows = [r for r in rows if field in r[1]]  # Firestore drops docs missing the field
            rows.sort(key=lambda r: _ts_key(r[1].get(field)), reverse=direction == "DESCENDING")
        if self._limit is not None:
            rows = rows[: self._limit]
        for p, d in rows:
            yield FakeSnapshot(FakeDocRef(self._db, p), d)

    def count(self, alias: Optional[str] = None) -> "FakeAggregation":
        return FakeAggregation(sum(1 for _ in self.stream()), alias)

    def list_documents(self) -> list[FakeDocRef]:
        depth = len(self.path) + 1
        ids = {p[depth - 1] for p in self._db.docs if len(p) >= depth and p[: depth - 1] == self.path}
        return [FakeDocRef(self._db, self.path + (i,)) for i in sorted(ids)]


class _AggregationResult:
    def __init__(self, value: int, alias: Optional[str]):
        self.value = value
        self.alias = alias


class FakeAggregation:
    """`query.count().get()` → [[AggregationResult]] like the real client."""

    def __init__(self, value: int, alias: Optional[str]):
        self._result = _AggregationResult(value, alias)

    def get(self) -> list[list[_AggregationResult]]:
        return [[self._result]]


class FakeBatch:
    def __init__(self):
        self._ops: list = []

    def update(self, ref: FakeDocRef, data: dict) -> None:
        self._ops.append(lambda: ref.update(data))

    def set(self, ref: FakeDocRef, data: dict, merge: bool = False) -> None:
        self._ops.append(lambda: ref.set(data, merge=merge))

    def commit(self) -> None:
        for op in self._ops:
            op()


class FakeFirestore:
    def __init__(self):
        self.docs: dict[tuple[str, ...], dict] = {}

    def collection(self, name: str) -> FakeQuery:
        return FakeQuery(self, (name,))

    def batch(self) -> FakeBatch:
        return FakeBatch()

    def get_all(self, refs: list[FakeDocRef]) -> Iterator[FakeSnapshot]:
        for ref in refs:
            yield ref.get()

    # --- test helpers ---
    def put(self, path: str, data: dict) -> None:
        self.docs[tuple(path.strip("/").split("/"))] = copy.deepcopy(data)

    def get(self, path: str) -> Optional[dict]:
        return self.docs.get(tuple(path.strip("/").split("/")))

    def children(self, path: str) -> dict[str, dict]:
        return {s.id: s.to_dict() for s in FakeQuery(self, tuple(path.strip("/").split("/"))).stream()}


# ---------------------------------------------------------------------------
# In-memory Realtime Database
# ---------------------------------------------------------------------------


class FakeRtdbRef:
    def __init__(self, rtdb: "FakeRtdb", path: str):
        self._rtdb = rtdb
        self._parts = [p for p in path.strip("/").split("/") if p]

    def _parent(self, create: bool) -> Optional[dict]:
        node = self._rtdb.root
        for part in self._parts[:-1]:
            if part not in node:
                if not create:
                    return None
                node[part] = {}
            node = node[part]
        return node

    def get(self) -> Any:
        node: Any = self._rtdb.root
        for part in self._parts:
            if not isinstance(node, dict) or part not in node:
                return None
            node = node[part]
        return copy.deepcopy(node)

    def set(self, value: Any) -> None:
        self._parent(create=True)[self._parts[-1]] = copy.deepcopy(value)

    def update(self, values: dict) -> None:
        for key, value in values.items():
            FakeRtdbRef(self._rtdb, "/".join(self._parts + [key])).set(value)


class FakeRtdb:
    def __init__(self):
        self.root: dict = {}

    def ref(self, path: str) -> FakeRtdbRef:
        return FakeRtdbRef(self, path)


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def _isolate(monkeypatch):
    """No audit writes, no stale caches, no real token verification."""
    monkeypatch.setattr(orchestrator, "audit_log_async", lambda *_a, **_k: None)
    monkeypatch.setattr(firebase_tools, "verify_id_token", lambda token: {"uid": token})
    for c in (cache.view_state_cache, cache.patient_profile_cache, cache.firestore_read_cache,
              auth._role_cache):
        c.clear()
    yield


class FakeDb:
    def __init__(self):
        self.fs = FakeFirestore()
        self.rtdb = FakeRtdb()


@pytest.fixture
def fake_db(monkeypatch) -> FakeDb:
    db = FakeDb()
    monkeypatch.setattr(firebase_tools, "firestore_client", lambda: db.fs)
    monkeypatch.setattr(firebase_tools, "rtdb_ref", db.rtdb.ref)
    return db


# Real legacy shapes, as found in the demo Firestore project.
LEGACY_RAHMAN_PROFILE = {
    "uid": "uid_rahman", "name": "Rahman bin Abdullah", "age": 58, "gender": "male",
    "hba1c_percent": 8.2, "diagnosis_year": 2018, "bmi": 27.4, "weight_kg": 78, "height_cm": 169,
    "medications": ["metformin", "glipizide"], "allergies": [],
    "daily_calorie_target": 1800, "daily_carb_target_g": 180, "dietitian_id": "uid_aisyah",
    "updated_at": "2026-05-01T00:00:00+00:00",
}
LEGACY_MEILING_PROFILE = {
    "uid": "uid_meiling", "name": "Mei Ling Tan", "age": 49, "gender": "female",
    "hba1c_percent": 7.4, "diagnosis_year": 2020, "medications": ["metformin"],
    "allergens": ["shellfish"], "daily_calorie_target": 1600, "daily_carb_target_g": 160,
    "dietitian_id": "uid_aisyah",
}


@pytest.fixture
def demo_db(fake_db) -> FakeDb:
    """Fake project populated with the demo users in their real (legacy) shapes."""
    fs = fake_db.fs
    fs.put("users/uid_rahman", {"uid": "uid_rahman", "name": "Rahman bin Abdullah",
                                "role": "patient", "dietitian_id": "uid_aisyah"})
    fs.put("users/uid_meiling", {"uid": "uid_meiling", "name": "Mei Ling Tan",
                                 "role": "patient", "dietitian_id": "uid_aisyah"})
    fs.put("users/uid_aisyah", {"uid": "uid_aisyah", "name": "Dr. Aisyah Mohd Noor", "role": "dietitian"})
    fs.put("users/uid_other_dietitian", {"uid": "uid_other_dietitian", "name": "Dr. Other", "role": "dietitian"})
    fs.put("users/uid_stranger", {"uid": "uid_stranger", "name": "Stranger", "role": "patient"})
    for uid, profile in (("uid_rahman", LEGACY_RAHMAN_PROFILE), ("uid_meiling", LEGACY_MEILING_PROFILE)):
        fs.put(f"patients/{uid}", profile)
        fs.put(f"patients/{uid}/profile/main", profile)
    return fake_db


def bearer(uid: str) -> dict:
    """Authorization header for a uid (the fake verifier treats the token as the uid)."""
    return {"Authorization": f"Bearer {uid}"}
