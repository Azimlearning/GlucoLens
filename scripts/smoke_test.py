"""
Live end-to-end smoke test of every API endpoint, for both demo roles.

Signs the demo users in through the Firebase Auth REST API (web API key read from
frontend/.env.local, never printed), then exercises the whole contract against a running
backend: a real meal photo upload (dry run), confirm, get, glucose entry, misinfo check,
weekly report + PDF download, dashboard, alerts, caseload, patient detail/overview,
misinfo "discussed", meeting plan, access-control negatives, and finally deletes the meal.

By default it also removes the other records it created (glucose reading, alerts, misinfo
entry and their RTDB feed entries) through the Admin SDK; pass --keep to leave them.

This calls OpenAI and Tavily for real (a few cents per run).

Usage (backend already running):
    .venv/Scripts/python -m uvicorn backend.main:app --port 8011
    .venv/Scripts/python scripts/smoke_test.py --base-url http://127.0.0.1:8011
"""
from __future__ import annotations

import argparse
import base64
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]

API = "/api/v1"
PATIENT = ("rahman@demo.com", "demo123", "uid_rahman")
DIETITIAN = ("aisyah@demo.com", "demo123", "uid_aisyah")
OTHER_PATIENT = "uid_meiling"
DEFAULT_IMAGE = ROOT / "docs" / "Test_pictures" / "roti canai.jfif"
SIGN_IN_URL = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={key}"


def _web_api_key() -> str:
    env = ROOT / "frontend" / ".env.local"
    for line in env.read_text(encoding="utf-8").splitlines():
        if line.startswith("NEXT_PUBLIC_FIREBASE_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("NEXT_PUBLIC_FIREBASE_API_KEY not found in frontend/.env.local")


def sign_in(email: str, password: str, key: str) -> str:
    r = httpx.post(SIGN_IN_URL.format(key=key), timeout=20,
                   json={"email": email, "password": password, "returnSecureToken": True})
    if r.status_code != 200:
        raise SystemExit(f"Sign-in failed for {email}: HTTP {r.status_code}")
    return r.json()["idToken"]


@dataclass
class Result:
    name: str
    ok: bool
    status: int
    ms: int
    detail: str = ""


@dataclass
class Smoke:
    client: httpx.Client
    tokens: dict[str, str]
    results: list[Result] = field(default_factory=list)
    created: dict[str, Any] = field(default_factory=dict)

    def call(self, name: str, method: str, path: str, *, as_: str, expect: int = 200,
             check: Optional[Callable[[httpx.Response], str]] = None, **kwargs) -> Optional[httpx.Response]:
        headers = {"Authorization": f"Bearer {self.tokens[as_]}"} if as_ else {}
        started = time.perf_counter()
        try:
            r = self.client.request(method, path, headers=headers, **kwargs)
        except httpx.HTTPError as e:
            self.results.append(Result(name, False, 0, int((time.perf_counter() - started) * 1000), str(e)))
            return None
        ms = int((time.perf_counter() - started) * 1000)
        detail, ok = "", r.status_code == expect
        if ok and r.headers.get("content-type", "").startswith("application/json"):
            try:
                _assert_no_leaks(r)
            except AssertionError as e:
                ok, detail = False, str(e)
        if ok and check:
            try:
                detail = check(r) or ""
            except AssertionError as e:
                ok, detail = False, f"check failed: {e}"
            except Exception as e:  # noqa: BLE001
                ok, detail = False, f"check error: {type(e).__name__}: {e}"
        elif not ok:
            detail = r.text[:200]
        self.results.append(Result(name, ok, r.status_code, ms, detail))
        return r


LEAK_MARKERS = ("sk-", "Error code:", "Traceback", "api_key", "Incorrect API key")


def _assert_no_leaks(r: httpx.Response) -> None:
    assert not any(m in r.text for m in LEAK_MARKERS), "raw SDK/exception text leaked into the response"


def _trace(body: dict) -> str:
    return " ".join(f"{t['agent']}:{t['status']}" for t in body.get("agent_trace") or [])


def run(smoke: Smoke, image: Path) -> None:
    p, d = "patient", "dietitian"
    pid = PATIENT[2]

    smoke.call("GET /health", "GET", "/health", as_="",
               check=lambda r: f"v{r.json()['version']}")
    smoke.call("401 without token", "GET", f"{API}/alerts/recent", as_="", expect=401)

    # --- meal: dry-run upload → confirm → get ---
    img_b64 = base64.b64encode(image.read_bytes()).decode()

    def check_upload(r: httpx.Response) -> str:
        b = r.json()
        assert b["meal_items"], "no meal items recognised"
        assert b["alerts"] == [], "dry run must not create alerts"
        assert b["meal_id"] == "", "dry run must not save a meal"
        assert any(t["agent"] == "alert" and t["status"] == "skipped" for t in b["agent_trace"])
        smoke.created["analysis"] = b
        return f"{[i.get('name') for i in b['meal_items']]} risk={b['risk_score']} [{_trace(b)}]"

    smoke.call("POST /meals/upload (dry run)", "POST", f"{API}/meals/upload", as_=p, check=check_upload,
               json={"image_base64": img_b64, "meal_type": "breakfast", "dry_run": True})

    analysis = smoke.created.get("analysis") or {}

    def check_confirm(r: httpx.Response) -> str:
        b = r.json()
        smoke.created["meal_id"] = b["meal_id"]
        smoke.created["alert_ids"] = [a["alert_id"] for a in b["alerts"]]
        assert all(a.get("meal_id") == b["meal_id"] for a in b["alerts"]), "alerts not linked to meal"
        return f"meal_id={b['meal_id'][:8]} alerts={len(b['alerts'])} [{_trace(b)}]"

    smoke.call("POST /meals/confirm", "POST", f"{API}/meals/confirm", as_=p, check=check_confirm, json={
        "meal_name": ", ".join(i.get("name", "") for i in analysis.get("meal_items", [])[:3]) or "Smoke test meal",
        "meal_type": "breakfast",
        "nutrition_totals": analysis.get("nutrition_totals") or {"carbs_g": 80, "glycemic_load": 40},
        "meal_items": analysis.get("meal_items") or [],
        "traffic_light": analysis.get("traffic_light") or {},
        "risk_score": analysis.get("risk_score") or 0,
        "risk_breakdown": analysis.get("risk_breakdown") or {},
        "recommendations": analysis.get("recommendations") or [],
        "drug_interactions": analysis.get("drug_interactions") or [],
    })
    meal_id = smoke.created.get("meal_id", "missing")
    smoke.call("GET /meals/{id}", "GET", f"{API}/meals/{meal_id}", as_=p,
               check=lambda r: f"name={r.json()['meal']['name']}")
    smoke.call("GET /meals/{missing} → 404", "GET", f"{API}/meals/does-not-exist", as_=p, expect=404)

    # --- glucose ---
    def check_glucose(r: httpx.Response) -> str:
        b = r.json()
        smoke.created["reading_id"] = b["reading_id"]
        smoke.created.setdefault("alert_ids", []).extend(a["alert_id"] for a in b["alerts"])
        return f"reading={b['reading_id'][:8]} insights={len(b['glucose_insights'])} alerts={len(b['alerts'])} [{_trace(b)}]"

    smoke.call("POST /glucose/entry", "POST", f"{API}/glucose/entry", as_=p, check=check_glucose,
               json={"glucose_value": 12.4, "context": "post_meal"})
    smoke.call("POST /glucose/entry invalid → 422", "POST", f"{API}/glucose/entry", as_=p, expect=422,
               json={"glucose_value": 50})

    # --- misinfo ---
    def check_misinfo(r: httpx.Response) -> str:
        b = r.json()
        smoke.created["query_id"] = b["query_id"]
        assert b["verdict_explanation"].rstrip().endswith(b["disclaimer"].rstrip()), "disclaimer missing"
        return f"verdict={b['verdict']} query_id={b['query_id'][:8]} sources={len(b['evidence_sources'])} [{_trace(b)}]"

    smoke.call("POST /misinfo/check", "POST", f"{API}/misinfo/check", as_=p, check=check_misinfo,
               json={"raw_query": "Can drinking bitter gourd juice every day replace my diabetes medicine?"})

    # --- reports ---
    smoke.call("POST /reports/weekly", "POST", f"{API}/reports/weekly", as_=p,
               check=lambda r: f"pdf_url={'yes' if r.json()['pdf_url'] else 'empty'} [{_trace(r.json())}]")
    pdf_check = lambda r: (  # noqa: E731
        f"{len(r.content)} bytes" if r.content[:4] == b"%PDF" else (_ for _ in ()).throw(AssertionError("not a PDF")))
    smoke.call("GET /reports/download", "GET", f"{API}/reports/download", as_=p, check=pdf_check)
    smoke.call("GET /reports/download/{pid} (dietitian)", "GET", f"{API}/reports/download/{pid}", as_=d, check=pdf_check)
    smoke.call("POST /reports/weekly/{pid} (dietitian)", "POST", f"{API}/reports/weekly/{pid}", as_=d,
               check=lambda r: f"success={r.json()['success']}")

    # --- dashboard ---
    smoke.call("GET /dashboard (patient)", "GET", f"{API}/dashboard/", as_=p,
               check=lambda r: f"view={r.json()['view_role']} cached={r.json()['cached']} [{_trace(r.json())}]")
    smoke.call("GET /dashboard (dietitian)", "GET", f"{API}/dashboard/", as_=d,
               check=lambda r: f"view={r.json()['view_role']} caseload={len(r.json()['dashboard_payload'].get('caseload', []))}")
    def check_patient_view(r: httpx.Response) -> str:
        assert r.json()["view_role"] == "patient", "dietitian should get the patient's view"
        return f"view={r.json()['view_role']}"

    smoke.call("GET /dashboard?patient_id (dietitian)", "GET", f"{API}/dashboard/?patient_id={pid}", as_=d,
               check=check_patient_view)
    smoke.call("GET /dashboard?patient_id other → 403", "GET", f"{API}/dashboard/?patient_id={OTHER_PATIENT}",
               as_=p, expect=403)

    # --- alerts ---
    smoke.call("GET /alerts/recent", "GET", f"{API}/alerts/recent?limit=5", as_=p,
               check=lambda r: f"{len(r.json()['alerts'])} alerts")
    alert_ids = smoke.created.get("alert_ids") or ["none"]
    smoke.call("POST /alerts/seen (patient)", "POST", f"{API}/alerts/seen", as_=p, json={"alert_ids": alert_ids},
               check=lambda r: f"updated={r.json()['updated']} feed={r.json()['feed_updated']}")
    smoke.call("POST /alerts/seen (dietitian)", "POST", f"{API}/alerts/seen", as_=d, json={"alert_ids": alert_ids},
               check=lambda r: f"updated={r.json()['updated']} feed={r.json()['feed_updated']}")

    # --- patients (dietitian) ---
    def check_caseload(r: httpx.Response) -> str:
        c = r.json()["caseload"]
        assert any(x["patient_id"] == pid for x in c), "patient missing from caseload"
        return ", ".join(f"{x['name']}({x['risk_band']},{x['weekly_risk_score']})" for x in c)

    smoke.call("GET /patients (dietitian)", "GET", f"{API}/patients", as_=d, check=check_caseload)
    smoke.call("GET /patients (patient) → 403", "GET", f"{API}/patients", as_=p, expect=403)
    smoke.call("GET /patients/{pid}", "GET", f"{API}/patients/{pid}", as_=d,
               check=lambda r: f"{r.json()['user']['name']} hba1c={r.json()['profile']['hba1c']}")
    smoke.call("GET /patients/{pid}/overview", "GET", f"{API}/patients/{pid}/overview", as_=d,
               check=lambda r: f"meals={len(r.json()['meals'])} stats={r.json()['stats']}")
    smoke.call("GET /patients/{other} (patient) → 403", "GET", f"{API}/patients/{OTHER_PATIENT}", as_=p, expect=403)
    smoke.call("GET /patients/{pid}/meals (dietitian)", "GET", f"{API}/patients/{pid}/meals?days=90&limit=200", as_=d,
               check=lambda r: f"{len(r.json()['meals'])} meals, newest {r.json()['meals'][0]['timestamp'] if r.json()['meals'] else '-'}")
    smoke.call("GET /patients/{pid}/meals (patient self)", "GET", f"{API}/patients/{pid}/meals?days=7", as_=p,
               check=lambda r: f"{len(r.json()['meals'])} meals")
    smoke.call("GET /patients/{pid}/glucose", "GET", f"{API}/patients/{pid}/glucose?days=30", as_=d,
               check=lambda r: f"{len(r.json()['glucose'])} readings")
    smoke.call("GET /patients/{pid}/alerts", "GET", f"{API}/patients/{pid}/alerts?limit=50", as_=p,
               check=lambda r: f"{len(r.json()['alerts'])} alerts, {r.json()['unseen']} unseen")
    smoke.call("GET /patients/{other}/meals (patient) → 403", "GET", f"{API}/patients/{OTHER_PATIENT}/meals",
               as_=p, expect=403)
    smoke.call("GET /alerts/recent (dietitian)", "GET", f"{API}/alerts/recent?limit=10", as_=d,
               check=lambda r: f"{len(r.json()['alerts'])} alerts, {r.json()['unseen']} unseen")
    if smoke.created.get("query_id"):
        smoke.call("POST /patients/{pid}/misinfo/{q}/discussed", "POST",
                   f"{API}/patients/{pid}/misinfo/{smoke.created['query_id']}/discussed", as_=d,
                   check=lambda r: f"discussed={r.json()['discussed']}")

    # --- scheduling ---
    smoke.call("POST /scheduling/meeting-plan/{pid} (dietitian)", "POST", f"{API}/scheduling/meeting-plan/{pid}",
               as_=d, check=lambda r: f"keys={sorted(r.json()['meeting_plan'])[:5]} [{_trace(r.json())}]")
    smoke.call("POST /scheduling/meeting-plan/{pid} (patient self)", "POST", f"{API}/scheduling/meeting-plan/{pid}",
               as_=p, check=lambda r: f"success={r.json()['success']}")

    # --- cleanup via API ---
    smoke.call("DELETE /meals/{id}", "DELETE", f"{API}/meals/{meal_id}", as_=p, expect=204)
    smoke.call("DELETE /meals/{id} again → 404", "DELETE", f"{API}/meals/{meal_id}", as_=p, expect=404)


def cleanup_admin(created: dict) -> list[str]:
    """Remove the glucose reading, alerts and misinfo entry this run created (Admin SDK)."""
    from backend.tools import firebase_tools

    pid, did = PATIENT[2], DIETITIAN[2]
    removed: list[str] = []
    if created.get("reading_id"):
        firebase_tools.delete_patient_doc(pid, "glucose", created["reading_id"]) and removed.append("glucose")
    if created.get("query_id"):
        firebase_tools.delete_patient_doc(pid, "misinfo_log", created["query_id"]) and removed.append("misinfo")
    for aid in created.get("alert_ids") or []:
        if firebase_tools.delete_patient_doc(pid, "alerts", aid):
            removed.append("alert")
        for channel in (pid, did):
            firebase_tools.rtdb_ref(f"/dashboard/{channel}/alerts/{aid}").delete()
    return removed


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default="http://127.0.0.1:8011")
    parser.add_argument("--image", type=Path, default=DEFAULT_IMAGE)
    parser.add_argument("--keep", action="store_true", help="keep the glucose/alert/misinfo records created")
    args = parser.parse_args()

    key = _web_api_key()
    tokens = {"patient": sign_in(PATIENT[0], PATIENT[1], key),
              "dietitian": sign_in(DIETITIAN[0], DIETITIAN[1], key)}
    with httpx.Client(base_url=args.base_url, timeout=120) as client:
        smoke = Smoke(client, tokens)
        run(smoke, args.image)

    width = max(len(r.name) for r in smoke.results)
    for r in smoke.results:
        print(f"{'PASS' if r.ok else 'FAIL'}  {r.name:<{width}}  {r.status:>3}  {r.ms:>6} ms  {r.detail}")
    failed = [r for r in smoke.results if not r.ok]
    print(f"\n{len(smoke.results) - len(failed)}/{len(smoke.results)} passed")

    if not args.keep:
        removed = cleanup_admin(smoke.created)
        print(f"Cleanup: removed {len(removed)} records ({', '.join(sorted(set(removed))) or 'none'})")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
