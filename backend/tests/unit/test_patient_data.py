"""Read helpers: windows, ordering across mixed timestamp formats, caseload and overview."""
from datetime import datetime, timedelta, timezone

from backend.tools import patient_data


def _iso(dt: datetime, z: bool = True) -> str:
    s = dt.astimezone(timezone.utc).isoformat()
    return s.replace("+00:00", "Z") if z else s


NOW = datetime.now(timezone.utc)


def _seed_meals(fs, uid="uid_rahman"):
    fs.put(f"patients/{uid}/meals/new", {"name": "Nasi lemak", "risk_score": 70,
                                         "timestamp": _iso(NOW - timedelta(hours=2))})
    fs.put(f"patients/{uid}/meals/mid", {"name": "Roti canai", "meal_risk_score": 30, "traffic_light": "red",
                                         "timestamp": _iso(NOW - timedelta(days=3), z=False)})
    fs.put(f"patients/{uid}/meals/old", {"name": "Mee goreng", "risk_score": 90,
                                         "timestamp": _iso(NOW - timedelta(days=20))})


def test_fetch_recent_meals_filters_window_and_sorts_newest_first(demo_db):
    _seed_meals(demo_db.fs)
    meals = patient_data.fetch_recent_meals("uid_rahman", days=14)
    assert [m["meal_id"] for m in meals] == ["new", "mid"]
    assert meals[1]["traffic_light"] == {"overall": "red"} and meals[1]["risk_score"] == 30.0
    assert len(patient_data.fetch_recent_meals("uid_rahman", days=None)) == 3
    assert len(patient_data.fetch_recent_meals("uid_rahman", days=None, limit=1)) == 1


def test_fetch_recent_glucose_drops_valueless_rows(demo_db):
    fs = demo_db.fs
    fs.put("patients/uid_rahman/glucose/g1", {"value_mmol": 6.1, "timestamp": _iso(NOW - timedelta(hours=1))})
    fs.put("patients/uid_rahman/glucose/g2", {"timestamp": _iso(NOW - timedelta(hours=2))})
    readings = patient_data.fetch_recent_glucose("uid_rahman")
    assert [r["reading_id"] for r in readings] == ["g1"]
    assert readings[0]["context"] == "random"


def test_read_helpers_never_raise(monkeypatch):
    def boom():
        raise RuntimeError("firestore down")
    monkeypatch.setattr(patient_data.firebase_tools, "firestore_client", boom)
    assert patient_data.fetch_recent_meals("x") == []
    assert patient_data.fetch_recent_alerts("x") == []
    assert patient_data.fetch_caseload("x") == []
    assert patient_data.build_overview("x") == {}


def test_caseload_uses_dietitian_id_and_sorts_by_risk(demo_db):
    fs = demo_db.fs
    _seed_meals(fs, "uid_rahman")
    fs.put("patients/uid_meiling/meals/m1", {"risk_score": 10, "timestamp": _iso(NOW - timedelta(days=1))})
    fs.put("patients/uid_rahman/alerts/a1", {"severity": "medium", "read": False, "timestamp": _iso(NOW)})
    fs.put("patients/uid_rahman/alerts/a2", {"severity": "critical", "seen": True, "timestamp": _iso(NOW)})

    caseload = patient_data.fetch_caseload("uid_aisyah")
    assert [c["patient_id"] for c in caseload] == ["uid_rahman", "uid_meiling"]
    rahman = caseload[0]
    assert rahman["name"] == "Rahman bin Abdullah"
    assert rahman["sex"] == "male" and rahman["hba1c"] == 8.2 and rahman["diagnosed"] == 2018
    assert rahman["weekly_risk_score"] == 50.0          # (70 + 30) / 2 — the 20-day-old meal is excluded
    assert rahman["meals_logged_recent"] == 2
    assert rahman["unseen_alerts"] == 1
    assert rahman["risk_band"] == "moderate"
    assert rahman["last_meal_at"].endswith("Z")
    assert patient_data.fetch_caseload("uid_other_dietitian") == []


def test_caseload_falls_back_to_profile_scan(fake_db):
    fs = fake_db.fs
    fs.put("patients/uid_p/profile/main", {"name": "P", "assigned_dietitian": "uid_d"})
    caseload = patient_data.fetch_caseload("uid_d")
    assert [c["patient_id"] for c in caseload] == ["uid_p"]
    assert caseload[0]["risk_band"] == "low"


def test_overview_stats(demo_db):
    fs = demo_db.fs
    _seed_meals(fs)
    for i, v in enumerate([3.5, 6.0, 9.0, 12.0]):
        fs.put(f"patients/uid_rahman/glucose/g{i}", {"value_mmol": v, "timestamp": _iso(NOW - timedelta(hours=i + 1))})
    fs.put("patients/uid_rahman/alerts/a1", {"severity": "minor", "seen": False, "timestamp": _iso(NOW)})
    fs.put("patients/uid_rahman/misinfo_log/q1", {"claim": "x", "verdict": "false", "timestamp": _iso(NOW)})

    ov = patient_data.build_overview("uid_rahman")
    assert set(ov) == {"user", "profile", "dietitian", "meals", "glucose", "alerts", "misinfo", "stats"}
    assert ov["dietitian"]["uid"] == ov["profile"]["dietitian_id"]
    assert ov["user"]["name"] == "Rahman bin Abdullah"
    assert ov["profile"]["dietitian_id"] == "uid_aisyah"
    assert ov["stats"] == {
        "avg_risk": 50.0, "meals_count": 2, "avg_glucose": 7.6,
        "time_in_range_pct": 50.0, "alerts_unseen": 1,
    }
    assert ov["misinfo"][0]["query_id"] == "q1"


def test_risk_band_thresholds():
    assert [patient_data.risk_band(s) for s in (0, 34.9, 35, 64.9, 65, 100)] == \
        ["low", "low", "moderate", "moderate", "high", "high"]


def test_count_unseen_alerts_handles_current_and_legacy_fields(demo_db):
    fs = demo_db.fs
    base = "patients/uid_rahman/alerts"
    fs.put(f"{base}/new_unseen", {"seen": False, "timestamp": _iso(NOW)})
    fs.put(f"{base}/new_seen", {"seen": True, "timestamp": _iso(NOW)})
    fs.put(f"{base}/legacy_unread", {"read": False, "timestamp": _iso(NOW)})
    fs.put(f"{base}/legacy_read", {"read": True, "timestamp": _iso(NOW)})
    fs.put(f"{base}/legacy_marked", {"read": False, "seen": True, "timestamp": _iso(NOW)})
    assert patient_data.count_unseen_alerts("uid_rahman") == 2


def test_count_unseen_alerts_falls_back_when_aggregation_fails(demo_db, monkeypatch):
    demo_db.fs.put("patients/uid_rahman/alerts/a1", {"seen": False, "timestamp": _iso(NOW)})

    def no_count(_query):
        raise RuntimeError("aggregation not supported")
    monkeypatch.setattr(patient_data, "_count", no_count)
    assert patient_data.count_unseen_alerts("uid_rahman") == 1


def test_quota_errors_propagate_instead_of_returning_empty(monkeypatch):
    from google.api_core.exceptions import ResourceExhausted

    def quota():
        raise ResourceExhausted("Quota exceeded.")
    monkeypatch.setattr(patient_data.firebase_tools, "firestore_client", quota)
    for call in (lambda: patient_data.fetch_recent_meals("x"),
                 lambda: patient_data.count_unseen_alerts("x"),
                 lambda: patient_data.build_overview("x")):
        try:
            call()
        except ResourceExhausted:
            continue
        raise AssertionError("quota error was swallowed")
