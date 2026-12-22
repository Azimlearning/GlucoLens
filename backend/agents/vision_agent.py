"""
Agent 1 — Vision & Portion Agent

Job: Convert a raw meal photo into a structured list of {name, portion_g, confidence, components}.

Recognition = local Malaysian-dish classifier (ONNX, tools/food_classifier.py) + vision LLM:
  1. The local model runs first (~tens of ms on CPU) and yields top-3 nutrition_db dish names.
  2. Its confident candidates are passed to the LLM as hints for the MAIN dish; the LLM still
     lists every separately served item. LLM names that clearly match a candidate are mapped
     onto the exact DB name.
  3. If the LLM fails, times out or returns nothing, and the local top-1 is confident enough
     (threshold tuned on validation, tools/food_model/model_meta.json), the meal is built from
     the local result alone: whole dish, default portion, region "MY".

Inputs from state:
  - event_type == "meal_upload"
  - image_base64 (raw base64 or data URL; JPEG/PNG/WEBP)
  - patient_id

Outputs to state:
  - meal_items: list[dict]          canonical item: {name, portion_g, confidence, components[str],
                                    region, needs_user_confirmation, verification, parent_dish?}
  - unrecognized_items: list[dict]  confirmation requests: {name, reason, confidence, prompt_to_user}
                                    (an item listed here may ALSO be in meal_items — it is still
                                    counted, the UI just asks the patient to confirm it)
  - recognition_method: str         "gpt4v"        LLM only (local model unavailable or disagreed)
                                    "gpt4v+local"  LLM's dish agrees with the local top-1
                                    "gpt4v+tavily" LLM + web check of low-confidence items
                                    "local_model"  LLM down/empty; local classifier result used
                                    "mydietcam"    production MyDietCam hook
                                    "no_input" | "error"
  - local_candidates: list[dict]    local classifier top-3 [{name, confidence}] (may be empty)
  - cached: bool                    True when served from the image cache
"""
from __future__ import annotations

import base64
import copy
import hashlib
import io
import time
from concurrent.futures import ThreadPoolExecutor, wait
from concurrent.futures import TimeoutError as FutureTimeout
from typing import Any, Optional

from backend.config import settings
from backend.models.state import GlucoLensState
from backend.tools import food_classifier, openai_tools, tavily_tools
from backend.tools.normalize import is_composite_dish, normalize_food_name, to_float
from backend.tools.prompts import (
    DECOMPOSITION_PROMPT,
    JSON_ONLY_SYSTEM,
    VISION_LOCAL_HINT,
    VISION_RETRY_SUFFIX,
    VISION_SYSTEM_PROMPT,
    VISION_USER_PROMPT,
)
from backend.utils.cache import image_recognition_cache
from backend.utils.logging import agent_logger

log = agent_logger("vision")


# === Constants ===

PORTION_DEFAULTS_G: dict[str, int] = {
    "rice": 150, "nasi": 150, "noodle": 180, "mee": 180, "roti": 90, "sambal": 30,
    "egg": 50, "telur": 50, "chicken": 90, "ayam": 90, "fish": 120, "ikan": 120,
    "vegetable": 80, "sayur": 80, "fruit": 100, "soup": 250, "sup": 250,
    "teh": 250, "kopi": 250, "milo": 250, "drink": 250,
}
PORTION_SIZE_MULTIPLIERS = {"small_plate": 0.7, "large_plate": 1.3, "kid_plate": 0.5}

MIN_PORTION_G = 5.0
MAX_PORTION_G = 1500.0
LOW_CONFIDENCE = 0.6          # below → ask the patient to confirm
TAVILY_CHECK_BELOW = 0.8      # MY items below this get a Tavily sanity check
TAVILY_MAX_ITEMS = 3
TAVILY_BUDGET_S = 6.0         # overall wall-clock budget for all Tavily checks
DECOMPOSE_BUDGET_S = 20.0

IMAGE_MAX_SIDE_PX = 1280      # GPT-4o "high" detail tiles at 768/2048 — 1280 keeps detail, cuts payload
IMAGE_REENCODE_ABOVE_BYTES = 600_000
IMAGE_CACHE_TTL_S = 600

VALID_REGIONS = {"MY", "ID", "TH", "CN", "IN", "OTHER"}
CONFIRM_PROMPT = "We couldn't confidently identify this item — please confirm or correct."

# Local classifier (tools/food_classifier.py)
LOCAL_TOP_K = 3
LOCAL_HINT_MIN_CONF = 0.10    # candidates below this are not shown to the LLM
LOCAL_TIMEOUT_S = 5.0         # first call loads the ONNX session; later calls take ~50 ms
# Whole-dish default portions by nutrition_db category (local-only path; the LLM path estimates
# portions from the photo). Unknown categories fall back to PORTION_DEFAULTS_G via
# estimate_portion_size().
CATEGORY_PORTION_G: dict[str, int] = {
    "rice_dish": 300, "noodle_dish": 350, "bread": 100, "protein_dish": 120, "drink_sweet": 250,
    "dessert": 250, "fried_snack": 80, "kuih": 60, "soup": 250, "vegetable": 100,
    "condiment": 30, "snack": 30,
}
LOCAL_ONLY_PROMPT = ("Identified by the on-device food model while AI photo analysis was "
                     "unavailable. Please check the dish and portion.")

_POOL = ThreadPoolExecutor(max_workers=6, thread_name_prefix="vision")


# === Tools ===

def prepare_image(image_base64: str) -> str:
    """Strip any data-URL prefix and, for large or non-JPEG images, downscale to
    IMAGE_MAX_SIDE_PX and re-encode as JPEG. Returns raw base64 (no prefix).

    Smaller payloads = faster upload + fewer vision tokens; accuracy is unaffected at 1280px.
    Any failure returns the input unchanged (minus the prefix).
    """
    b64 = image_base64.split(",", 1)[1] if image_base64.startswith("data:") else image_base64
    b64 = b64.strip()
    try:
        raw = base64.b64decode(b64, validate=False)
    except Exception:  # noqa: BLE001
        return b64
    try:
        from PIL import Image, ImageOps  # Pillow ships with matplotlib

        img = Image.open(io.BytesIO(raw))
        needs_resize = max(img.size) > IMAGE_MAX_SIDE_PX
        needs_reencode = (img.format not in ("JPEG", "PNG")) or len(raw) > IMAGE_REENCODE_ABOVE_BYTES
        if not (needs_resize or needs_reencode):
            return b64
        img = ImageOps.exif_transpose(img)
        if img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        img.thumbnail((IMAGE_MAX_SIDE_PX, IMAGE_MAX_SIDE_PX))
        out = io.BytesIO()
        img.save(out, format="JPEG", quality=85, optimize=True)
        return base64.b64encode(out.getvalue()).decode("ascii")
    except Exception as e:  # noqa: BLE001 — unreadable image: let GPT try the original bytes
        log.warning("vision_image_prepare_failed", error_type=type(e).__name__)
        return b64


def image_cache_key(image_base64: str) -> str:
    """Hash of the decoded image bytes, so data-URL vs raw base64 of the same photo collide."""
    b64 = image_base64.split(",", 1)[1] if image_base64.startswith("data:") else image_base64
    try:
        payload = base64.b64decode(b64.strip(), validate=False)
    except Exception:  # noqa: BLE001
        payload = b64.encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def _coerce_confidence(value: Any) -> float:
    c = to_float(value, 0.5)
    if c > 1.0:          # model sometimes answers in percent
        c = c / 100.0 if c <= 100 else 1.0
    return round(min(1.0, max(0.0, c)), 2)


def _coerce_components(value: Any) -> list[str]:
    out: list[str] = []
    for c in value if isinstance(value, list) else []:
        name = c.get("name") if isinstance(c, dict) else c
        if isinstance(name, str) and name.strip():
            out.append(name.strip())
    return out[:12]


def coerce_item(raw: Any, *, default_region: str = "MY") -> Optional[dict]:
    """Validate one GPT item into the canonical shape. None if it has no usable name."""
    if not isinstance(raw, dict):
        return None
    name = str(raw.get("name") or raw.get("dish") or "").strip()
    if not name:
        return None
    portion = to_float(
        raw.get("portion_g", raw.get("portion_estimate_g", raw.get("portion_grams"))), 0.0)
    if portion <= 0:
        portion = float(estimate_portion_size(name, []))
    portion = round(min(MAX_PORTION_G, max(MIN_PORTION_G, portion)))
    region = str(raw.get("region") or default_region).upper()
    return {
        "name": name[:80],
        "portion_g": portion,
        "confidence": _coerce_confidence(raw.get("confidence")),
        "components": _coerce_components(raw.get("components")),
        "region": region if region in VALID_REGIONS else "OTHER",
    }


def format_local_hint(candidates: list[dict]) -> str:
    """The {local_hint} text for VISION_USER_PROMPT ("" when there is nothing worth hinting)."""
    shown = [c for c in candidates if to_float(c.get("confidence"), 0.0) >= LOCAL_HINT_MIN_CONF]
    if not shown:
        return ""
    lines = "\n".join(f"- {c['name']}: {to_float(c['confidence'], 0.0):.2f}" for c in shown)
    return VISION_LOCAL_HINT.format(candidates=lines)


def recognize_food_items(image_base64: str, hints: Optional[list[dict]] = None) -> dict:
    """Primary recognition via the vision LLM. Returns {meal_items, unrecognized_items}
    with items already coerced to the canonical shape.

    `hints` are local-classifier candidates ([{name, confidence}]) shown to the LLM for the
    main dish. Retries once with a stricter prompt if the first answer is not valid JSON.
    Raises on API failure (after the client's own transient-error retries).
    """
    user_prompt = VISION_USER_PROMPT.format(local_hint=format_local_hint(hints or []))

    def _call(system: str) -> Any:
        raw = openai_tools.vision_completion(system, user_prompt, image_base64)
        return openai_tools.parse_json_safe(raw, fallback=None)

    result = _call(VISION_SYSTEM_PROMPT)
    if not (isinstance(result, dict) and isinstance(result.get("meal_items"), list)):
        log.warning("vision_json_invalid_retrying")
        result = _call(VISION_SYSTEM_PROMPT + VISION_RETRY_SUFFIX)
    if not isinstance(result, dict):
        return {"meal_items": [], "unrecognized_items": [{"reason": "unparseable_model_output"}]}

    items = [i for i in (coerce_item(r) for r in result.get("meal_items") or []) if i]
    unrecognized = [u for u in (result.get("unrecognized_items") or []) if isinstance(u, dict)]
    return {"meal_items": items, "unrecognized_items": unrecognized}


def search_malaysian_food(query: str) -> dict:
    """Tavily-backed check that a dish name is a real Malaysian food."""
    results = tavily_tools.tavily_search(
        query=f"Malaysian food {query} recipe ingredients",
        depth="basic",
        max_results=3,
        include_domains=[
            "myresipi.com",
            "asianinspirations.com.au",
            "rasamalaysia.com",
            "mykuali.com",
        ],
    )
    return {"confirmed": len(results) > 0, "variants": results[:3]}


def estimate_portion_size(item_name: str, reference_objects: list[str]) -> int:
    """Rule-based portion estimator (fallback when GPT gives no usable portion)."""
    tokens = normalize_food_name(item_name).split("_") if item_name else []
    base = next((PORTION_DEFAULTS_G[t] for t in tokens if t in PORTION_DEFAULTS_G), 150)
    for ref in reference_objects:
        if ref in PORTION_SIZE_MULTIPLIERS:
            return int(base * PORTION_SIZE_MULTIPLIERS[ref])
    return base


def parse_decomposition(raw: Any, parent: dict) -> list[dict]:
    """Coerce a decomposition answer ({"components": [...]} or a bare list) into items whose
    portions are rescaled to sum to the parent's portion. [] if unusable."""
    comps = openai_tools.coerce_list(raw, ("components", "items", "meal_items"))
    if not comps:
        return []
    items = [i for i in (coerce_item(c, default_region=parent.get("region", "MY")) for c in comps) if i]
    if not items:
        return []
    total = sum(i["portion_g"] for i in items)
    target = float(parent.get("portion_g") or total)
    scale = (target / total) if total > 0 else 1.0
    parent_conf = float(parent.get("confidence", 0.7))
    for i in items:
        i["portion_g"] = round(max(MIN_PORTION_G, i["portion_g"] * scale))
        i["confidence"] = round(min(i["confidence"], parent_conf), 2)
        i["components"] = []
        i["region"] = parent.get("region", i["region"])
        i["parent_dish"] = parent["name"]
    return items


def decompose_mixed_dish(dish: dict | str) -> list[dict]:
    """Split a composite plate (mixed rice, nasi kandar...) into components via GPT-4o.

    Accepts the parent item (preferred) or just its name. Falls back to the parent item
    itself (unsplit) if the model's answer is unusable.
    """
    parent = dish if isinstance(dish, dict) else (
        coerce_item({"name": dish, "portion_g": 350, "confidence": 0.5}) or {})
    visible = parent.get("components") or []
    hint = f"Visible in the photo: {', '.join(visible)}." if visible else ""
    prompt = DECOMPOSITION_PROMPT.format(
        dish_name=parent.get("name", "Mixed rice"),
        portion_g=int(parent.get("portion_g") or 350),
        visible_hint=hint,
    )
    raw = openai_tools.json_with_retry(
        lambda system: openai_tools.chat_json(system, prompt, fallback=None),
        JSON_ONLY_SYSTEM,
        validate=lambda r: bool(openai_tools.coerce_list(r, ("components", "items"))),
        label="vision_decompose",
    )
    items = parse_decomposition(raw, parent)
    return items or [parent]


def run_local_classifier(image_base64: str) -> dict:
    """Local ONNX Malaysian-dish classifier, time-boxed. {"candidates": [...], "other_confidence"}.
    Empty candidates if the model is unavailable, slow or the image is unreadable."""
    empty: dict = {"candidates": [], "other_confidence": 0.0}
    try:
        return _POOL.submit(food_classifier.classify, image_base64, LOCAL_TOP_K).result(
            timeout=LOCAL_TIMEOUT_S)
    except Exception as e:  # noqa: BLE001 — never let the local model break recognition
        log.warning("vision_local_classifier_failed", error_type=type(e).__name__)
        return empty


def local_is_confident(local: dict) -> bool:
    """Trust the local top-1 alone? Needs the tuned threshold AND to beat the "other" class."""
    cands = local.get("candidates") or []
    if not cands:
        return False
    top = to_float(cands[0].get("confidence"), 0.0)
    return top >= food_classifier.fallback_threshold() and top > to_float(local.get("other_confidence"), 0.0)


def default_portion_g(dish_name: str) -> int:
    """Whole-dish default portion: nutrition_db category first, else the token rules."""
    cat = food_classifier.dish_category(dish_name)
    return CATEGORY_PORTION_G.get(cat) or estimate_portion_size(dish_name, [])


def build_local_items(local: dict) -> list[dict]:
    """meal_items from the local top-1 when the LLM produced nothing."""
    top = (local.get("candidates") or [None])[0]
    if not top:
        return []
    item = coerce_item({"name": top["name"], "portion_g": default_portion_g(top["name"]),
                        "confidence": top["confidence"], "components": [], "region": "MY"})
    if not item:
        return []
    item["verification"] = "local_model"
    return [item]


def apply_local_candidates(items: list[dict], candidates: list[dict]) -> bool:
    """Map LLM item names onto the classifier's DB names where they clearly match, and mark
    items that agree with the local top-1. Returns True if the LLM agrees with the top-1."""
    names = [c["name"] for c in candidates if c.get("name")]
    if not names:
        return False
    top_name, top_conf = names[0], _coerce_confidence(candidates[0].get("confidence"))
    agree = False
    for i in items:
        mapped = food_classifier.canonical_name(i["name"], names)
        if mapped and mapped != i["name"]:
            i["llm_name"] = i["name"]
            i["name"] = mapped
        if i["name"] == top_name:
            agree = True
            i["verification"] = "local_model_agrees"
            i["confidence"] = max(i["confidence"], top_conf)  # two independent recognisers agree
    return agree


def _llm_wait_s(elapsed_s: float = 0.0) -> float:
    """How long the node waits for the LLM before using the local result: the client's own
    vision budget plus a small margin, always leaving ~4 s inside the orchestrator's
    VISION_NODE_TIMEOUT_S (minus time already spent) for the local fallback."""
    node_budget = float(getattr(settings, "VISION_NODE_TIMEOUT_S", 40))
    llm_budget = float(getattr(settings, "OPENAI_VISION_BUDGET_S", node_budget - 8))
    return max(1.0, min(llm_budget + 2.0, node_budget - 4.0 - elapsed_s))


def lookup_mydietcam_model(_dish_name: str) -> Optional[dict]:
    """Production hook for MyDietCam IP. Disabled until license is in place.

    Separate from the local ONNX classifier (tools/food_classifier.py), which is GlucoLens's
    own open-data model and always runs; MyDietCam, once licensed, takes precedence over the
    LLM + local-model path."""
    if not settings.MYDIETCAM_ENABLED:
        return None
    # Production: requests.post(MYDIETCAM_ENDPOINT, json={"dish": _dish_name})
    return None


def flag_unrecognized_item(item: dict, reason: str) -> dict:
    """Lightweight confirmation request for the UI (not a second copy of the item)."""
    return {
        "name": item.get("name", ""),
        "reason": reason,
        "confidence": item.get("confidence"),
        "needs_user_confirmation": True,
        "prompt_to_user": CONFIRM_PROMPT,
    }


def lookup_fallback_dish(name: str) -> dict:
    """Last-resort default for an unknown dish name."""
    return {
        "name": name or "Unknown dish",
        "portion_g": 200,
        "confidence": 0.3,
        "components": [],
        "region": "OTHER",
    }


# === Internal helpers ===

def _verify_with_tavily(items: list[dict]) -> bool:
    """Tavily-check low-confidence MY items in parallel within TAVILY_BUDGET_S.
    Mutates items' `verification`. Returns True if Tavily was used."""
    candidates = [
        i for i in items
        if i["region"] == "MY" and i["confidence"] < TAVILY_CHECK_BELOW
        and not str(i.get("verification", "")).startswith("local_model")  # already corroborated
    ][:TAVILY_MAX_ITEMS]
    if not candidates:
        return False
    futures = {_POOL.submit(search_malaysian_food, i["name"]): i for i in candidates}
    done, not_done = wait(futures, timeout=TAVILY_BUDGET_S)
    for f in not_done:
        f.cancel()
        futures[f]["verification"] = "unverified"
    for f in done:
        item = futures[f]
        try:
            item["verification"] = "web_confirmed" if f.result()["confirmed"] else "web_unconfirmed"
        except Exception:  # noqa: BLE001
            item["verification"] = "unverified"
    return True


def _expand_composites(items: list[dict]) -> list[dict]:
    """Replace composite plates by their decomposed components (decompositions run in parallel)."""
    composite_idx = [n for n, i in enumerate(items) if is_composite_dish(i["name"])]
    if not composite_idx:
        return items
    futures = {n: _POOL.submit(decompose_mixed_dish, items[n]) for n in composite_idx}
    wait(list(futures.values()), timeout=DECOMPOSE_BUDGET_S)
    expanded: list[dict] = []
    for n, item in enumerate(items):
        f = futures.get(n)
        if f is None:
            expanded.append(item)
            continue
        try:
            parts = f.result(timeout=0) if f.done() else [item]
        except Exception:  # noqa: BLE001
            parts = [item]
        for p in parts:
            p.setdefault("verification", item.get("verification", "model"))
        expanded.extend(parts)
    return expanded


def _dedupe_unrecognized(entries: list[dict]) -> list[dict]:
    seen: set[str] = set()
    out: list[dict] = []
    for e in entries:
        key = normalize_food_name(e.get("name", "")) or e.get("reason", "")
        if key in seen:
            continue
        seen.add(key)
        out.append(e)
    return out


def _local_only_result(local: dict, llm_error: Optional[BaseException]) -> dict:
    """Vision output built from the local classifier alone (LLM failed, timed out or found
    nothing). Not cached, so the next upload of the same photo retries the LLM."""
    items = build_local_items(local)
    unrecognized = [{**flag_unrecognized_item(i, "local_model_only"), "prompt_to_user": LOCAL_ONLY_PROMPT}
                    for i in items]
    for i in items:
        i["needs_user_confirmation"] = True  # default portion, no LLM cross-check
    log.info("vision_local_fallback", dish=items[0]["name"] if items else None,
             confidence=items[0]["confidence"] if items else None,
             llm_error=type(llm_error).__name__ if llm_error else "empty")
    return {
        "meal_items": items,
        "unrecognized_items": unrecognized,
        "recognition_method": "local_model",
        "local_candidates": local["candidates"],
    }


# === Node entry ===

def node(state: GlucoLensState) -> dict:
    if state.get("event_type") != "meal_upload":
        return {}

    img = state.get("image_base64") or ""
    if not img:
        log.warning("vision_no_image")
        return {
            "meal_items": [],
            "unrecognized_items": [{"reason": "no_image_provided"}],
            "recognition_method": "no_input",
            "local_candidates": [],
        }

    log.info("vision_entering", session_id=state.get("session_id"))

    # Cost optimizer — short-circuit repeat uploads of the same photo.
    key = image_cache_key(img)
    cached = image_recognition_cache.get(key)
    if cached:
        log.info("vision_cache_hit", hash=key[:8])
        return {**copy.deepcopy(cached), "cached": True}

    local: dict = {"candidates": [], "other_confidence": 0.0}
    try:
        unrecognized: list[dict] = []
        method = "gpt4v"

        # 1. Production hook → MyDietCam first, else local classifier + vision LLM.
        mydietcam_result = lookup_mydietcam_model("")
        if mydietcam_result is not None:
            items = [i for i in (coerce_item(r) for r in mydietcam_result.get("meal_items", [])) if i]
            method = "mydietcam"
        else:
            # 1a. Local model first: fast, gives the LLM its hints, and is the fallback.
            t0 = time.monotonic()
            local = run_local_classifier(img)
            # 1b. LLM, bounded so the local fallback still fits in the node's time budget.
            llm_error: Optional[BaseException] = None
            raw: dict = {"meal_items": [], "unrecognized_items": []}
            future = _POOL.submit(recognize_food_items, prepare_image(img), local["candidates"])
            wait_s = _llm_wait_s(time.monotonic() - t0)
            try:
                raw = future.result(timeout=wait_s)
            except FutureTimeout as e:
                future.cancel()
                llm_error = e
                log.warning("vision_llm_timeout", wait_s=round(wait_s, 1))
            except Exception as e:  # noqa: BLE001
                llm_error = e
                log.warning("vision_llm_failed", error_type=type(e).__name__)

            # 1c. LLM down / empty → whole dish from the local model if it is confident.
            if not raw.get("meal_items") and local_is_confident(local):
                return _local_only_result(local, llm_error)
            if llm_error is not None:
                raise llm_error

            items = raw["meal_items"]
            # 1d. Align LLM names with the local model's DB names; note agreement.
            if apply_local_candidates(items, local["candidates"]):
                method = "gpt4v+local"
            unrecognized.extend(
                {"name": u.get("name", ""), "reason": u.get("reason") or "low_confidence",
                 "needs_user_confirmation": True, "prompt_to_user": CONFIRM_PROMPT}
                for u in raw.get("unrecognized_items") or []
                # Model-listed low-confidence items that ARE in meal_items are re-flagged below.
                if normalize_food_name(u.get("name", "")) not in
                {normalize_food_name(i["name"]) for i in items}
            )

        for i in items:
            i.setdefault("verification", "model")

        # 2. Tavily sanity check for low-confidence Malaysian items (parallel, time-boxed).
        if _verify_with_tavily(items):
            method = "gpt4v+tavily" if method == "gpt4v" else method

        # 3. Decompose composite plates into components.
        items = _expand_composites(items)

        # 4. Confirmation flags — each item once, never duplicated.
        for i in items:
            reason = ""
            if i["confidence"] < LOW_CONFIDENCE:
                reason = "low_confidence"
            elif i.get("verification") == "web_unconfirmed":
                reason = "not_confirmed_as_malaysian_dish"
            i["needs_user_confirmation"] = bool(reason)
            if reason:
                unrecognized.append(flag_unrecognized_item(i, reason))
        unrecognized = _dedupe_unrecognized(unrecognized)

        if not items and not unrecognized:
            unrecognized = [{"reason": "no_food_detected", "needs_user_confirmation": True,
                             "prompt_to_user": "No food was detected in this photo — try another angle or better lighting."}]

        result = {
            "meal_items": items,
            "unrecognized_items": unrecognized,
            "recognition_method": method,
            "local_candidates": local["candidates"],
        }
        if items:  # never cache empty/failed recognitions
            image_recognition_cache.set(key, copy.deepcopy(result), ttl_s=IMAGE_CACHE_TTL_S)
        log.info("vision_done", items=len(items), unrecognized=len(unrecognized), method=method)
        return result

    except Exception as e:  # noqa: BLE001
        log.exception("vision_failure")
        return {
            "meal_items": [],
            "unrecognized_items": [{"reason": "recognition_failed", "needs_user_confirmation": True,
                                    "prompt_to_user": "We couldn't analyse this photo right now — please try again."}],
            "recognition_method": "error",
            "local_candidates": local["candidates"],
            "errors": [{"agent": "vision", "error": (str(e) or type(e).__name__)[:300]}],
        }
