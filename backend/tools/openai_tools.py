"""
OpenAI client wrapper with retry, timeout, and JSON-parse helpers.

Used by all agents that need chat completions or vision input.

Public API (stable — agents import these names):
  chat_completion, vision_completion       -> raw text
  chat_json, chat_json_array, vision_json  -> parsed JSON (or `fallback`)
  json_with_retry                          -> JSON call + one stricter retry if the
                                              first answer is unparseable/invalid
  parse_json_safe, coerce_list             -> parsing helpers
"""
from __future__ import annotations

import json
import random
import re
import time
from typing import Any, Callable, Optional

from openai import (
    APIConnectionError,
    APIError,
    APITimeoutError,
    InternalServerError,
    OpenAI,
    RateLimitError,
)

from backend.config import settings
from backend.utils import deadline as llm_deadline
from backend.utils.logging import agent_logger

log = agent_logger("openai")

_client: Optional[OpenAI] = None

# Transient failures worth retrying. (APITimeoutError subclasses APIConnectionError.)
_RETRYABLE = (RateLimitError, APITimeoutError, APIConnectionError, InternalServerError)

STRICT_JSON_SUFFIX = (
    "\n\nIMPORTANT: Your previous answer could not be parsed. Respond with ONLY valid JSON "
    "matching the requested schema — no prose, no explanation, no markdown fences."
)


def _get_client() -> OpenAI:
    global _client
    if _client is None:
        # SDK-level retries are disabled: we own the retry policy below.
        extra: dict[str, Any] = {}
        if settings.OPENAI_BASE_URL:
            extra["base_url"] = settings.OPENAI_BASE_URL
        if is_openrouter():
            # OpenRouter attribution headers (optional, shown on openrouter.ai)
            extra["default_headers"] = {"HTTP-Referer": settings.FRONTEND_URL, "X-Title": "GlucoLens"}
        _client = OpenAI(
            api_key=settings.OPENAI_API_KEY,
            timeout=settings.OPENAI_TIMEOUT_S,
            max_retries=0,
            **extra,
        )
    return _client


def is_openrouter() -> bool:
    return "openrouter.ai" in (settings.OPENAI_BASE_URL or "")


def _fallback_models(csv: str) -> list[str]:
    return [m.strip() for m in (csv or "").split(",") if m.strip()]


def _with_fallbacks(kwargs: dict[str, Any], csv: str) -> dict[str, Any]:
    """On OpenRouter, let the router try fallback models if the primary is down or rate-limited."""
    fallbacks = _fallback_models(csv)
    if is_openrouter() and fallbacks:
        kwargs["extra_body"] = {"models": [kwargs["model"], *fallbacks]}
    return kwargs


def _backoff_s(attempt: int) -> float:
    """Exponential backoff with full jitter: ~0.5s, ~1s, ~2s ... capped at 8s."""
    base = min(8.0, 0.5 * (2 ** attempt))
    return random.uniform(base / 2, base)


def _create_with_retry(kwargs: dict[str, Any], *, max_retries: int, label: str,
                       timeout_s: Optional[float] = None, budget_s: Optional[float] = None) -> str:
    """Call chat.completions.create with retries on transient errors only.

    Non-transient API errors (bad request, auth, content filter) are raised immediately.
    We never sleep after the final failed attempt. With `budget_s`, no new attempt starts
    once the remaining budget is too short for it, so callers can fit inside a node timeout.
    """
    client = _get_client()
    attempts = max(1, max_retries)
    started = time.monotonic()
    last_err: Optional[Exception] = None
    for attempt in range(attempts):
        # Respect the calling agent's deadline (set by the orchestrator), if any.
        per_try = float(timeout_s or settings.OPENAI_TIMEOUT_S)
        left = llm_deadline.remaining_s()
        if left is not None:
            left -= settings.LLM_DEADLINE_MARGIN_S
            if left < 2.0:
                log.warning(f"{label}_deadline_reached", attempts=attempt)
                raise RuntimeError(f"LLM {label}: no time left before the agent deadline")
            per_try = min(per_try, left)
        call_client = client.with_options(timeout=per_try)
        try:
            resp = call_client.chat.completions.create(**kwargs)
            if not resp.choices:
                raise RuntimeError(f"{label}: provider returned no choices")
            return resp.choices[0].message.content or ""
        except _RETRYABLE as e:
            last_err = e
            if attempt == attempts - 1:
                break
            wait = _backoff_s(attempt)
            if budget_s is not None:
                remaining = budget_s - (time.monotonic() - started) - wait
                if remaining < min(timeout_s or 5.0, 8.0):
                    log.warning(f"{label}_budget_exhausted", attempts=attempt + 1)
                    break
                timeout_s = min(timeout_s or remaining, remaining)
            log.warning(f"{label}_retry", attempt=attempt + 1, wait_s=round(wait, 2),
                        error_type=type(e).__name__)
            time.sleep(wait)
        except APIError as e:
            log.error(f"{label}_api_error", error_type=type(e).__name__, error=str(e)[:300])
            raise
    log.error(f"{label}_failed", attempts=attempts, error_type=type(last_err).__name__)
    raise RuntimeError(f"LLM {label} failed after {attempt + 1} attempt(s): {last_err}") from last_err


# ---------------------------------------------------------------------------
# Core completion helpers
# ---------------------------------------------------------------------------

def chat_completion(
    system: str,
    user: str,
    *,
    temperature: Optional[float] = None,
    model: Optional[str] = None,
    max_retries: int = 3,
    response_format_json: bool = False,
    max_tokens: Optional[int] = None,
) -> str:
    """Single-turn chat completion. Returns the assistant message content."""
    kwargs: dict[str, Any] = {
        "model": model or settings.OPENAI_MODEL,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": temperature if temperature is not None else settings.OPENAI_TEMPERATURE,
    }
    if response_format_json:
        kwargs["response_format"] = {"type": "json_object"}
    if max_tokens:
        kwargs["max_tokens"] = max_tokens
    if model is None:
        _with_fallbacks(kwargs, settings.OPENAI_MODEL_FALLBACKS)
    return _create_with_retry(kwargs, max_retries=max_retries, label="openai_chat")


def to_image_url(image_base64: str) -> str:
    """Accept raw base64 or a data URL; return a data URL with a sniffed MIME type."""
    if image_base64.startswith("data:"):
        return image_base64
    head = image_base64[:16]
    if head.startswith("iVBOR"):
        mime = "image/png"
    elif head.startswith("UklGR"):
        mime = "image/webp"
    elif head.startswith("R0lGOD"):
        mime = "image/gif"
    else:
        mime = "image/jpeg"
    return f"data:{mime};base64,{image_base64}"


def vision_completion(
    system: str,
    user_text: str,
    image_base64: str,
    *,
    temperature: Optional[float] = None,
    model: Optional[str] = None,
    max_retries: int = 3,
    response_format_json: bool = True,
    detail: str = "auto",
) -> str:
    """Vision (image + text) completion. Returns the assistant message content."""
    kwargs: dict[str, Any] = {
        "model": model or settings.OPENAI_VISION_MODEL,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": [
                {"type": "text", "text": user_text},
                {"type": "image_url",
                 "image_url": {"url": to_image_url(image_base64), "detail": detail}},
            ]},
        ],
        "temperature": temperature if temperature is not None else settings.OPENAI_TEMPERATURE,
    }
    if response_format_json:
        kwargs["response_format"] = {"type": "json_object"}
    if model is None:
        _with_fallbacks(kwargs, settings.OPENAI_VISION_MODEL_FALLBACKS)
    return _create_with_retry(kwargs, max_retries=max_retries, label="openai_vision",
                              timeout_s=settings.OPENAI_VISION_TIMEOUT_S,
                              budget_s=settings.OPENAI_VISION_BUDGET_S)


# ---------------------------------------------------------------------------
# JSON parsing helpers (LLMs sometimes wrap JSON in markdown fences or prose)
# ---------------------------------------------------------------------------

_JSON_FENCE_RE = re.compile(r"```(?:json)?", re.IGNORECASE)


def _extract_balanced(text: str) -> Optional[str]:
    """Return the first balanced {...} or [...] block in `text` (string-aware)."""
    starts = [i for i in (text.find("{"), text.find("[")) if i != -1]
    if not starts:
        return None
    start = min(starts)
    opener = text[start]
    closer = "}" if opener == "{" else "]"
    depth = 0
    in_str = False
    escape = False
    for i in range(start, len(text)):
        ch = text[i]
        if in_str:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == opener:
            depth += 1
        elif ch == closer:
            depth -= 1
            if depth == 0:
                return text[start:i + 1]
    return None


def parse_json_safe(text: Optional[str], *, fallback: Any = None) -> Any:
    """Parse JSON, stripping common LLM artefacts. Returns `fallback` on failure."""
    if not text:
        return fallback
    cleaned = _JSON_FENCE_RE.sub("", text).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    block = _extract_balanced(cleaned)
    if block is not None:
        try:
            return json.loads(block)
        except json.JSONDecodeError:
            pass
    log.warning("json_parse_failed", text_preview=cleaned[:160])
    return fallback


def coerce_list(obj: Any, keys: tuple[str, ...] = ()) -> Optional[list]:
    """Return `obj` as a list: either itself, or the first list found under one of `keys`
    (or, failing that, the only list-valued field of a dict). None if no list is found."""
    if isinstance(obj, list):
        return obj
    if isinstance(obj, dict):
        for k in keys:
            if isinstance(obj.get(k), list):
                return obj[k]
        lists = [v for v in obj.values() if isinstance(v, list)]
        if len(lists) == 1:
            return lists[0]
    return None


def chat_json(system: str, user: str, *, fallback: Any = None, **kwargs) -> Any:
    """chat_completion in json_object mode + parse. Returns `fallback` on any failure.

    Note: json_object mode cannot return a bare array — wrap lists in an object
    (e.g. {"items": [...]}) or use `chat_json_array`.
    """
    try:
        raw = chat_completion(system, user, response_format_json=True, **kwargs)
    except Exception as e:  # noqa: BLE001 — callers always want a value back
        log.warning("chat_json_call_failed", error_type=type(e).__name__)
        return fallback
    return parse_json_safe(raw, fallback=fallback)


def chat_json_array(system: str, user: str, *, fallback: Any = None,
                    keys: tuple[str, ...] = ("items", "suggestions", "results", "data"),
                    **kwargs) -> Any:
    """Like chat_json but without json_object mode so a bare `[...]` is allowed.

    If the model wraps the array in an object anyway, the list is unwrapped.
    """
    try:
        raw = chat_completion(system, user, response_format_json=False, **kwargs)
    except Exception as e:  # noqa: BLE001
        log.warning("chat_json_array_call_failed", error_type=type(e).__name__)
        return fallback
    parsed = parse_json_safe(raw, fallback=None)
    lst = coerce_list(parsed, keys)
    return lst if lst is not None else fallback


def vision_json(system: str, user_text: str, image_base64: str, *,
                fallback: Any = None, **kwargs) -> Any:
    """vision_completion + parse. Returns `fallback` on any failure."""
    try:
        raw = vision_completion(system, user_text, image_base64,
                                response_format_json=True, **kwargs)
    except Exception as e:  # noqa: BLE001
        log.warning("vision_json_call_failed", error_type=type(e).__name__)
        return fallback
    return parse_json_safe(raw, fallback=fallback)


def json_with_retry(
    call: Callable[[str], Any],
    system: str,
    *,
    validate: Callable[[Any], bool] = lambda x: x is not None,
    fallback: Any = None,
    label: str = "llm_json",
) -> Any:
    """Run `call(system)`; if the result fails `validate`, retry ONCE with a stricter
    system prompt (CLAUDE.md pitfall #4). Returns `fallback` if both attempts fail.

    `call` receives the system prompt and must return parsed JSON (or None).
    """
    result = call(system)
    if validate(result):
        return result
    log.warning(f"{label}_invalid_retrying")
    result = call(system + STRICT_JSON_SUFFIX)
    if validate(result):
        return result
    log.warning(f"{label}_invalid_after_retry")
    return fallback
