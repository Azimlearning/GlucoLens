"""
Seed realistic, *recent* demo history for the GlucoLens demo patients — non-destructively.

What it does (for uid_rahman and uid_meiling):
  1. Merges canonical profile fields (sex, hba1c, diagnosed, medications[{name,dose}],
     allergens, explicit `targets`, dietitian_id/assigned_dietitian) into BOTH
     `patients/{uid}` and `patients/{uid}/profile/main`, and makes sure `users/{uid}`
     has `name`. Legacy fields are left untouched.
  2. Adds ~14 days of history relative to *now*, every doc tagged `seed: true`:
       - ~3 meals/day built from backend/tools/nutrition_db.json, in the current meal shape
         (meal_items, nutrition_totals, traffic_light dict, risk_score) scored with the
         clinical agent's own pure functions;
       - glucose readings with context: fasting readings plus pre/post-meal pairs
         (pre 10–25 min before, post 90–150 min after) so the glucose agent finds triggers;
       - a handful of alerts (Firestore + RTDB patient and dietitian feeds);
       - a few misinformation-check log entries.

Never deletes untagged data. Re-running first removes the previous seed-tagged docs,
so history is never duplicated. Profile merges are not reverted by --clean-seed.

Usage (from the repo root):
    .venv/Scripts/python scripts/seed_demo.py              # (re)seed
    .venv/Scripts/python scripts/seed_demo.py --dry-run    # print the plan, write nothing
    .venv/Scripts/python scripts/seed_demo.py --clean-seed # remove seed-tagged docs only
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]

from google.cloud.firestore_v1.base_query import FieldFilter  # noqa: E402

from backend.agents import alert_agent, clinical_agent, nutrition_agent  # noqa: E402
from backend.tools import firebase_tools  # noqa: E402
from backend.tools.profile_tools import normalize_profile  # noqa: E402

MYT = timezone(timedelta(hours=8))
SEED_TAG = {"seed": True}
SUBCOLLECTIONS = ("meals", "glucose", "alerts", "misinfo_log")
# Data the API caches per patient (firebase_tools.cached_read); this script writes it directly.
CACHED_KINDS = SUBCOLLECTIONS + (firebase_tools.KIND_PROFILE, firebase_tools.KIND_USER)
DISCLAIMER = ("This is my suggestion based on available evidence — please refer to your dietitian "
              "or doctor before changing your diet, supplements, or medications.")

# --- Patient plans ------------------------------------------------------------

# (dish name in nutrition_db, portion_g)
Dish = tuple[str, int]

MEAL_SLOTS = {  # local MYT time window (hour, minute) start; jittered up to +50 min
    "breakfast": (7, 30),
    "lunch": (12, 30),
    "dinner": (19, 15),
}


@dataclass
class PatientPlan:
    uid: str
    profile: dict
    menus: dict[str, list[tuple[int, list[Dish]]]]   # meal type → weighted options
    trigger_dishes: dict[str, float]          # primary dish name → extra post-meal rise (mmol/L)
    fasting_range: tuple[float, float]
    rise_per_gl: float
    max_rise: float                           # cap on a single post-meal rise (mmol/L)
    misinfo: list[dict] = field(default_factory=list)


RAHMAN = PatientPlan(
    uid="uid_rahman",
    profile={
        "sex": "male",
        "medications": [{"name": "Metformin", "dose": "1000 mg twice daily"},
                        {"name": "Glipizide", "dose": "5 mg once daily"}],
        "targets": {"carbs_g_per_meal": 45, "glycemic_load_per_meal": 15, "sodium_mg_per_meal": 600,
                    "protein_g_per_meal_min": 20},
        "language_preference": "en",
    },
    menus={  # (weight, dishes) — a mostly-improving diet with recurring trigger meals
        "breakfast": [(3, [("Oat Porridge", 250), ("Telur Dadar", 60)]), (2, [("Bubur Nasi", 250)]),
                      (2, [("Roti Canai", 100), ("Teh Tarik", 200)]), (1, [("Nasi Lemak", 200)]),
                      (1, [("Roti Telur", 120), ("Teh Tarik", 200)])],
        "lunch": [(3, [("Nasi Merah", 150), ("Ikan Bakar", 120), ("Sayur Campur", 120)]),
                  (2, [("Nasi Putih", 130), ("Ikan Bakar", 120), ("Kangkung Belacan", 80)]),
                  (1, [("Nasi Ayam", 300)]), (1, [("Nasi Kandar", 350)]), (1, [("Char Kway Teow", 250)])],
        "dinner": [(3, [("Nasi Merah", 130), ("Ikan Goreng", 120), ("Sayur Campur", 120)]),
                   (2, [("Sup Tulang", 250), ("Nasi Putih", 100)]),
                   (2, [("Nasi Putih", 130), ("Daging Rendang", 80), ("Sayur Campur", 100)]),
                   (1, [("Mee Goreng", 280)]), (1, [("Curry Mee", 300)])],
    },
    trigger_dishes={"Roti Canai": 2.4, "Nasi Lemak": 1.8, "Nasi Kandar": 1.5, "Mee Goreng": 1.2},
    fasting_range=(6.4, 8.2),
    rise_per_gl=0.07,
    max_rise=6.0,
    misinfo=[
        {"raw_query": "My neighbour says peria (bitter gourd) juice can replace metformin. Can I stop my medicine?",
         "claim": "Bitter gourd juice can replace metformin for type 2 diabetes",
         "claim_type": "supplement", "entities": ["bitter gourd", "metformin"], "verdict": "harmful_for_you",
         "confidence": 0.9, "days_ago": 2,
         "patient_risk": {"has_risk": True, "risk_type": "contraindication",
                          "reason": "Stopping metformin without medical advice can cause dangerous hyperglycaemia."}},
        {"raw_query": "Is brown rice totally safe, I can eat as much as I want?",
         "claim": "Brown rice does not raise blood glucose, so portion size does not matter",
         "claim_type": "food", "entities": ["brown rice"], "verdict": "contradicted",
         "confidence": 0.8, "days_ago": 6, "patient_risk": {"has_risk": False, "risk_type": "", "reason": ""}},
        {"raw_query": "Honey is natural so it is fine for diabetics instead of sugar right?",
         "claim": "Honey is safe for people with diabetes because it is natural",
         "claim_type": "food", "entities": ["honey", "sugar"], "verdict": "mixed",
         "confidence": 0.7, "days_ago": 10, "patient_risk": {"has_risk": False, "risk_type": "", "reason": ""}},
    ],
)

MEILING = PatientPlan(
    uid="uid_meiling",
    profile={
        "sex": "female",
        "medications": [{"name": "Metformin", "dose": "500 mg twice daily"}],
        "targets": {"carbs_g_per_meal": 40, "glycemic_load_per_meal": 15, "sodium_mg_per_meal": 600,
                    "protein_g_per_meal_min": 15},
        "language_preference": "en",
    },
    menus={
        "breakfast": [(3, [("Oat Porridge", 250)]), (2, [("Telur Dadar", 60), ("Oat Porridge", 200)]),
                      (1, [("Bubur Nasi", 250)]), (1, [("Kuih Lapis", 60), ("Teh Tarik", 200)])],
        "lunch": [(3, [("Nasi Merah", 130), ("Ikan Bakar", 120), ("Kangkung Belacan", 80)]),
                  (1, [("Wantan Mee", 280)]), (1, [("Hokkien Mee", 280)]), (1, [("Nasi Ayam", 250)])],
        "dinner": [(3, [("Nasi Putih", 120), ("Tauhu Goreng", 100), ("Sayur Campur", 120)]),
                   (2, [("Sup Tulang", 300), ("Sayur Campur", 100)]), (1, [("Laksa", 350)]),
                   (2, [("Nasi Merah", 120), ("Dal Curry", 150)])],
    },
    trigger_dishes={"Laksa": 1.6, "Wantan Mee": 1.4, "Hokkien Mee": 1.2},
    fasting_range=(5.8, 7.2),
    rise_per_gl=0.06,
    max_rise=4.5,
    misinfo=[
        {"raw_query": "Can cinnamon capsules cure my diabetes?",
         "claim": "Cinnamon supplements cure type 2 diabetes",
         "claim_type": "supplement", "entities": ["cinnamon"], "verdict": "contradicted",
         "confidence": 0.75, "days_ago": 4, "patient_risk": {"has_risk": False, "risk_type": "", "reason": ""}},
    ],
)

PLANS = {p.uid: p for p in (RAHMAN, MEILING)}

EVIDENCE_SOURCES = [
    {"tier": 1, "source": "who", "score": 0.82, "title": "Diabetes — WHO fact sheet",
     "url": "https://www.who.int/news-room/fact-sheets/detail/diabetes",
     "snippet": "Healthy diet, regular physical activity and medication adherence are central to managing diabetes."},
    {"tier": 1, "source": "diabetes_associations", "score": 0.78,
     "title": "ADA Standards of Care in Diabetes — Nutrition therapy",
     "url": "https://diabetesjournals.org/care/issue/47/Supplement_1",
     "snippet": "Carbohydrate quantity and quality both influence post-meal glucose; no single food replaces therapy."},
]


# --- Pure builders ------------------------------------------------------------

def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def load_dishes() -> dict[str, dict]:
    data = json.loads((ROOT / "backend" / "tools" / "nutrition_db.json").read_text(encoding="utf-8"))
    return {d["name"]: d for d in data["dishes"]}


def build_item(dish: dict, portion_g: int) -> dict:
    """A meal item in the nutrition agent's enriched shape."""
    per_100g = {
        "calories_kcal": float(dish["calories_per_100g"]), "carbs_g": float(dish["carbs_g"]),
        "protein_g": float(dish["protein_g"]), "fat_g": float(dish["fat_g"]),
        "fiber_g": float(dish.get("fiber_g", 0)), "sodium_mg": float(dish["sodium_mg"]),
    }
    nutrition = nutrition_agent.portion_nutrition(per_100g, portion_g)
    gi = int(dish.get("gi", 65))
    return {
        "name": dish["name"], "portion_g": portion_g, "confidence": 0.9,
        "nutrition_per_100g": per_100g, "nutrition": nutrition, "gi": gi,
        "gl": nutrition_agent.calculate_glycemic_load(nutrition["carbs_g"], gi),
        "category": dish.get("category", "unknown"),
        "match": {"source": "myfcd", "matched_name": dish["name"], "method": "exact"},
    }


def build_meal(uid: str, meal_type: str, when: datetime, dishes: list[Dish],
               db: dict[str, dict], targets: dict) -> dict:
    """Full new-shape meal doc scored with the clinical agent's own pure functions."""
    items = [build_item(db[name], portion) for name, portion in dishes]
    totals = nutrition_agent.aggregate_meal_totals(items)
    comparison = clinical_agent.compare_against_targets(totals, targets)
    traffic_light = clinical_agent.generate_traffic_light(comparison)
    risk = clinical_agent.calculate_meal_risk_score(comparison)
    breaches = {k: v for k, v in comparison.items() if v["delta_pct"] > 0}
    meal_id = str(uuid4())
    return {
        "meal_id": meal_id, "patient_id": uid, "timestamp": _iso(when),
        "name": ", ".join(i["name"] for i in items), "meal_type": meal_type,
        "traffic_light": traffic_light, "risk_score": risk, "meal_risk_score": risk,
        "calories": round(totals.get("calories_kcal", 0)), "carbs_g": round(totals.get("carbs_g", 0)),
        "nutrition_totals": totals, "meal_items": items,
        "recommendations": clinical_agent.rule_based_suggestions(items, breaches)[:3] if breaches else [],
        "drug_interactions": [], "swap_suggestions": [], **SEED_TAG,
    }


def _reading(uid: str, value: float, context: str, when: datetime) -> dict:
    rid = str(uuid4())
    return {"reading_id": rid, "patient_id": uid, "value_mmol": round(value, 1), "context": context,
            "timestamp": _iso(when), "source": "seed", **SEED_TAG}


def build_history(plan: PatientPlan, db: dict[str, dict], targets: dict, days: int,
                  now: datetime) -> tuple[list[dict], list[dict]]:
    """Meals + glucose readings for the last `days` days (nothing in the future)."""
    rng = random.Random(f"{plan.uid}-{now.date().isoformat()}")
    meals: list[dict] = []
    readings: list[dict] = []
    today_local = now.astimezone(MYT).date()
    for day_offset in range(days, -1, -1):
        day = today_local - timedelta(days=day_offset)
        fasting = rng.uniform(*plan.fasting_range)
        fasting_at = datetime(day.year, day.month, day.day, 6, 40, tzinfo=MYT) + timedelta(minutes=rng.randint(0, 20))
        if fasting_at < now and rng.random() < 0.8:
            readings.append(_reading(plan.uid, fasting, "fasting", fasting_at))
        for meal_type, (hour, minute) in MEAL_SLOTS.items():
            when = datetime(day.year, day.month, day.day, hour, minute, tzinfo=MYT) + \
                timedelta(minutes=rng.randint(0, 50))
            if when > now - timedelta(minutes=5) or rng.random() < 0.08:  # future slot or skipped meal
                continue
            weights, options = zip(*plan.menus[meal_type])
            dishes = rng.choices(options, weights=weights)[0]
            meal = build_meal(plan.uid, meal_type, when, dishes, db, targets)
            meals.append(meal)
            if rng.random() > 0.75:
                continue  # not every meal gets a fingerstick pair
            pre_value = fasting + rng.uniform(-0.4, 1.0)
            rise = min(plan.max_rise, plan.rise_per_gl * meal["nutrition_totals"].get("glycemic_load", 0)
                       + plan.trigger_dishes.get(meal["meal_items"][0]["name"], 0.0)) + rng.uniform(-0.5, 0.6)
            pre_at = when - timedelta(minutes=rng.randint(10, 25))
            post_at = when + timedelta(minutes=rng.randint(95, 140))
            readings.append(_reading(plan.uid, pre_value, "pre_meal", pre_at))
            if post_at < now:
                readings.append(_reading(plan.uid, max(pre_value + 0.3, pre_value + rise), "post_meal", post_at))
    return meals, readings


def build_alerts(plan: PatientPlan, meals: list[dict], readings: list[dict], name: str,
                 dietitian_id: str, targets: dict, max_alerts: int = 6) -> list[dict]:
    """Alerts for the most recent breaching meals/readings, using the alert agent's own payload builder."""
    patient = {"uid": plan.uid, "name": name}
    alerts: list[dict] = []
    for meal in sorted(meals, key=lambda m: m["timestamp"], reverse=True):
        for breach in alert_agent.check_threshold_breach(meal["nutrition_totals"], targets)[:1]:
            alert = alert_agent.create_alert_payload(breach, patient, dietitian_id, meal_id=meal["meal_id"])
            alerts.append({**alert, "timestamp": meal["timestamp"], **SEED_TAG})
        if len(alerts) >= max_alerts - 1:
            break
    for r in sorted(readings, key=lambda x: x["timestamp"], reverse=True):
        breaches = alert_agent.check_glucose_breach(r["value_mmol"], r["context"])
        if breaches:
            alert = alert_agent.create_alert_payload(breaches[0], patient, dietitian_id, reading_id=r["reading_id"])
            alerts.append({**alert, "timestamp": r["timestamp"], **SEED_TAG})
            break
    alerts.sort(key=lambda a: a["timestamp"], reverse=True)
    for i, a in enumerate(alerts):
        a["seen"] = i >= 3  # the three most recent stay unseen
    return alerts


def build_misinfo(plan: PatientPlan, now: datetime) -> list[dict]:
    entries = []
    for m in plan.misinfo:
        qid = uuid4().hex
        entries.append({
            "id": qid, "query_id": qid, "raw_query": m["raw_query"], "claim": m["claim"],
            "claim_type": m["claim_type"], "entities": m["entities"], "verdict": m["verdict"],
            "confidence": m["confidence"], "patient_risk": m["patient_risk"], "sources": EVIDENCE_SOURCES,
            "verdict_explanation": f"Current guidance does not support this claim.\n\n{DISCLAIMER}",
            "seen": m["days_ago"] > 5, "discussed": False, "session_id": "seed",
            "timestamp": _iso(now - timedelta(days=m["days_ago"], hours=3)), **SEED_TAG,
        })
    return entries


# --- Firestore / RTDB I/O -----------------------------------------------------

def _batched_set(refs_and_docs: Iterable[tuple[object, dict]], merge: bool = False) -> int:
    fs = firebase_tools.firestore_client()
    batch, n, total = fs.batch(), 0, 0
    for ref, doc in refs_and_docs:
        batch.set(ref, doc, merge=merge)
        n += 1
        total += 1
        if n == 450:
            batch.commit()
            batch, n = fs.batch(), 0
    if n:
        batch.commit()
    return total


def clean_seed(uids: list[str], dietitian_ids: set[str]) -> dict[str, int]:
    """Delete only seed-tagged docs (Firestore subcollections + RTDB alert feeds)."""
    fs = firebase_tools.firestore_client()
    removed: dict[str, int] = {}
    for uid in uids:
        for sub in SUBCOLLECTIONS:
            coll = fs.collection("patients").document(uid).collection(sub)
            docs = list(coll.where(filter=FieldFilter("seed", "==", True)).stream())
            batch, n = fs.batch(), 0
            for d in docs:
                batch.delete(d.reference)
                n += 1
                if n == 450:
                    batch.commit()
                    batch, n = fs.batch(), 0
            if n:
                batch.commit()
            removed[f"{uid}/{sub}"] = len(docs)
    for channel in set(uids) | dietitian_ids:
        ref = firebase_tools.rtdb_ref(f"/dashboard/{channel}/alerts")
        feed = ref.get() or {}
        doomed = {k: None for k, v in (feed.items() if isinstance(feed, dict) else [])
                  if isinstance(v, dict) and v.get("seed") is True}
        if doomed:
            ref.update(doomed)
        removed[f"rtdb:{channel}"] = len(doomed)
    return removed


def merge_profile(plan: PatientPlan) -> tuple[dict, str, str]:
    """Merge canonical fields into both profile docs + users doc. Returns (normalized, name, dietitian_id)."""
    fs = firebase_tools.firestore_client()
    raw = firebase_tools.fetch_patient_profile_raw(plan.uid) or {}
    user = firebase_tools.fetch_user(plan.uid) or {}
    current = normalize_profile(raw)
    targets = {**current["targets"], **plan.profile["targets"]}
    name = user.get("name") or current["name"] or plan.uid
    canonical = {
        "uid": plan.uid, "name": name, "age": current["age"], "sex": plan.profile["sex"],
        "hba1c": current["hba1c"], "diagnosed": current["diagnosed"],
        "medications": plan.profile["medications"], "allergens": current["allergens"],
        "targets": targets, "dietitian_id": current["dietitian_id"] or "uid_aisyah",
        "assigned_dietitian": current["dietitian_id"] or "uid_aisyah",
        "language_preference": plan.profile["language_preference"], "updated_at": _iso(datetime.now(timezone.utc)),
    }
    canonical = {k: v for k, v in canonical.items() if v is not None}
    patient_ref = fs.collection("patients").document(plan.uid)
    _batched_set([(patient_ref, canonical), (patient_ref.collection("profile").document("main"), canonical),
                  (fs.collection("users").document(plan.uid), {"name": name})], merge=True)
    return normalize_profile({**raw, **canonical}), name, canonical["dietitian_id"]


def write_history(uid: str, meals: list[dict], readings: list[dict], alerts: list[dict],
                  misinfo: list[dict], dietitian_id: str) -> None:
    patient_ref = firebase_tools.firestore_client().collection("patients").document(uid)
    _batched_set(
        [(patient_ref.collection("meals").document(m["meal_id"]), m) for m in meals]
        + [(patient_ref.collection("glucose").document(r["reading_id"]), r) for r in readings]
        + [(patient_ref.collection("alerts").document(a["alert_id"]), a) for a in alerts]
        + [(patient_ref.collection("misinfo_log").document(q["query_id"]), q) for q in misinfo]
    )
    for channel in {uid, dietitian_id} - {""}:
        firebase_tools.rtdb_ref(f"/dashboard/{channel}/alerts").update({a["alert_id"]: a for a in alerts})


# --- CLI ----------------------------------------------------------------------

def _summary(uid: str, meals: list[dict], readings: list[dict], alerts: list[dict], misinfo: list[dict]) -> str:
    pairs = sum(1 for r in readings if r["context"] == "post_meal")
    avg_risk = sum(m["risk_score"] for m in meals) / len(meals) if meals else 0
    return (f"  {uid}: {len(meals)} meals (avg risk {avg_risk:.0f}), {len(readings)} glucose readings "
            f"({pairs} post-meal), {len(alerts)} alerts ({sum(not a['seen'] for a in alerts)} unseen), "
            f"{len(misinfo)} misinfo entries")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true", help="print the plan; write nothing")
    parser.add_argument("--clean-seed", action="store_true", help="only delete seed-tagged docs")
    parser.add_argument("--days", type=int, default=14, help="days of history (default 14)")
    parser.add_argument("--patients", nargs="*", default=list(PLANS), choices=list(PLANS))
    args = parser.parse_args()

    plans = [PLANS[u] for u in args.patients]
    now = datetime.now(timezone.utc)

    if args.clean_seed:
        removed = clean_seed([p.uid for p in plans], {"uid_aisyah"})
        print("Removed seed-tagged docs:")
        for plan in plans:
            firebase_tools.mark_changed(plan.uid, *CACHED_KINDS)
        for k, v in removed.items():
            print(f"  {k}: {v}")
        return 0

    db = load_dishes()
    print(f"{'DRY RUN — ' if args.dry_run else ''}Seeding {args.days} days of history ending {_iso(now)}")
    if not args.dry_run:
        removed = clean_seed([p.uid for p in plans], {"uid_aisyah"})
        print(f"  cleaned previous seed docs: {sum(removed.values())}")

    for plan in plans:
        if args.dry_run:
            raw = firebase_tools.fetch_patient_profile_raw(plan.uid) or {}
            profile = normalize_profile({**raw, "targets": plan.profile["targets"]})
            name, dietitian_id = (firebase_tools.fetch_user(plan.uid) or {}).get("name", plan.uid), \
                profile["dietitian_id"] or "uid_aisyah"
        else:
            profile, name, dietitian_id = merge_profile(plan)
        targets = profile["targets"]
        meals, readings = build_history(plan, db, targets, args.days, now)
        alerts = build_alerts(plan, meals, readings, name, dietitian_id, targets)
        misinfo = build_misinfo(plan, now)
        print(_summary(plan.uid, meals, readings, alerts, misinfo))
        if args.dry_run:
            sample = meals[-1] if meals else {}
            print(f"    latest meal: {sample.get('name')} @ {sample.get('timestamp')} "
                  f"risk={sample.get('risk_score')} tl={sample.get('traffic_light')}")
            continue
        write_history(plan.uid, meals, readings, alerts, misinfo, dietitian_id)
        firebase_tools.mark_changed(plan.uid, *CACHED_KINDS)

    print("Done." if not args.dry_run else "Dry run complete — nothing written.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
