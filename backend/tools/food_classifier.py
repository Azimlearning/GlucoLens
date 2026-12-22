"""
Local Malaysian-dish image classifier (ONNX, CPU).

A small EfficientNet-B0 fine-tuned on Malaysian dish photos (see docs/Food_Model.md and
ml/train_food_classifier.py). It recognises a plate as the WHOLE dish ("Nasi Lemak", not
"coconut rice + sambal") and returns nutrition_db.json dish names, so its output can:
  - prime the vision LLM with candidate dish names (hints), and
  - stand in for the LLM when it is down, weak or times out.

Runtime needs only onnxruntime + Pillow + numpy (no torch). Every failure path (missing
onnxruntime, missing model file, undecodable image) returns an empty result and logs once:
this module never raises into the vision agent.

Files (committed): tools/food_model/malaysian_food.onnx, labels.json, model_meta.json.
"""
from __future__ import annotations

import base64
import binascii
import io
import json
import os
import threading
from pathlib import Path
from typing import Any, Optional

import numpy as np

from backend.utils.logging import agent_logger

log = agent_logger("food_classifier")

MODEL_DIR = Path(__file__).resolve().parent / "food_model"
MODEL_PATH = MODEL_DIR / "malaysian_food.onnx"
LABELS_PATH = MODEL_DIR / "labels.json"
META_PATH = MODEL_DIR / "model_meta.json"

DEFAULT_INPUT = {"size": 224, "resize": 256, "mean": [0.485, 0.456, 0.406], "std": [0.229, 0.224, 0.225]}
DEFAULT_FALLBACK_THRESHOLD = 0.6
OTHER_LABEL = "other"

_lock = threading.Lock()
_state: dict[str, Any] = {"loaded": False, "session": None, "labels": [], "meta": {}}
_warned: set[str] = set()


def _warn_once(event: str, **kw: Any) -> None:
    if event not in _warned:
        _warned.add(event)
        log.warning(event, **kw)


# === Loading ===

def _load() -> Optional[Any]:
    """Create the onnxruntime session once (thread-safe). None if unavailable."""
    if _state["loaded"]:
        return _state["session"]
    with _lock:
        if _state["loaded"]:
            return _state["session"]
        try:
            if not MODEL_PATH.exists() or not LABELS_PATH.exists():
                _warn_once("food_classifier_model_missing", path=str(MODEL_PATH))
                return None
            import onnxruntime as ort  # optional dependency: degrade if absent

            labels = json.loads(LABELS_PATH.read_text(encoding="utf-8"))["labels"]
            meta = json.loads(META_PATH.read_text(encoding="utf-8")) if META_PATH.exists() else {}
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = max(1, min(4, os.cpu_count() or 1))
            opts.log_severity_level = 3
            session = ort.InferenceSession(str(MODEL_PATH), sess_options=opts,
                                           providers=["CPUExecutionProvider"])
            _state.update(session=session, labels=list(labels), meta=meta)
            log.info("food_classifier_loaded", classes=len(labels))
        except ImportError:
            _warn_once("food_classifier_onnxruntime_missing")
        except Exception as e:  # noqa: BLE001 — corrupt model / labels: run without it
            _warn_once("food_classifier_load_failed", error_type=type(e).__name__)
        finally:
            _state["loaded"] = True
        return _state["session"]


def is_available() -> bool:
    return _load() is not None


def labels() -> list[str]:
    _load()
    return list(_state["labels"])


def fallback_threshold() -> float:
    """Top-1 confidence above which the local result alone is trusted (tuned on validation)."""
    _load()
    try:
        return float(_state["meta"].get("fallback_threshold", DEFAULT_FALLBACK_THRESHOLD))
    except (TypeError, ValueError):
        return DEFAULT_FALLBACK_THRESHOLD


def _reset_for_tests() -> None:
    with _lock:
        _state.update(loaded=False, session=None, labels=[], meta={})
        _warned.clear()


# === Preprocessing ===

def decode_image(image_base64: str) -> Optional[bytes]:
    b64 = image_base64.split(",", 1)[1] if image_base64.startswith("data:") else image_base64
    try:
        return base64.b64decode(b64.strip(), validate=False)
    except (binascii.Error, ValueError):
        return None


def preprocess(image_bytes: bytes, input_cfg: Optional[dict] = None) -> np.ndarray:
    """JPEG/PNG bytes -> float32 NCHW tensor, matching the training eval transform:
    resize shorter side to `resize`, centre-crop `size`, scale to 0-1, ImageNet-normalise."""
    from PIL import Image, ImageOps

    cfg = {**DEFAULT_INPUT, **(input_cfg or {})}
    size, resize = int(cfg["size"]), int(cfg["resize"])
    img = Image.open(io.BytesIO(image_bytes))
    img = ImageOps.exif_transpose(img).convert("RGB")
    w, h = img.size
    scale = resize / min(w, h)
    img = img.resize((max(size, round(w * scale)), max(size, round(h * scale))), Image.BILINEAR)
    w, h = img.size
    left, top = (w - size) // 2, (h - size) // 2
    img = img.crop((left, top, left + size, top + size))
    arr = np.asarray(img, dtype=np.float32) / 255.0
    arr = (arr - np.asarray(cfg["mean"], dtype=np.float32)) / np.asarray(cfg["std"], dtype=np.float32)
    return arr.transpose(2, 0, 1)[None, ...].astype(np.float32)


def _softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max())
    return e / e.sum()


# === Public API ===

def classify(image_base64: str, top_k: int = 3) -> dict:
    """{"candidates": [{"name", "confidence"}...], "other_confidence": float}.

    Candidates are nutrition_db.json dish names sorted by confidence ("other" excluded;
    confidences are the raw softmax probabilities, not renormalised). Empty on any failure.
    """
    empty: dict = {"candidates": [], "other_confidence": 0.0}
    if not image_base64:
        return empty
    session = _load()
    if session is None:
        return empty
    raw = decode_image(image_base64)
    if not raw:
        _warn_once("food_classifier_decode_failed")
        return empty
    try:
        x = preprocess(raw, _state["meta"].get("input"))
        logits = session.run(None, {session.get_inputs()[0].name: x})[0][0]
    except Exception as e:  # noqa: BLE001 — unreadable image or runtime error
        _warn_once("food_classifier_inference_failed", error_type=type(e).__name__)
        return empty
    probs = _softmax(np.asarray(logits, dtype=np.float64))
    names = _state["labels"]
    other = float(probs[names.index(OTHER_LABEL)]) if OTHER_LABEL in names else 0.0
    order = [i for i in np.argsort(-probs) if names[i] != OTHER_LABEL][: max(0, top_k)]
    return {
        "candidates": [{"name": names[i], "confidence": round(float(probs[i]), 4)} for i in order],
        "other_confidence": round(other, 4),
    }


def classify_image(image_base64: str, top_k: int = 3) -> list[dict]:
    """Top-k catalogue dishes for a meal photo: [{"name": <DB dish name>, "confidence": float}].
    Returns [] if the model is unavailable or the image cannot be read. Never raises."""
    return classify(image_base64, top_k)["candidates"]


# === Nutrition-DB name helpers (labels are nutrition_db.json dish names) ===

_DB_PATH = Path(__file__).resolve().parent / "nutrition_db.json"
_db_cache: dict[str, dict] = {}


def _db() -> dict[str, dict]:
    """DB dish name -> entry (loaded once)."""
    if not _db_cache:
        try:
            data = json.loads(_DB_PATH.read_text(encoding="utf-8"))
            dishes = data.get("dishes", []) if isinstance(data, dict) else data
            _db_cache.update({d["name"]: d for d in dishes if isinstance(d, dict) and d.get("name")})
        except Exception as e:  # noqa: BLE001
            _warn_once("food_classifier_db_unreadable", error_type=type(e).__name__)
    return _db_cache


def _tokens(text: str) -> list[str]:
    return "".join(c if c.isalnum() else " " for c in (text or "").lower()).split()


def dish_category(name: str) -> str:
    """nutrition_db.json category for a DB dish name ("" if unknown)."""
    return str(_db().get(name, {}).get("category") or "")


def canonical_name(llm_name: str, candidates: list[str]) -> Optional[str]:
    """Map a free-text dish name onto one of the classifier's candidate DB names when it
    clearly refers to the same dish: exact match of the name or an alias, or (for names /
    aliases of two or more words) every word appearing in the LLM name, e.g.
    "Hainanese Chicken Rice" -> "Nasi Ayam", "Nasi Lemak Ayam Goreng" -> "Nasi Lemak".
    Single-word aliases ("rendang", "sate") must match exactly. None if no clear match."""
    toks = _tokens(llm_name)
    if not toks:
        return None
    joined, tokset = " ".join(toks), set(toks)
    for cand in candidates:
        entry = _db().get(cand, {})
        for variant in [cand] + list(entry.get("aliases") or []):
            vt = _tokens(variant)
            if not vt:
                continue
            if " ".join(vt) == joined or (len(vt) >= 2 and set(vt) <= tokset):
                return cand
    return None
