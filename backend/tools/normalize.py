"""
String and number normalization helpers used by multiple agents.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timezone
from typing import Any, Iterable, Optional


def normalize_food_name(name: str) -> str:
    """Lowercase, strip diacritics, replace whitespace/punctuation with underscores."""
    if not name:
        return ""
    n = unicodedata.normalize("NFKD", str(name))
    n = "".join(c for c in n if not unicodedata.combining(c))
    n = n.lower().strip()
    n = re.sub(r"[^\w]+", "_", n)
    n = re.sub(r"_+", "_", n).strip("_")
    return n


# Alias for shorter calls inside agents.
_normalize = normalize_food_name


# Words that carry no dish identity ("Nasi Lemak WITH egg", "a plate of ...").
_STOPWORDS = frozenset({
    "with", "and", "dan", "the", "a", "an", "of", "plate", "bowl", "cup", "glass",
    "serving", "side", "piece", "pieces", "some", "plain", "style", "malaysian",
    "fresh", "hot", "cold", "small", "large", "big", "medium", "portion", "set",
})


def food_tokens(name: str) -> set[str]:
    """Meaningful tokens of a food name (normalized, stopwords removed)."""
    return {t for t in normalize_food_name(name).split("_") if t and t not in _STOPWORDS}


def med_name(med: Any) -> str:
    """Medication name from a canonical {name, dose} dict OR a legacy plain string."""
    if isinstance(med, dict):
        return str(med.get("name") or "").strip()
    return str(med or "").strip()


def med_names(meds: Optional[Iterable[Any]]) -> list[str]:
    """List of medication names from mixed string/dict lists (empty names dropped)."""
    return [n for n in (med_name(m) for m in (meds or [])) if n]


def med_label(med: Any) -> str:
    """'Metformin 500mg' style label for prompts and reports."""
    if isinstance(med, dict):
        return " ".join(str(med.get(k) or "").strip()
                        for k in ("name", "dose", "frequency") if med.get(k)).strip()
    return str(med or "").strip()


def to_float(value: Any, default: float = 0.0) -> float:
    """Best-effort float coercion ('12g' -> 12.0, None -> default)."""
    if isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        m = re.search(r"-?\d+(?:\.\d+)?", value)
        if m:
            return float(m.group(0))
    return default


def pct_over(actual: float, target: float) -> float:
    """Percent over target. Negative if under."""
    actual, target = to_float(actual), to_float(target)
    if target <= 0:
        return 0.0
    return round(((actual - target) / target) * 100, 1)


def pct_under(actual: float, target: float) -> float:
    """Percent under target. Negative if over."""
    actual, target = to_float(actual), to_float(target)
    if target <= 0:
        return 0.0
    return round(((target - actual) / target) * 100, 1)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_iso(s: Any) -> datetime:
    """Parse an ISO string ('Z' or '+00:00') or pass through a datetime. Always tz-aware (UTC
    assumed for naive values). Raises ValueError/TypeError on garbage."""
    if isinstance(s, datetime):
        dt = s
    else:
        if not isinstance(s, str) or not s:
            raise ValueError(f"not an ISO timestamp: {s!r}")
        txt = s.strip()
        if txt.endswith("Z"):
            txt = txt[:-1] + "+00:00"
        dt = datetime.fromisoformat(txt)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def try_parse_iso(s: Any) -> Optional[datetime]:
    try:
        return parse_iso(s)
    except (ValueError, TypeError):
        return None


COMPOSITE_DISH_PATTERNS = (
    "mixed rice", "nasi campur", "economy rice", "chap fan", "chap fun",
    "nasi kandar", "mixed plate", "buffet plate", "banana leaf rice",
)


def is_composite_dish(name: str) -> bool:
    n = (name or "").lower()
    return any(p in n for p in COMPOSITE_DISH_PATTERNS)


URL_RE = re.compile(r"https?://[^\s\]>\)\"']+", re.IGNORECASE)


def extract_urls(text: str) -> list[str]:
    return [u.rstrip(".,;:!?") for u in URL_RE.findall(text or "")]
