"""Misinfo agent: disclaimer always last, verdict precedence, parallel evidence budget."""
import time

import pytest

from backend.agents import misinfo_agent as ma
from backend.tools.prompts import DISCLAIMER_TEXT


@pytest.mark.parametrize("text", ["", "Plain explanation.", f"Text {DISCLAIMER_TEXT} more text",
                                  f"Already ends.\n\n{DISCLAIMER_TEXT}"])
def test_disclaimer_always_ends_text(text):
    out = ma.append_disclaimer(text)
    assert out.endswith(DISCLAIMER_TEXT) and out.count(DISCLAIMER_TEXT) == 1


def test_drug_interaction_forces_harmful_with_string_meds():
    risk = ma.check_against_patient_profile(["bitter gourd"], {"medications": ["metformin", "glipizide"]})
    assert risk["has_risk"] and risk["risk_type"] == "drug_interaction"
    verdict = ma.classify_verdict("Bitter gourd cures diabetes", {}, risk)
    assert verdict["verdict"] == "harmful_for_you"


def test_drug_interaction_with_dict_meds_and_claim_text_only():
    risk = ma.check_against_patient_profile(
        [], {"medications": [{"name": "Glipizide", "dose": "5mg"}]}, claim_text="Drink peria juice daily")
    assert risk["has_risk"] and risk["risk_details"][0]["medication"] == "Glipizide"


def test_contraindication_detected():
    risk = ma.check_against_patient_profile([], {"medications": ["metformin"]},
                                            claim_text="You can stop taking metformin if you eat okra")
    assert risk["risk_type"] == "contraindication"
    risk2 = ma.check_against_patient_profile([], {}, claim_type="medication_replacement")
    assert risk2["has_risk"]


def test_allergen_risk():
    risk = ma.check_against_patient_profile(["prawn"], {"allergens": ["shellfish"]})
    assert risk["risk_type"] == "allergen"


def test_no_risk():
    assert ma.check_against_patient_profile(["oats"], {"medications": ["metformin"]})["has_risk"] is False


def test_classify_verdict_validates_llm(monkeypatch):
    monkeypatch.setattr(ma.openai_tools, "chat_json", lambda *a, **k: {"verdict": "nonsense"})
    assert ma.classify_verdict("c", {}, {"has_risk": False})["verdict"] == "mixed"
    monkeypatch.setattr(ma.openai_tools, "chat_json",
                        lambda *a, **k: {"verdict": "contradicted", "confidence": 3, "reasoning": "r"})
    v = ma.classify_verdict("c", {}, {"has_risk": False})
    assert v == {"verdict": "contradicted", "confidence": 1.0, "reasoning": "r"}


def test_extract_claim_fallback_uses_keyword_entities(monkeypatch):
    monkeypatch.setattr(ma.openai_tools, "chat_json", lambda *a, **k: None)
    out = ma.extract_claim("Is bitter gourd juice better than metformin?")
    assert "bitter gourd" in out["entities"] and "metformin" in out["entities"]


def test_evidence_runs_in_parallel_within_budget(monkeypatch):
    def slow(_q):
        time.sleep(0.4)
        return [{"title": "t", "url": f"https://pubmed.ncbi.nlm.nih.gov/{time.time_ns()}", "content": "c", "score": 0.5}]

    def stuck(_q):
        time.sleep(3)
        return []

    monkeypatch.setattr(ma, "_SEARCHES", {"pubmed": slow, "cochrane": slow, "moh": slow, "who": slow,
                                          "associations": stuck})
    started = time.perf_counter()
    ev = ma._gather_evidence_parallel("claim", budget_s=1.0)
    elapsed = time.perf_counter() - started
    assert elapsed < 1.5  # 4×0.4s serially would be 1.6s; the stuck search is abandoned
    assert all(len(ev[k]) == 1 for k in ("pubmed", "cochrane", "moh", "who"))
    assert ev["associations"] == []


def test_flatten_evidence_dedupes_and_excludes():
    ev = {"pubmed": [{"url": "https://a.org/1", "title": "A", "score": 0.9}],
          "who": [{"url": "https://a.org/1", "title": "dup"}, {"url": "https://facebook.com/x"}]}
    flat = ma._flatten_evidence(ev)
    assert [s["url"] for s in flat] == ["https://a.org/1"]


def test_url_guard_blocks_private_hosts():
    assert ma._is_public_http_url("http://127.0.0.1/admin") is False
    assert ma._is_public_http_url("file:///etc/passwd") is False


def _wire_llm(monkeypatch, entities, claim="Bitter gourd cures diabetes"):
    def fake_chat_json(system, user, **k):
        if "Extract and return STRICT JSON" in user:
            return {"claim": claim, "claim_type": "dietary", "entities": entities}
        return {"verdict": "supported", "confidence": 0.8, "reasoning": "r"}

    monkeypatch.setattr(ma.openai_tools, "chat_json", fake_chat_json)
    monkeypatch.setattr(ma.openai_tools, "chat_completion", lambda *a, **k: "Plain explanation.")
    monkeypatch.setattr(ma, "_SEARCHES", {k: (lambda q: []) for k in ma._SEARCHES})


def test_node_end_to_end_harmful_and_logged(monkeypatch, demo_db):
    _wire_llm(monkeypatch, ["bitter gourd"])
    out = ma.node({"event_type": "misinformation_query", "patient_id": "uid_rahman",
                   "raw_query": "bitter gourd juice cures diabetes", "session_id": "s1"})
    assert out["verdict"] == "harmful_for_you"
    assert out["verdict_explanation"].endswith(DISCLAIMER_TEXT)
    assert out["claim"] == "Bitter gourd cures diabetes"
    assert out["query_id"] and out["logged_for_dietitian"] is True
    logged = demo_db.fs.get(f"patients/uid_rahman/misinfo_log/{out['query_id']}")
    assert logged["verdict"] == "harmful_for_you" and logged["query_id"] == out["query_id"]


def test_node_log_failure_keeps_verdict(monkeypatch, demo_db):
    _wire_llm(monkeypatch, ["oats"], claim="Oats help lower blood sugar")

    def boom(*a, **k):
        raise RuntimeError("firestore down")
    monkeypatch.setattr(ma.firebase_tools, "write_misinfo_log", boom)
    out = ma.node({"event_type": "misinformation_query", "patient_id": "uid_rahman", "raw_query": "oats help"})
    assert out["verdict"] == "supported" and out["logged_for_dietitian"] is False and out["query_id"] == ""
    assert out["verdict_explanation"].endswith(DISCLAIMER_TEXT)


def test_node_empty_query_has_disclaimer():
    out = ma.node({"event_type": "misinformation_query", "raw_query": "   "})
    assert out["verdict"] == "error" and out["verdict_explanation"].endswith(DISCLAIMER_TEXT)
