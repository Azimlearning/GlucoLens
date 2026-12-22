"""Writes GlucoLens docs/brand/crew.json: a themed crew where every agent is a Malaysian food.
Shared: face, ink outline, cheeks, states, prop box. Per agent: body (character_elements) + accent colour on the prop."""
import json, math, sys
from pathlib import Path

out = Path(sys.argv[1])
INK = "#1A1614"

def B(tag, **attrs):  # ink-outlined shape
    return [tag, {"stroke": True, **{k.replace("_", "-"): v for k, v in attrs.items()}}]

def E(tag, **attrs):  # un-outlined detail
    return [tag, {k.replace("_", "-"): v for k, v in attrs.items()}]

def line(d, color, w=1.6, opacity=None):
    a = {"d": d, "fill": "none", "stroke": color, "stroke-width": str(w), "stroke-linecap": "round"}
    if opacity:
        a["opacity"] = str(opacity)
    return ["path", a]

def shine(d):
    return line(d, "#FFFFFF", 1.8, 0.55)

def durian_path(cx=30, cy=40.5, r_in=16.2, r_out=19.6, spikes=18):
    pts = []
    for i in range(spikes * 2):
        ang = (i / (spikes * 2)) * 2 * math.pi - math.pi / 2
        r = r_out if i % 2 == 0 else r_in
        pts.append(f"{cx + r * math.cos(ang):.2f} {cy + r * 0.97 * math.sin(ang):.2f}")
    return "M" + " L".join(pts) + "z"

FOODS = {
    # Vision: nasi lemak bungkus, the banana-leaf pyramid with its brown-paper wrap
    "vision": ("Nasi lemak", [
        B("path", d="M30 18.5c1.2 0 2.1.7 2.7 1.8l15 31.2c1.3 2.8-.6 6-3.7 6H16c-3.1 0-5-3.2-3.7-6l15-31.2c.6-1.1 1.5-1.8 2.7-1.8z", fill="#8DBE6A"),
        line("M30 21.5v6.5", "#5E9A45", 1.6, 0.9),
        shine("M26.5 26.5l-3.2 6.6"),
        B("path", d="M13.4 50.5h33.2l1.8 3.6c.9 1.9-.4 3.9-2.5 3.9H14.1c-2.1 0-3.4-2-2.5-3.9z", fill="#E6CFA0", stroke_width="1.8"),
        line("M18 54.3h9", "#B99A62", 1.4)]),
    # Nutrition: onde-onde, pandan ball rolled in coconut
    "nutrition": ("Onde-onde", [
        B("circle", cx="30", cy="40.5", r="18", fill="#86C063"),
        line("M21.5 26l2 1.1M28.5 23.4l1.4 1.6M35.5 24.6l-1.7 1.2M40.5 29l-1.9.5M18 31.2l1.9.2M31.5 28l-.5 1.8M25 29.6l1.7.7", "#FFFDF8", 2),
        line("M16 48.5c2.5 5 7.5 8.2 14 8.2", "#5E9A45", 3)]),
    # Clinical: bubur, the bowl of porridge you get when you need care
    "clinical": ("Bubur", [
        B("path", d="M15.5 35c1.4-6.8 7.4-10.5 14.5-10.5S43.1 28.2 44.5 35", fill="#F4EAD5"),
        E("circle", cx="24", cy="30.2", r="1.3", fill="#6BAA4B"), E("circle", cx="33.5", cy="28.6", r="1.3", fill="#6BAA4B"),
        E("circle", cx="29", cy="31.4", r="1.2", fill="#B4793A"), E("circle", cx="37.5", cy="31.6", r="1.2", fill="#B4793A"),
        B("path", d="M10.5 34.5h39c0 13.5-8.4 24.5-19.5 24.5S10.5 48 10.5 34.5z", fill="#F7FAFB"),
        line("M13.6 51.5h32.8", "#7FA7C9", 3),
        line("M20 55.6c2.8 1.4 6 2 10 2", "#D5E0E6", 2.4)]),
    # Glucose: teh tarik, the sweet pulled tea
    "glucose": ("Teh tarik", [
        B("path", d="M15.6 30.5c-4.4 0-6.4 3-6.4 6.5s2 6.5 6.4 6.5", fill="none", stroke_width="2.6"),
        B("path", d="M15 23h30l-2.5 31.5c-.2 2.5-2.3 4.5-4.8 4.5H22.3c-2.5 0-4.6-2-4.8-4.5z", fill="#CC925A"),
        E("path", d="M15.3 24h29.4l-.5 6.4H15.8z", fill="#F7E9D0"),
        line("M15.8 30.6h28.4", "#E2C79F", 1.4),
        B("path", d="M13.8 24c1.5-3 4-3.2 5.6-1.3 1.5-2.4 4.6-2.4 6 0 1.4-2.2 4.5-2.4 6.1-.2 1.6-2.2 4.6-2 6 .2 1.5-1.8 4-1.6 5.6 1.3z", fill="#F7E9D0", stroke_width="1.8"),
        shine("M20.2 34v13")]),
    # Alert: cili padi, small but fiery
    "alert": ("Cili padi", [
        B("path", d="M26.5 25.2c-7.8 2.8-12.2 9.8-12.2 18.3 0 9 6.5 15.5 14.5 15.5 3.8 0 6.6-1.6 8.6-4.6 4.4-6.6 9-14.6 9.4-21.4.3-5.2-3-8.8-8-9.4-4.2-.5-8.2 0-12.3 1.6z", fill="#E0503D"),
        B("path", d="M27.4 25.6c.6-3.2 3.2-5.2 6.8-5.2 2.8 0 4.8 1.4 5.6 3.6-3.6-.9-7.6.2-12.4 1.6z", fill="#5E9A45", stroke_width="1.8"),
        B("path", d="M34.6 20.6c.2-3 1.8-5.4 4.6-6.8", fill="none", stroke_width="2.4"),
        shine("M19.8 39.5c.5-3.2 2.2-6 4.8-7.6")]),
    # Report: roti canai, flaky layers like pages
    "report": ("Roti canai", [
        B("path", d="M30 21.5c10.5 0 18.5 8 18.5 18.5S40.5 58.5 30 58.5 11.5 50.5 11.5 40 19.5 21.5 30 21.5z", fill="#EDC27A"),
        line("M19 30.5c3-3.6 7-5.2 11.6-4.8M40.6 29.4c2.4 2.4 3.7 5 3.9 8M15.6 44.5c.6 3.5 2.4 6.4 5 8.4", "#C8893A", 1.7),
        E("ellipse", cx="25.5", cy="27.6", rx="1.6", ry="1", fill="#B9772F"), E("ellipse", cx="41.5", cy="46", rx="1.4", ry="1", fill="#B9772F"),
        E("ellipse", cx="17.5", cy="38", rx="1.2", ry="1.6", fill="#B9772F")]),
    # Dashboard: kuih lapis, layered like chart bars
    "dashboard": ("Kuih lapis", [
        B("rect", x="13", y="22", width="34", height="35.5", rx="7", fill="#FCE7EE"),
        E("path", d="M13.3 27.4h33.4v4.6H13.3z", fill="#E8749A"),
        E("path", d="M13.3 50.4h33.4v4.2c-.6 1.6-1.6 2.6-3.2 2.9H16.5c-1.6-.3-2.6-1.3-3.2-2.9z", fill="#E8749A"),
        E("path", d="M15 22.6h30c.9.4 1.5 1 1.7 1.8v3H13.3v-3c.2-.8.8-1.4 1.7-1.8z", fill="#F3A7BF"),
        B("rect", x="13", y="22", width="34", height="35.5", rx="7", fill="none")]),
    # Fact-check: durian, the spiky one everyone has an opinion about
    "misinfo": ("Durian", [
        B("path", d=durian_path(), fill="#B9C25A", stroke_width="1.8"),
        line("M22 28.5l1.6-2.4 1.6 2.4M34.5 27l1.6-2.4 1.6 2.4M27.5 54l1.6-2.4 1.6 2.4", "#7E8A2E", 1.5),
        line("M16.5 48c2.4 4.6 6.6 7.4 12 8", "#8F9A38", 2.6)]),
    # Scheduling: ketupat, the woven rice parcel of every festive date
    "scheduling": ("Ketupat", [
        B("path", d="M28.5 21.5c-2-3.5-5.5-5.5-9-5.8 1.5 3.4 4.5 6 8.3 6.6", fill="#6E9B3F", stroke_width="1.6"),
        B("path", d="M31.5 21.5c2-4 5.6-6.4 9.4-6.8-1.4 3.8-4.6 6.6-8.6 7.4", fill="#6E9B3F", stroke_width="1.6"),
        B("path", d="M30 20.5c1.6 0 2.4.6 3.6 1.9l13 14.4c1.6 1.8 1.6 4.2 0 6L33.6 57.2c-2 2.2-5.2 2.2-7.2 0L13.4 42.8c-1.6-1.8-1.6-4.2 0-6l13-14.4c1.2-1.3 2-1.9 3.6-1.9z", fill="#E6D58E"),
        line("M21 30l17.5 19.5M25.5 25l17.5 19.5M38.5 30.5L21 50M34 25.5L16.5 45", "#BCA75C", 1.5, 0.9)]),
    # Orchestrator: mangkuk tingkat, the tiffin carrier that holds every dish together
    "orchestrator": ("Mangkuk tingkat", [
        B("path", d="M19 26v-7.5c0-2 1.5-3.5 3.5-3.5h15c2 0 3.5 1.5 3.5 3.5V26", fill="none", stroke_width="2.4"),
        B("rect", x="14", y="24.5", width="32", height="33.5", rx="5", fill="#EEF2F4"),
        E("circle", cx="30", cy="28.6", r="1.7", fill="#D9534F"),
        E("path", d="M26.3 28.6c1-.9 1.9-.9 2.4 0M31.3 28.6c1-.9 1.9-.9 2.4 0", fill="none", stroke="#5E9A45", stroke_width="1.2", stroke_linecap="round"),
        B("rect", x="12.5", y="31.6", width="35", height="3", rx="1.5", fill="#C9D3D9", stroke_width="1.6"),
        B("rect", x="12.5", y="49.2", width="35", height="3", rx="1.5", fill="#C9D3D9", stroke_width="1.6"),
        shine("M17.8 37v8.5")]),
}

AGENTS = [
    ("vision", "Vision Agent", "Identifies each dish and portion in the meal photo", "camera", "#A8702A"),
    ("nutrition", "Nutrition Agent", "Matches dishes to the Malaysian food database and totals carbs, GL and sodium", "apple", "#3E7A4E"),
    ("clinical", "Clinical Agent", "Checks the meal against targets, medications and allergens", "heart", "#2A6E6E"),
    ("glucose", "Glucose Agent", "Links readings to meals and spots personal spike patterns", "droplet", "#A63D5A"),
    ("alert", "Alert Agent", "Flags target breaches and notifies the patient and dietitian", "bell", "#C0582A"),
    ("report", "Report Agent", "Compiles the week's meals and glucose into a clinical PDF", "report", "#4B53A0"),
    ("dashboard", "Dashboard Agent", "Packages results and pushes them live to each role", "chart", "#5E5849"),
    ("misinfo", "Fact-check Agent", "Weighs health claims against trusted sources and the patient's profile", "warning", "#74407A"),
    ("scheduling", "Scheduling Agent", "Drafts a focused consultation agenda from recent data", "calendar", "#2C77A0"),
    ("orchestrator", "Orchestrator", "Routes each event through the right agents and records what ran", "nodes", "#8A8F2A"),
]

crew = {
    "app": "GlucoLens",
    "base": {
        "label": "Malaysian food crew",
        "why": "Every agent is a different Malaysian food; the shared face, outline, states and job props keep the set standard.",
        "character": "per-agent", "accessory": "none",
        "body": "#FAF1DF", "body_shade": "#E8D3AE", "ink": INK, "cheek": "#E8836B",
    },
    "agents": [
        {"id": i, "name": n, "role": r, "prop": p, "color": c,
         "character_name": FOODS[i][0], "character_elements": FOODS[i][1]}
        for i, n, r, p, c in AGENTS
    ],
}
out.write_text(json.dumps(crew, indent=2, ensure_ascii=False), encoding="utf-8")
print("wrote", out)
