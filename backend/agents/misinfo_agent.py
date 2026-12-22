"""
Agent 8 — Misinformation Debunker

Job: Verify a health claim (or shared URL) against authoritative medical evidence,
     classify a verdict, and explain it in plain language. Patient-specific drug-food
     or clinical risks ALWAYS force a "harmful_for_you" verdict regardless of evidence.
     Every explanation ALWAYS ends with the disclaimer (append_disclaimer).

Inputs from state:
  - event_type == "misinformation_query"
  - raw_query: str
  - patient_id

Outputs to state:
  - claim: str
  - query_id: str                   ("" if the log write failed)
  - verdict: str                    supported | mixed | contradicted | harmful_for_you | error
  - verdict_explanation: str        ends with DISCLAIMER_TEXT
  - disclaimer: str
  - evidence_sources: list[dict]    {title, url, snippet, source, tier, score}
  - logged_for_dietitian: bool
  - patient_risk: dict              {has_risk, risk_type, risk_details[]}
  - verdict_confidence: float
"""
from __future__ import annotations

import ipaddress
import re
import socket
from concurrent.futures import Future, ThreadPoolExecutor, wait
from typing import Any, Callable, Optional
from urllib.parse import urlparse
from uuid import uuid4

import httpx
from bs4 import BeautifulSoup

from backend.models.state import GlucoLensState
from backend.tools import firebase_tools, openai_tools, tavily_tools
from backend.tools.drug_food_interactions import (
    DRUG_CLASSES,
    DRUG_FOOD_INTERACTIONS,
    FOOD_ALIASES,
    find_allergens,
    find_interactions,
)
from backend.tools.normalize import extract_urls, med_names, normalize_food_name, now_iso, to_float
from backend.tools.prompts import (
    CLAIM_EXTRACTION_PROMPT,
    DISCLAIMER_TEXT,
    EXPLANATION_PROMPT,
    JSON_ONLY_SYSTEM,
    VERDICT_CLASSIFICATION_PROMPT,
)
from backend.utils.cache import patient_profile_cache
from backend.utils.logging import agent_logger

log = agent_logger("misinfo")


# === Constants ===

URL_FETCH_TIMEOUT_S = 5
URL_FETCH_MAX_CHARS = 4000
URL_FETCH_MAX_BYTES = 2_000_000
EVIDENCE_BUDGET_S = 10.0        # hard wall-clock budget for ALL evidence searches together
SEARCH_TIMEOUT_S = 8.0          # Tavily-side timeout per search
MAX_QUERY_CHARS = 2000

VALID_VERDICTS = ("supported", "mixed", "contradicted", "harmful_for_you")

# Authoritative sources, by tier
PUBMED_DOMAINS       = ["pubmed.ncbi.nlm.nih.gov", "ncbi.nlm.nih.gov"]
COCHRANE_DOMAINS     = ["cochranelibrary.com", "cochrane.org"]
MOH_DOMAINS          = ["moh.gov.my", "myhealth.gov.my"]
WHO_DOMAINS          = ["who.int"]
ASSOCIATION_DOMAINS  = [
    "diabetes.org",                # ADA
    "idf.org",                     # International Diabetes Federation
    "diabetesmalaysia.com.my",     # Persatuan Diabetes Malaysia
    "easd.org",                    # European Assoc for Study of Diabetes
]

# Junk sources we never want as evidence
EXCLUDED_DOMAINS = [
    "facebook.com", "twitter.com", "x.com",
    "tiktok.com", "instagram.com",
    "reddit.com", "quora.com",
    "naturalnews.com", "mercola.com",
]

# "Stop / replace your medication" style advice — always a patient-specific risk.
_MED_WORDS = (r"(medication|medicine|meds|ubat|drugs?|insulin|metformin|glipizide|gliclazide|"
              r"glibenclamide|glimepiride|sitagliptin|empagliflozin|dapagliflozin|prescription)")
_CONTRAINDICATION_RE = re.compile(
    rf"\b(stop(ping)?|quit(ting)?|discontinu\w*|replac\w*|skip(ping)?|no longer need|"
    rf"don'?t need|do not need|throw away|berhenti|ganti)\b[^.]{{0,40}}\b{_MED_WORDS}\b"
    rf"|\binstead of (your )?{_MED_WORDS}\b|\b{_MED_WORDS}\b[^.]{{0,25}}\b(is|are) (not needed|unnecessary)\b",
    re.IGNORECASE,
)

_POOL = ThreadPoolExecutor(max_workers=8, thread_name_prefix="misinfo")


# === Tools ===

def _heuristic_entities(text: str) -> list[str]:
    """Known foods/supplements/drugs mentioned in `text` (used to backstop the LLM)."""
    padded = f"_{normalize_food_name(text)}_"
    found: list[str] = []
    for key, aliases in FOOD_ALIASES.items():
        for a in aliases:
            if f"_{a}_" in padded and a.replace("_", " ") not in found:
                found.append(a.replace("_", " "))
    for drug in list(DRUG_FOOD_INTERACTIONS) + list(DRUG_CLASSES):
        if f"_{drug}_" in padded and drug not in found:
            found.append(drug.replace("_", " "))
    return found


def _clean_entities(value: Any) -> list[str]:
    out: list[str] = []
    for e in value if isinstance(value, list) else []:
        s = str(e or "").strip().lower()
        if s and s not in out:
            out.append(s[:60])
    return out[:15]


def extract_claim(raw_input: str) -> dict:
    """Structured claim from raw user input (may include a URL / article text).
    LLM with one strict retry; entities are backstopped by a keyword scan."""
    fallback = {
        "claim": " ".join(raw_input.split())[:200],
        "claim_type": "other",
        "entities": _heuristic_entities(raw_input),
        "urls_present": bool(extract_urls(raw_input)),
    }
    prompt = CLAIM_EXTRACTION_PROMPT.format(input=raw_input[:MAX_QUERY_CHARS + 2200])
    result = openai_tools.json_with_retry(
        lambda system: openai_tools.chat_json(system, prompt, fallback=None),
        JSON_ONLY_SYSTEM,
        validate=lambda r: isinstance(r, dict) and isinstance(r.get("claim"), str) and bool(r["claim"].strip()),
        label="misinfo_claim",
    )
    if not isinstance(result, dict):
        return fallback
    entities = _clean_entities(result.get("entities"))
    for e in fallback["entities"]:
        if e not in entities:
            entities.append(e)
    claim_type = str(result.get("claim_type") or "other")
    if claim_type not in ("dietary", "supplement", "medication_replacement", "exercise", "other"):
        claim_type = "other"
    return {
        "claim": str(result["claim"]).strip()[:400],
        "claim_type": claim_type,
        "entities": entities,
        "urls_present": fallback["urls_present"],
    }


def _is_public_http_url(url: str) -> bool:
    """SSRF guard: only http(s) URLs whose host resolves to public IPs."""
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return False
        infos = socket.getaddrinfo(parsed.hostname, None)
        for info in infos:
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                return False
        return bool(infos)
    except (ValueError, OSError):
        return False


def fetch_url_content(url: str) -> str:
    """Fetch a public URL and return cleaned text (capped at URL_FETCH_MAX_CHARS)."""
    if not _is_public_http_url(url):
        log.warning("url_fetch_blocked")
        return ""
    try:
        with httpx.Client(
            timeout=URL_FETCH_TIMEOUT_S,
            follow_redirects=True,
            max_redirects=3,
            headers={"User-Agent": "GlucoLens/1.0 (clinical-decision-support)"},
        ) as client:
            r = client.get(url)
            r.raise_for_status()
            if not _is_public_http_url(str(r.url)):  # redirect target re-check
                return ""
            body = r.text[:URL_FETCH_MAX_BYTES]
        soup = BeautifulSoup(body, "html.parser")
        for tag in soup(["script", "style", "noscript", "nav", "footer", "header", "aside", "form"]):
            tag.decompose()
        text = " ".join(soup.get_text(separator=" ").split())
        return text[:URL_FETCH_MAX_CHARS]
    except Exception as e:  # noqa: BLE001
        log.warning("url_fetch_failed", error_type=type(e).__name__)
        return ""


def search_pubmed(query: str) -> list[dict]:
    return tavily_tools.tavily_search(
        query=f"{query} type 2 diabetes", depth="advanced", max_results=3,
        include_domains=PUBMED_DOMAINS, timeout_s=SEARCH_TIMEOUT_S,
    )


def search_cochrane(query: str) -> list[dict]:
    return tavily_tools.tavily_search(
        query=query, depth="basic", max_results=2,
        include_domains=COCHRANE_DOMAINS, timeout_s=SEARCH_TIMEOUT_S,
    )


def search_moh_guidelines(query: str) -> list[dict]:
    return tavily_tools.tavily_search(
        query=f"{query} MOH Malaysia diabetes guideline",
        depth="basic", max_results=2,
        include_domains=MOH_DOMAINS, timeout_s=SEARCH_TIMEOUT_S,
    )


def search_who_guidelines(query: str) -> list[dict]:
    return tavily_tools.tavily_search(
        query=f"{query} WHO diabetes guideline",
        depth="basic", max_results=2,
        include_domains=WHO_DOMAINS, timeout_s=SEARCH_TIMEOUT_S,
    )


def search_diabetes_associations(query: str) -> list[dict]:
    return tavily_tools.tavily_search(
        query=f"{query} diabetes type 2 evidence",
        depth="basic", max_results=3,
        include_domains=ASSOCIATION_DOMAINS, timeout_s=SEARCH_TIMEOUT_S,
    )


def check_against_patient_profile(claim_entities: list[str], profile: dict,
                                  claim_text: str = "", claim_type: str = "") -> dict:
    """Check whether the claim triggers a patient-specific risk.

    Looks at the extracted entities AND the claim text, against the patient's medications
    (canonical {name, dose} dicts or legacy strings; drug-class fallback), allergens, and
    "stop/replace your medication" advice.

    Returns:
        {"has_risk": bool, "risk_type": "drug_interaction"|"contraindication"|"allergen"|"",
         "risk_details": [{kind, entity, medication?, severity, note}]}
    """
    profile = profile or {}
    texts = [e for e in (claim_entities or []) if e] + ([claim_text] if claim_text else [])
    risks: list[dict] = []

    # 1. Drug-food interactions against the patient's medications.
    for hit in find_interactions(profile.get("medications") or [], texts):
        risks.append({
            "kind": "drug_interaction",
            "entity": hit["food"].replace("_", " "),
            "medication": hit["medication"],
            "severity": hit["severity"],
            "note": hit["note"],
        })

    # 2. Allergens.
    for hit in find_allergens(profile.get("allergens") or [], texts):
        risks.append({
            "kind": "allergen",
            "entity": hit["matched"],
            "severity": "high",
            "note": f"You have a recorded {hit['allergen']} allergy.",
        })

    # 3. Advice to stop / replace prescribed therapy.
    if claim_type == "medication_replacement" or (claim_text and _CONTRAINDICATION_RE.search(claim_text)):
        meds = med_names(profile.get("medications"))
        risks.append({
            "kind": "contraindication",
            "entity": "stopping or replacing medication",
            "severity": "high",
            "note": ("Stopping or replacing prescribed diabetes medication"
                     + (f" ({', '.join(meds)})" if meds else "")
                     + " without your doctor can cause dangerously high blood sugar."),
        })

    if not risks:
        return {"has_risk": False, "risk_type": "", "risk_details": []}

    kinds = {r["kind"] for r in risks}
    primary = next(k for k in ("drug_interaction", "contraindication", "allergen") if k in kinds)
    return {"has_risk": True, "risk_type": primary, "risk_details": risks}


def classify_verdict(claim: str, evidence: dict, patient_risk: dict) -> dict:
    """Classify the verdict given evidence + patient risk.

    Patient-specific risk ALWAYS overrides evidence — the claim becomes
    'harmful_for_you' regardless of how supported it may be in general.
    """
    if patient_risk.get("has_risk"):
        return {
            "verdict":    "harmful_for_you",
            "confidence": 0.95,
            "reasoning":  f"Patient-specific {patient_risk.get('risk_type') or 'risk'} detected.",
        }

    def _join(items: list[dict]) -> str:
        if not items:
            return "no results"
        return "; ".join(f"{i.get('title', '')}: {(i.get('content') or '')[:200]}" for i in items[:3])

    fallback = {"verdict": "mixed", "confidence": 0.3, "reasoning": "Insufficient evidence."}
    prompt = VERDICT_CLASSIFICATION_PROMPT.format(
        claim=claim,
        pubmed=_join(evidence.get("pubmed", [])),
        cochrane=_join(evidence.get("cochrane", [])),
        moh=_join(evidence.get("moh", [])),
        who=_join(evidence.get("who", [])),
        associations=_join(evidence.get("associations", [])),
        patient_risks="none",
    )
    result = openai_tools.json_with_retry(
        lambda system: openai_tools.chat_json(system, prompt, fallback=None),
        JSON_ONLY_SYSTEM,
        validate=lambda r: isinstance(r, dict) and r.get("verdict") in VALID_VERDICTS,
        fallback=fallback,
        label="misinfo_verdict",
    )
    if not isinstance(result, dict) or result.get("verdict") not in VALID_VERDICTS:
        return fallback
    return {
        "verdict": result["verdict"],
        "confidence": round(min(1.0, max(0.0, to_float(result.get("confidence"), 0.5))), 2),
        "reasoning": str(result.get("reasoning") or "")[:300],
    }


def _risk_summary(patient_risk: dict) -> str:
    if not patient_risk.get("has_risk"):
        return "none"
    parts: list[str] = []
    for r in patient_risk.get("risk_details", [])[:3]:
        if r["kind"] == "drug_interaction":
            entity = str(r.get("entity") or "This food")
            entity = entity[:1].upper() + entity[1:]
            note = str(r.get("note") or "").rstrip(".")
            parts.append(f"{entity} interacts with your {r.get('medication', 'medication')}: {note}.")
        else:
            parts.append(r["note"])
    return " ".join(parts) or "none"


def generate_explanation(claim: str, verdict: str, top_evidence: list[dict],
                         patient_risk: dict, age: Any = None) -> str:
    """Plain-language 3-5 sentence explanation (no disclaimer — appended separately)."""
    risk_summary = _risk_summary(patient_risk)
    if patient_risk.get("has_risk"):
        fallback = (f"This may not be safe for you. {risk_summary} "
                    "Please talk to your dietitian or doctor before trying it.")
    else:
        fallback = (
            "We weren't able to fully verify this claim against authoritative sources. "
            "Please discuss it with your dietitian or doctor before changing your routine."
        )

    snippets = "\n".join(
        f"- {e.get('title', '?')}: {(e.get('snippet') or e.get('content') or '')[:250]}"
        for e in (top_evidence or [])[:3]
    ) or "(no high-quality evidence retrieved)"

    try:
        text = openai_tools.chat_completion(
            system="You write plain-language clinical explanations for patients. Plain text only.",
            user=EXPLANATION_PROMPT.format(
                verdict=verdict,
                claim=claim,
                top_evidence=snippets,
                patient_risk=risk_summary,
                age=age or "middle-aged",
            ),
            max_tokens=400,
        )
        text = (text or "").strip().strip('"').strip("`").strip()
        return text if text else fallback
    except Exception:  # noqa: BLE001
        log.exception("explanation_generation_failed")
        return fallback


def append_disclaimer(explanation: str) -> str:
    """Always append the MOH-compliant disclaimer. Never omit. The result always ENDS with it."""
    text = (explanation or "").rstrip()
    if text.endswith(DISCLAIMER_TEXT):
        return text
    text = text.replace(DISCLAIMER_TEXT, "").rstrip()
    return f"{text}\n\n{DISCLAIMER_TEXT}" if text else DISCLAIMER_TEXT


def log_query_for_dietitian(patient_id: str, payload: dict) -> str:
    """Persist the query so the dietitian sees it in their misinfo feed. Returns the query_id."""
    query_id = uuid4().hex
    firebase_tools.write_misinfo_log(
        patient_id, query_id, {**payload, "id": query_id, "query_id": query_id})
    return query_id


# === Internal helpers ===

_SEARCHES: dict[str, Callable[[str], list[dict]]] = {
    "pubmed":       search_pubmed,
    "cochrane":     search_cochrane,
    "moh":          search_moh_guidelines,
    "who":          search_who_guidelines,
    "associations": search_diabetes_associations,
}


def _gather_evidence_parallel(claim: str, budget_s: float = EVIDENCE_BUDGET_S) -> dict[str, list[dict]]:
    """Fire all evidence searches in parallel; return whatever finished within `budget_s`.

    Uses a shared pool and never blocks on stragglers (a `with ThreadPoolExecutor` block
    would wait for every thread on exit, defeating the timeout).
    """
    futures: dict[Future, str] = {_POOL.submit(fn, claim): key for key, fn in _SEARCHES.items()}
    done, not_done = wait(futures, timeout=budget_s)
    results: dict[str, list[dict]] = {k: [] for k in _SEARCHES}
    for f in done:
        try:
            results[futures[f]] = f.result() or []
        except Exception as e:  # noqa: BLE001
            log.warning("evidence_search_failed", source=futures[f], error=str(e)[:200])
    for f in not_done:
        f.cancel()
        log.warning("evidence_search_timeout", source=futures[f])
    return results


def _flatten_evidence(evidence: dict[str, list[dict]]) -> list[dict]:
    """Flatten evidence into one de-duplicated sources list with tier labels."""
    tier_rank = {"pubmed": 1, "cochrane": 1, "moh": 2, "who": 2, "associations": 3}
    flat: list[dict] = []
    seen_urls: set[str] = set()
    for source, items in evidence.items():
        for r in items:
            url = r.get("url", "") or ""
            if not url or url in seen_urls or any(bad in url for bad in EXCLUDED_DOMAINS):
                continue
            seen_urls.add(url)
            flat.append({
                "title":   r.get("title", "") or url,
                "url":     url,
                "snippet": (r.get("content", "") or "")[:300],
                "source":  source,
                "tier":    tier_rank.get(source, 4),
                "score":   round(to_float(r.get("score")), 3),
            })
    flat.sort(key=lambda x: (x["tier"], -x["score"]))
    return flat[:8]


def _fetch_profile(patient_id: str) -> dict:
    if not patient_id:
        return {}
    cached = patient_profile_cache.get(patient_id)
    if cached:
        return cached
    profile = firebase_tools.fetch_patient_profile(patient_id) or {}
    if profile:
        patient_profile_cache.set(patient_id, profile)
    return profile


def _result(claim: str, query_id: str, verdict: str, explanation: str, sources: list[dict],
            logged: bool, patient_risk: Optional[dict] = None, confidence: float = 0.0) -> dict:
    return {
        "claim": claim,
        "query_id": query_id,
        "verdict": verdict,
        "verdict_explanation": append_disclaimer(explanation),
        "disclaimer": DISCLAIMER_TEXT,
        "evidence_sources": sources,
        "logged_for_dietitian": logged,
        "patient_risk": patient_risk or {"has_risk": False, "risk_type": "", "risk_details": []},
        "verdict_confidence": confidence,
    }


# === Node entry ===

def node(state: GlucoLensState) -> dict:
    if state.get("event_type") != "misinformation_query":
        return {}

    raw_query = " ".join((state.get("raw_query") or "").split())[:MAX_QUERY_CHARS]
    if not raw_query:
        return _result("", "", "error", "No question or claim was provided.", [], False)

    patient_id = state.get("patient_id", "")
    log.info("misinfo_entering", session_id=state.get("session_id"), query_chars=len(raw_query))

    claim = raw_query[:200]
    try:
        # 1. Start the profile read and any URL fetch while the claim is being extracted.
        profile_f = _POOL.submit(_fetch_profile, patient_id)
        urls = extract_urls(raw_query)[:1]
        url_f = _POOL.submit(fetch_url_content, urls[0]) if urls else None

        extracted = extract_claim(raw_query)
        claim = extracted.get("claim") or claim

        # 2. If a URL was shared, re-extract the claim with the article text.
        if url_f is not None:
            try:
                url_content = url_f.result(timeout=URL_FETCH_TIMEOUT_S + 2)
            except Exception:  # noqa: BLE001
                url_content = ""
            if url_content:
                enriched = extract_claim(f"{raw_query}\n\nArticle content: {url_content[:2000]}")
                if enriched.get("claim"):
                    claim = enriched["claim"]
                    merged = list(dict.fromkeys(extracted.get("entities", []) + enriched.get("entities", [])))
                    extracted["entities"] = merged
                    if enriched.get("claim_type") != "other":
                        extracted["claim_type"] = enriched["claim_type"]

        # 3. Evidence searches (parallel, hard time budget).
        evidence = _gather_evidence_parallel(claim)
        sources = _flatten_evidence(evidence)

        # 4. Patient-specific risk check (drug-food precedence rule).
        try:
            profile = profile_f.result(timeout=10)
        except Exception:  # noqa: BLE001
            log.warning("misinfo_profile_unavailable")
            profile = {}
        patient_risk = check_against_patient_profile(
            extracted.get("entities", []), profile,
            claim_text=f"{claim} {raw_query}", claim_type=extracted.get("claim_type", ""),
        )

        # 5. Verdict + explanation (+ disclaimer, always).
        verdict_obj = classify_verdict(claim, evidence, patient_risk)
        verdict = verdict_obj["verdict"]
        explanation = generate_explanation(claim, verdict, sources[:3], patient_risk,
                                           age=profile.get("age"))
        explanation_with_disclaimer = append_disclaimer(explanation)

        # 6. Log for the dietitian (a failed write must not lose the verdict).
        query_id, logged = "", False
        try:
            query_id = log_query_for_dietitian(patient_id, {
                "raw_query":    raw_query,
                "claim":        claim,
                "claim_type":   extracted.get("claim_type", "other"),
                "entities":     extracted.get("entities", []),
                "verdict":      verdict,
                "confidence":   verdict_obj.get("confidence", 0.0),
                "explanation":  explanation_with_disclaimer,
                "patient_risk": patient_risk,
                "sources":      sources,
                "timestamp":    now_iso(),
                "session_id":   state.get("session_id", ""),
                "seen":         False,
                "discussed":    False,
            })
            logged = True
        except Exception as e:  # noqa: BLE001
            log.warning("misinfo_log_write_failed", error=str(e)[:200])

        log.info("misinfo_done", verdict=verdict, sources=len(sources),
                 patient_risk=patient_risk.get("has_risk"))
        return _result(claim, query_id, verdict, explanation_with_disclaimer, sources, logged,
                       patient_risk, float(verdict_obj.get("confidence", 0.0)))

    except Exception as e:  # noqa: BLE001
        log.exception("misinfo_failure")
        out = _result(
            claim, "", "error",
            "We couldn't verify this claim right now. Please discuss it with your dietitian or doctor.",
            [], False,
        )
        out["errors"] = [{"agent": "misinfo", "error": str(e)[:300]}]
        return out
