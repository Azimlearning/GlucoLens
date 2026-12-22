"""Report agent: week summary, daily rows, PDF for empty and full weeks, storage fallback."""
from datetime import datetime, timedelta, timezone

import pytest

from backend.agents import report_agent as ra


def _iso(dt):
    return dt.isoformat().replace("+00:00", "Z")


def test_week_summary_empty():
    assert ra.calculate_week_summary([], {}) == {"empty": True, "total_meals": 0}


def test_week_summary_adherence_ignores_missing_nutrients():
    meals = [
        {"risk_score": 80, "nutrition_totals": {"carbs_g": 90, "glycemic_load": 30, "sodium_mg": 700}},
        {"risk_score": 10, "nutrition_totals": {"carbs_g": 30, "glycemic_load": 10, "sodium_mg": 300}},
        {"risk_score": 40, "nutrition_totals": {"carbs_g": 40}},  # legacy: carbs only
    ]
    s = ra.calculate_week_summary(meals, {"carbs_g_per_meal": 45})
    assert s["adherence_carbs_pct"] == 66.7 and s["adherence_gl_pct"] == 50.0
    assert s["avg_risk_score"] == 43.3 and s["worst_meals"][0]["risk_score"] == 80


def test_daily_rows_and_glucose_summary():
    d = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
    meals = [{"timestamp": _iso(d), "risk_score": 50, "nutrition_totals": {"carbs_g": 60}}]
    glucose = [{"timestamp": _iso(d), "value_mmol": 8.0}, {"timestamp": _iso(d + timedelta(days=1)), "value_mmol": 3.5}]
    rows = ra.build_daily_rows(meals, glucose)
    assert [r["meals"] for r in rows] == [1, 0] and rows[0]["avg_carbs"] == 60
    g = ra.summarize_glucose(glucose)
    assert g["hypos"] == 1 and g["time_in_range_pct"] == 50


def test_trend_chart_empty_returns_no_bytes():
    assert ra.generate_trend_chart([], {}) == b""


def test_build_report_pdf_empty_week(demo_db):
    pdf = ra.build_report_pdf("uid_rahman")
    assert pdf.startswith(b"%PDF")


def test_build_report_pdf_full_week(demo_db):
    now = datetime.now(timezone.utc)
    for i in range(5):
        t = now - timedelta(days=i, hours=1)
        demo_db.fs.put(f"patients/uid_rahman/meals/m{i}", {
            "timestamp": _iso(t), "name": f"Meal {i}", "risk_score": 20 * i,
            "traffic_light": {"carbs": "red" if i > 2 else "green"},
            "nutrition_totals": {"carbs_g": 30 + 10 * i, "glycemic_load": 10 + 3 * i, "sodium_mg": 500}})
        demo_db.fs.put(f"patients/uid_rahman/glucose/g{i}", {"timestamp": _iso(t), "value_mmol": 6 + i})
    demo_db.fs.put("patients/uid_rahman/alerts/a1", {"timestamp": _iso(now), "severity": "medium",
                                                     "type": "carbs", "message": "Carbs over target"})
    data = ra.build_report_data("uid_rahman")
    assert data["patient_name"] == "Rahman bin Abdullah" and data["summary"]["total_meals"] == 5
    assert data["chart_png"][:4] == b"\x89PNG" and data["alerts"][0]["severity"] == "moderate"
    assert ra.compile_pdf_report(data).startswith(b"%PDF")


def test_node_storage_failure_returns_empty_url(monkeypatch, demo_db):
    monkeypatch.setattr(ra, "_storage_available", None)

    def no_bucket(*a, **k):
        raise RuntimeError("bucket does not exist")
    monkeypatch.setattr(ra.firebase_tools, "upload_bytes_to_storage", no_bucket)
    out = ra.node({"event_type": "weekly_report", "patient_id": "uid_rahman"})
    assert out == {"pdf_url": ""}
    assert ra._storage_available is False


def test_node_uploads_and_notifies(monkeypatch, demo_db):
    monkeypatch.setattr(ra, "_storage_available", None)
    monkeypatch.setattr(ra.firebase_tools, "upload_bytes_to_storage", lambda *a, **k: "https://signed/url")
    out = ra.node({"event_type": "weekly_report", "patient_id": "uid_rahman"})
    assert out == {"pdf_url": "https://signed/url"}
    notes = demo_db.rtdb.ref("/dashboard/uid_aisyah/notifications").get()
    assert list(notes.values())[0]["patient_id"] == "uid_rahman"
