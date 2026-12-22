"""
ReportLab PDF helpers for Agent 6 (Dietitian Report).

The weekly clinical brief layout lives here so the agent stays focused on data.

Public API:
  generate_trend_chart_png(daily) -> bytes
  build_weekly_brief_pdf(data)    -> bytes

Layout: brand header band · patient block · KPI tiles · day-by-day summary table ·
trend chart · highest-risk meals · alerts · misinformation queries · clinician notes ·
footer on every page (generation time + "Page X of Y"). Every section degrades to a
friendly "no data" line, so an empty week still renders a valid document.
"""
from __future__ import annotations

import io
from datetime import datetime, timezone
from typing import Any, Optional
from xml.sax.saxutils import escape

import matplotlib
matplotlib.use("Agg")  # Headless backend — required on servers
import matplotlib.pyplot as plt  # noqa: E402

from reportlab.lib import colors  # noqa: E402
from reportlab.lib.enums import TA_CENTER  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet  # noqa: E402
from reportlab.lib.units import cm  # noqa: E402
from reportlab.pdfgen import canvas as rl_canvas  # noqa: E402
from reportlab.platypus import (  # noqa: E402
    Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

# === Palette ===

BRAND = colors.HexColor("#0f766e")       # teal-700
BRAND_LIGHT = colors.HexColor("#ccfbf1")  # teal-100
INK = colors.HexColor("#0f172a")
MUTED = colors.HexColor("#64748b")
RULE = colors.HexColor("#e2e8f0")
ZEBRA = colors.HexColor("#f8fafc")
SEVERITY_COLORS = {
    "critical": colors.HexColor("#dc2626"), "moderate": colors.HexColor("#d97706"),
    "minor": colors.HexColor("#64748b"),
}
VERDICT_COLORS = {
    "harmful_for_you": colors.HexColor("#dc2626"), "contradicted": colors.HexColor("#ea580c"),
    "mixed": colors.HexColor("#d97706"), "supported": colors.HexColor("#059669"),
}
BAND_COLORS = {"red": "#dc2626", "yellow": "#d97706", "green": "#059669"}

PAGE_W, PAGE_H = A4
MARGIN = 1.8 * cm
CONTENT_W = PAGE_W - 2 * MARGIN
HEADER_H = 2.2 * cm

# === Styles ===

_styles = getSampleStyleSheet()
_STYLE_DEFS = {
    "ClinicalH1": dict(parent="Heading1", fontName="Helvetica-Bold", fontSize=18,
                       textColor=INK, spaceAfter=4, leading=22),
    "ClinicalH2": dict(parent="Heading2", fontName="Helvetica-Bold", fontSize=12.5,
                       textColor=BRAND, spaceBefore=12, spaceAfter=6, leading=15),
    "ClinicalBody": dict(parent="BodyText", fontName="Helvetica", fontSize=9.5, leading=13,
                         textColor=INK),
    "ClinicalCell": dict(parent="BodyText", fontName="Helvetica", fontSize=8.5, leading=11,
                         textColor=INK),
    "ClinicalCellBold": dict(parent="BodyText", fontName="Helvetica-Bold", fontSize=8.5,
                             leading=11, textColor=INK),
    "ClinicalSmall": dict(parent="BodyText", fontName="Helvetica", fontSize=8, leading=10.5,
                          textColor=MUTED),
    "ClinicalEmpty": dict(parent="BodyText", fontName="Helvetica-Oblique", fontSize=9,
                          leading=12, textColor=MUTED),
    "KpiValue": dict(parent="BodyText", fontName="Helvetica-Bold", fontSize=16, leading=19,
                     textColor=INK, alignment=TA_CENTER),
    "KpiLabel": dict(parent="BodyText", fontName="Helvetica", fontSize=7.5, leading=9.5,
                     textColor=MUTED, alignment=TA_CENTER),
}
for _name, _d in _STYLE_DEFS.items():
    if _name not in _styles:
        _parent = _styles[_d.pop("parent")]
        _styles.add(ParagraphStyle(name=_name, parent=_parent, **_d))


def _p(text: Any, style: str = "ClinicalCell") -> Paragraph:
    """Paragraph with user/LLM text safely XML-escaped."""
    return Paragraph(escape(str(text if text is not None else "-")), _styles[style])


def _fmt(value: Any, suffix: str = "", digits: int = 1, dash: str = "-") -> str:
    if value is None or value == "":
        return dash
    if isinstance(value, (int, float)):
        txt = f"{value:.{digits}f}".rstrip("0").rstrip(".") if digits else f"{round(value)}"
        return f"{txt}{suffix}"
    return f"{value}{suffix}"


# === Chart generation ===

def generate_trend_chart_png(daily: dict[str, Any]) -> bytes:
    """Render the weekly trend chart and return PNG bytes.

    `daily` keys (all lists aligned with `days`; only `days` + `avg_carbs` are required):
      days, avg_carbs, avg_gl, avg_sodium, target_carbs, target_gl,
      glucose_days, glucose_avg (optional second panel), glucose_target_high
    """
    days = list(daily.get("days") or [])
    carbs = list(daily.get("avg_carbs") or [0] * len(days))
    gl = list(daily.get("avg_gl") or [0] * len(days))
    has_glucose = bool(daily.get("glucose_days")) and bool(daily.get("glucose_avg"))

    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 8})
    if has_glucose:
        fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(8.0, 2.8), dpi=150,
                                       gridspec_kw={"width_ratios": [3, 2]})
    else:
        fig, ax1 = plt.subplots(figsize=(8.0, 2.8), dpi=150)
        ax2 = None

    x = list(range(len(days)))
    width = 0.38
    ax1.bar([i - width / 2 for i in x], carbs, width, color="#0f766e", label="Carbs (g / meal)")
    ax1.bar([i + width / 2 for i in x], gl, width, color="#f59e0b", label="Glycaemic load / meal")
    if daily.get("target_carbs"):
        ax1.axhline(daily["target_carbs"], color="#0f766e", linestyle="--", linewidth=1, alpha=0.6)
    if daily.get("target_gl"):
        ax1.axhline(daily["target_gl"], color="#f59e0b", linestyle="--", linewidth=1, alpha=0.7)
    ax1.set_xticks(x)
    ax1.set_xticklabels(days)
    ax1.set_title("Average per meal (dashed = target)", fontsize=9, loc="left")
    ax1.spines[["top", "right"]].set_visible(False)
    ax1.grid(axis="y", alpha=0.2)
    ax1.legend(loc="upper left", fontsize=7, frameon=False)

    if ax2 is not None:
        g_days, g_avg = daily["glucose_days"], daily["glucose_avg"]
        ax2.plot(range(len(g_days)), g_avg, marker="o", color="#2563eb", linewidth=1.8)
        ax2.axhspan(3.9, daily.get("glucose_target_high", 10.0), color="#10b981", alpha=0.08)
        ax2.set_xticks(range(len(g_days)))
        ax2.set_xticklabels(g_days)
        ax2.set_title("Daily mean glucose (mmol/L, band = range)", fontsize=9, loc="left")
        ax2.spines[["top", "right"]].set_visible(False)
        ax2.grid(axis="y", alpha=0.2)

    buf = io.BytesIO()
    fig.tight_layout()
    fig.savefig(buf, format="png", dpi=150, bbox_inches="tight")
    plt.close(fig)
    return buf.getvalue()


# === Page decorations ===

class _NumberedCanvas(rl_canvas.Canvas):
    """Canvas that knows the total page count, for 'Page X of Y' footers."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        self._generated = kwargs.pop("generated_label", "")
        super().__init__(*args, **kwargs)
        self._saved: list[dict] = []

    def showPage(self) -> None:  # noqa: N802 (ReportLab API)
        self._saved.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total = len(self._saved)
        for state in self._saved:
            self.__dict__.update(state)
            self._draw_footer(total)
            super().showPage()
        super().save()

    def _draw_footer(self, total: int) -> None:
        self.saveState()
        self.setStrokeColor(RULE)
        self.setLineWidth(0.5)
        self.line(MARGIN, 1.4 * cm, PAGE_W - MARGIN, 1.4 * cm)
        self.setFont("Helvetica", 7.5)
        self.setFillColor(MUTED)
        self.drawString(MARGIN, 1.0 * cm,
                        f"GlucoLens · Clinical decision support · Generated {self._generated}")
        self.drawRightString(PAGE_W - MARGIN, 1.0 * cm, f"Page {self._pageNumber} of {total}")
        self.restoreState()


def _draw_header(c: rl_canvas.Canvas, doc: SimpleDocTemplate, title: str, subtitle: str) -> None:
    c.saveState()
    c.setFillColor(BRAND)
    c.rect(0, PAGE_H - HEADER_H, PAGE_W, HEADER_H, stroke=0, fill=1)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 15)
    c.drawString(MARGIN, PAGE_H - 1.15 * cm, "GlucoLens")
    c.setFont("Helvetica", 9)
    c.drawString(MARGIN, PAGE_H - 1.65 * cm, title)
    c.drawRightString(PAGE_W - MARGIN, PAGE_H - 1.15 * cm, subtitle)
    c.restoreState()


# === Document assembly ===

def build_weekly_brief_pdf(data: dict[str, Any]) -> bytes:
    """Build the weekly clinical brief PDF. Returns raw PDF bytes.

    Expected `data` keys (all optional except patient_name):
      patient_name, week_range, profile, summary, daily_rows, alerts, misinfo, chart_png,
      glucose_summary, generated_at
    """
    patient_name = str(data.get("patient_name") or "Patient")
    week_range = str(data.get("week_range") or "")
    generated = data.get("generated_at") or datetime.now(timezone.utc).strftime("%d %b %Y, %H:%M UTC")

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4,
        leftMargin=MARGIN, rightMargin=MARGIN,
        topMargin=HEADER_H + 0.8 * cm, bottomMargin=2.0 * cm,
        title=f"GlucoLens Weekly Brief - {patient_name}",
        author="GlucoLens",
        subject="Weekly clinical nutrition brief",
    )

    story: list = []
    story.append(Paragraph("Weekly Clinical Brief", _styles["ClinicalH1"]))
    story.append(_p(f"{patient_name}  ·  {week_range}", "ClinicalSmall"))
    story.append(Spacer(1, 8))

    profile = data.get("profile") or {}
    summary = data.get("summary") or {}
    story += _keep_heading(_patient_block(patient_name, profile))
    story += _keep_heading(_kpi_tiles(summary, data.get("glucose_summary") or {}))
    story += _keep_heading(_daily_table(data.get("daily_rows") or []))

    trends: list = [Paragraph("Trends", _styles["ClinicalH2"])]
    if data.get("chart_png"):
        trends.append(Image(io.BytesIO(data["chart_png"]), width=CONTENT_W, height=CONTENT_W * 0.35))
    else:
        trends.append(_p("Not enough data this week to draw a trend chart.", "ClinicalEmpty"))
    story += _keep_heading(trends)

    story += _keep_heading(_meal_highlights(summary))
    story += _keep_heading(_alerts_section(data.get("alerts") or []))
    story += _keep_heading(_misinfo_section(data.get("misinfo") or []))
    story += _notes_section()

    story.append(Spacer(1, 10))
    story.append(_p(
        "This report supplements, but does not replace, in-person clinical judgement. "
        "Nutrition values are estimates derived from meal photos and the Malaysian food "
        "composition database.", "ClinicalSmall"))

    def _on_page(c: rl_canvas.Canvas, d: SimpleDocTemplate) -> None:
        _draw_header(c, d, "Weekly Clinical Brief", week_range)

    doc.build(
        story,
        onFirstPage=_on_page,
        onLaterPages=_on_page,
        canvasmaker=lambda *a, **k: _NumberedCanvas(*a, generated_label=generated, **k),
    )
    return buf.getvalue()


# === Sections ===

def _keep_heading(section: list) -> list:
    """Keep a section title on the same page as the first block that follows it."""
    if len(section) < 2:
        return section
    return [KeepTogether(section[:2])] + section[2:]


_ALERT_TYPE_LABELS = {
    "carbs_g": "Carbohydrates", "carbs": "Carbohydrates",
    "glycemic_load": "Glycaemic load", "gl": "Glycaemic load",
    "sodium_mg": "Sodium", "sodium": "Sodium",
    "protein_g": "Protein", "protein": "Protein",
    "calories_kcal": "Calories",
    "glucose_hyper": "High glucose", "glucose_hypo": "Low glucose",
    "drug_food_interaction": "Drug-food interaction", "drug_interaction": "Drug-food interaction",
    "allergen": "Allergen", "misinformation": "Health claim",
}


def _alert_type_label(raw: Any) -> str:
    key = str(raw or "").strip().lower()
    if not key:
        return "-"
    return _ALERT_TYPE_LABELS.get(key, key.replace("_", " ").capitalize())


def _section_title(text: str) -> Paragraph:
    return Paragraph(escape(text), _styles["ClinicalH2"])


def _patient_block(name: str, profile: dict) -> list:
    meds = profile.get("medications") or []
    med_txt = ", ".join(
        (f"{m.get('name', '')} {m.get('dose', '')}".strip() if isinstance(m, dict) else str(m))
        for m in meds
    ) or "None recorded"
    targets = profile.get("targets") or {}
    target_txt = (
        f"Carbs {_fmt(targets.get('carbs_g_per_meal'), ' g', 0)} · "
        f"GL {_fmt(targets.get('glycemic_load_per_meal'), '', 0)} · "
        f"Sodium {_fmt(targets.get('sodium_mg_per_meal'), ' mg', 0)} · "
        f"Protein >= {_fmt(targets.get('protein_g_per_meal_min'), ' g', 0)} (per meal)"
    ) if targets else "MOH defaults"
    sex = str(profile.get("sex") or "").capitalize() or "-"
    rows = [
        ["Patient", name, "Age / Sex", f"{_fmt(profile.get('age'), '', 0)} / {sex}"],
        ["HbA1c", _fmt(profile.get("hba1c"), "%"), "Diagnosed", _fmt(profile.get("diagnosed"), "", 0)],
        ["BMI", _fmt(profile.get("bmi")), "Allergens", ", ".join(profile.get("allergens") or []) or "None"],
        ["Medications", med_txt, "", ""],
        ["Meal targets", target_txt, "", ""],
    ]
    cells = [[_p(r[0], "ClinicalCellBold"), _p(r[1]), _p(r[2], "ClinicalCellBold"), _p(r[3])] for r in rows]
    w = CONTENT_W
    t = Table(cells, colWidths=[0.16 * w, 0.40 * w, 0.16 * w, 0.28 * w])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), ZEBRA),
        ("BOX", (0, 0), (-1, -1), 0.5, RULE),
        ("LINEBELOW", (0, 0), (-1, -2), 0.25, RULE),
        ("SPAN", (1, 3), (3, 3)),
        ("SPAN", (1, 4), (3, 4)),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return [_section_title("Patient"), t]


def _kpi_tiles(summary: dict, glucose: dict) -> list:
    empty = summary.get("empty", True)
    tiles = [
        (str(summary.get("total_meals", 0)), "Meals logged"),
        ("-" if empty else f"{_fmt(summary.get('avg_risk_score'), '', 0)}/100", "Avg meal risk"),
        ("-" if empty else _fmt(summary.get("adherence_carbs_pct"), "%", 0), "Meals within carb target"),
        (_fmt(glucose.get("time_in_range_pct"), "%", 0), "Glucose time in range"),
        (_fmt(glucose.get("avg_mmol"), ""), "Avg glucose (mmol/L)"),
    ]
    cells = [[Paragraph(escape(v), _styles["KpiValue"]) for v, _ in tiles],
             [Paragraph(escape(lbl), _styles["KpiLabel"]) for _, lbl in tiles]]
    t = Table(cells, colWidths=[CONTENT_W / len(tiles)] * len(tiles))
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), BRAND_LIGHT),
        ("LINEAFTER", (0, 0), (-2, -1), 1.5, colors.white),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 8),
    ]))
    return [_section_title("Week at a glance"), t]


def _daily_table(rows: list[dict]) -> list:
    out: list = [_section_title("Day-by-day summary")]
    if not rows:
        out.append(_p("No meals or glucose readings were logged during this period. "
                      "Encourage the patient to log meals daily for a fuller picture.", "ClinicalEmpty"))
        return out
    header = ["Day", "Meals", "Carbs / meal", "GL / meal", "Sodium / meal", "Avg risk", "Glucose avg"]
    body = [[
        r.get("label", "-"), str(r.get("meals", 0)),
        _fmt(r.get("avg_carbs"), " g", 0), _fmt(r.get("avg_gl"), "", 0),
        _fmt(r.get("avg_sodium"), " mg", 0), _fmt(r.get("avg_risk"), "", 0),
        _fmt(r.get("glucose_avg"), ""),
    ] for r in rows]
    out.append(_grid([header] + body, [0.18, 0.1, 0.15, 0.13, 0.16, 0.12, 0.16]))
    return out


def _meal_highlights(summary: dict) -> list:
    out: list = [_section_title("Highest-risk meals")]
    worst = summary.get("worst_meals") or []
    if not worst:
        out.append(_p("No meals logged this week.", "ClinicalEmpty"))
        return out
    rows = [["Date", "Meal", "Risk", "Flagged"]]
    for m in worst[:5]:
        tl = m.get("traffic_light") or {}
        flagged = [k.upper() for k, v in tl.items() if v in ("red", "yellow") and k != "overall"]
        if not flagged and tl.get("overall") in ("red", "yellow"):
            flagged = [f"overall {tl['overall']}"]
        rows.append([short_date(m.get("timestamp", "")), m.get("name") or "Meal",
                     _fmt(m.get("risk_score"), "", 0), ", ".join(flagged) or "-"])
    out.append(_grid(rows, [0.17, 0.53, 0.1, 0.2]))
    return out


def _alerts_section(alerts: list[dict]) -> list:
    out: list = [_section_title("Alerts")]
    if not alerts:
        out.append(_p("No alerts were raised this week.", "ClinicalEmpty"))
        return out
    rows = [["Date", "Severity", "Type", "Message"]]
    sev_styles: list[tuple] = []
    for i, a in enumerate(alerts[:12], start=1):
        sev = str(a.get("severity") or "moderate").lower()
        rows.append([short_date(a.get("timestamp", "")), sev.capitalize(),
                     _alert_type_label(a.get("breach_type") or a.get("type")),
                     (a.get("message") or "-")[:140]])
        sev_styles.append(("TEXTCOLOR", (1, i), (1, i), SEVERITY_COLORS.get(sev, MUTED)))
    out.append(_grid(rows, [0.15, 0.13, 0.17, 0.55], extra=sev_styles, color_cols={1}))
    return out


def _misinfo_section(misinfo: list[dict]) -> list:
    out: list = [_section_title("Health claims the patient checked")]
    if not misinfo:
        out.append(_p("No health claims were checked this week.", "ClinicalEmpty"))
        return out
    rows = [["Date", "Claim", "Verdict", "Discussed"]]
    for q in misinfo[:10]:
        rows.append([short_date(q.get("timestamp", "")),
                     (q.get("claim") or q.get("raw_query") or "-")[:180],
                     str(q.get("verdict") or "-").replace("_", " "),
                     "Yes" if q.get("discussed") else "No"])
    out.append(_grid(rows, [0.15, 0.55, 0.18, 0.12]))
    return out


def _notes_section() -> list:
    lines = Table([[""]] * 5, colWidths=[CONTENT_W], rowHeights=[0.75 * cm] * 5)
    lines.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, RULE)]))
    return [KeepTogether([_section_title("Clinician notes"), lines])]


# === Internal helpers ===

def _grid(rows: list[list[Any]], fractions: list[float], header: bool = True,
          extra: Optional[list[tuple]] = None, color_cols: Optional[set[int]] = None) -> Table:
    """Zebra-striped table with wrapped, escaped cells."""
    color_cols = color_cols or set()
    data = []
    for r_idx, row in enumerate(rows):
        style = "ClinicalCellBold" if header and r_idx == 0 else "ClinicalCell"
        data.append([
            (str(cell) if (r_idx > 0 and c_idx in color_cols) else _p(cell, style))
            for c_idx, cell in enumerate(row)
        ])
    t = Table(data, colWidths=[f * CONTENT_W for f in fractions], repeatRows=1 if header else 0)
    style: list[tuple] = [
        ("FONT", (0, 0), (-1, -1), "Helvetica", 8.5),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("LINEBELOW", (0, 0), (-1, -1), 0.25, RULE),
    ]
    if header:
        style += [("BACKGROUND", (0, 0), (-1, 0), BRAND_LIGHT),
                  ("LINEBELOW", (0, 0), (-1, 0), 0.75, BRAND)]
    for i in range(1 if header else 0, len(rows)):
        if i % 2 == 0:
            style.append(("BACKGROUND", (0, i), (-1, i), ZEBRA))
    for c in color_cols:
        style.append(("FONT", (c, 1), (c, -1), "Helvetica-Bold", 8.5))
    t.setStyle(TableStyle(style + (extra or [])))
    return t


def short_date(iso_str: Any) -> str:
    if not iso_str:
        return "-"
    try:
        if isinstance(iso_str, datetime):
            return iso_str.strftime("%a %d %b")
        s = str(iso_str).replace("Z", "+00:00")
        return datetime.fromisoformat(s).strftime("%a %d %b")
    except (ValueError, TypeError):
        return str(iso_str)[:10]


# Backwards-compatible alias.
_short_date = short_date
