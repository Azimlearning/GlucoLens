"""
Tavily web search wrapper.

Used by Agents 1 (Vision/Tavily food confirmation) and 8 (Misinformation evidence).
Behind a thin interface so we can swap providers later. Never raises — returns [] on failure.
"""
from __future__ import annotations

import time
from typing import Optional

from tavily import TavilyClient

from backend.config import settings
from backend.utils.logging import agent_logger

log = agent_logger("tavily")

_client: Optional[TavilyClient] = None

DEFAULT_TIMEOUT_S = 8.0
MAX_QUERY_CHARS = 380  # Tavily rejects very long queries


def _get_client() -> TavilyClient:
    global _client
    if _client is None:
        _client = TavilyClient(api_key=settings.TAVILY_API_KEY)
    return _client


def tavily_search(
    query: str,
    *,
    depth: str = "basic",  # "basic" | "advanced"
    max_results: int = 5,
    include_domains: Optional[list[str]] = None,
    exclude_domains: Optional[list[str]] = None,
    timeout_s: float = DEFAULT_TIMEOUT_S,
) -> list[dict]:
    """Run a Tavily search and return a normalised list of result dicts.

    Each result: {title, url, content, score}
    """
    q = " ".join((query or "").split())[:MAX_QUERY_CHARS]
    if not q:
        return []
    started = time.perf_counter()
    try:
        kwargs: dict = {
            "query": q,
            "search_depth": depth,
            "max_results": max_results,
            "timeout": timeout_s,
        }
        if include_domains:
            kwargs["include_domains"] = include_domains
        if exclude_domains:
            kwargs["exclude_domains"] = exclude_domains
        raw = _get_client().search(**kwargs) or {}
        results = [
            {
                "title": r.get("title", "") or "",
                "url": r.get("url", "") or "",
                "content": r.get("content", "") or "",
                "score": float(r.get("score") or 0.0),
            }
            for r in raw.get("results", []) or []
        ]
        log.debug("tavily_search_done", results=len(results),
                  ms=int((time.perf_counter() - started) * 1000))
        return results
    except Exception as e:  # noqa: BLE001 — Tavily client raises plain Exceptions
        log.warning("tavily_search_failed", error_type=type(e).__name__, error=str(e)[:200],
                    ms=int((time.perf_counter() - started) * 1000))
        return []
