"""PDF builds valid bytes for empty and full weeks."""
from backend.tools import pdf_tools


def _full_data():
    meals = [{"timestamp": "2026-12-15T12:00:00Z", "name": "Nasi Lemak & <Teh Tarik>", "risk_score": 72,
              "traffic_light": {"carbs": "red", "gl": "red", "sodium": "yellow", "protein": "green"}}]
    chart = pdf_tools.generate_trend_chart_png({
        "days": ["Mon 14", "Tue 15"], "avg_carbs": [60, 40], "avg_gl": [25, 12],
        "target_carbs": 45, "target_gl": 15, "glucose_days": ["Mon", "Tue"], "glucose_avg": [8.1, 7.0],
    })
    return {
        "patient_name": "Rahman bin Abdullah",
        "week_range": "08 Dec – 15 Dec 2026",
        "profile": {"age": 58, "sex": "male", "hba1c": 8.2, "diagnosed": 2018, "bmi": 27.4,
                    "medications": [{"name": "metformin", "dose": ""}, "glipizide"], "allergens": [],
                    "targets": {"carbs_g_per_meal": 45, "glycemic_load_per_meal": 15,
                                "sodium_mg_per_meal": 600, "protein_g_per_meal_min": 15}},
        "summary": {"empty": False, "total_meals": 1, "avg_risk_score": 72, "adherence_carbs_pct": 0,
                    "worst_meals": meals},
        "glucose_summary": {"readings": 2, "avg_mmol": 7.6, "time_in_range_pct": 100},
        "daily_rows": [{"label": "Mon 15 Dec", "meals": 1, "avg_carbs": 60, "avg_gl": 25,
                        "avg_sodium": 700, "avg_risk": 72, "glucose_avg": 8.1}],
        "chart_png": chart,
        "alerts": [{"timestamp": "2026-12-15T12:05:00Z", "severity": "critical", "breach_type": "gl",
                    "message": "GL 25 is over your target of 15"}],
        "misinfo": [{"timestamp": "2026-12-15T13:00:00Z", "claim": "Bitter gourd cures diabetes",
                     "verdict": "harmful_for_you", "discussed": False}],
    }


def test_chart_png_bytes():
    png = pdf_tools.generate_trend_chart_png({"days": ["Mon"], "avg_carbs": [10]})
    assert png[:8] == b"\x89PNG\r\n\x1a\n"


def test_full_week_pdf():
    pdf = pdf_tools.build_weekly_brief_pdf(_full_data())
    assert pdf.startswith(b"%PDF") and len(pdf) > 5000


def test_empty_week_pdf_does_not_crash():
    pdf = pdf_tools.build_weekly_brief_pdf({"patient_name": "Nobody", "profile": {}, "summary": {"empty": True}})
    assert pdf.startswith(b"%PDF")


def test_many_alerts_spill_to_second_page():
    data = _full_data()
    data["alerts"] = data["alerts"] * 12
    data["misinfo"] = data["misinfo"] * 10
    pdf = pdf_tools.build_weekly_brief_pdf(data)
    assert b"Page 2 of" in pdf or pdf.count(b"/Type /Page\n") >= 2 or pdf.count(b"/Type /Page") >= 3


def test_short_date():
    assert pdf_tools.short_date("2026-12-15T12:00:00Z") == "Tue 15 Dec"
    assert pdf_tools.short_date("") == "-"
