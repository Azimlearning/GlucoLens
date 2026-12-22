"""
Rate limits for the routes that spend money or shared quota (LLM, Tavily, Firestore writes).

The hosted app publishes its demo logins, so many visitors share one account. Each limited
route therefore has two windows:
  - per visitor  (signed-in uid + client IP): stops one visitor from draining the rest;
  - per day, for everyone: a hard ceiling on spend whatever happens.

Counts live in memory, per server instance (Cloud Run runs with a small max-instances, so the
ceiling is at most that many times the configured value). Disabled unless RATE_LIMITS_ENABLED.

Usage in a router:
    @router.post("/check", dependencies=[Depends(rate_limit("misinfo"))])
"""
from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass
from threading import Lock
from typing import Callable

from fastapi import Depends, HTTPException, Request, status

from backend.config import settings
from backend.middleware.auth import require_user
from backend.utils.logging import agent_logger

log = agent_logger("rate_limit")

DAY_S = 24 * 3600


@dataclass(frozen=True)
class Limit:
    what: str            # shown to the visitor: "meal scans", "health-claim checks", ...
    per_visitor: int     # requests per visitor per window
    window_s: int
    per_day: int         # requests per day across all visitors (this instance)


LIMITS: dict[str, Limit] = {
    "meal_scan": Limit("meal scans", per_visitor=12, window_s=600, per_day=300),
    "misinfo":   Limit("health-claim checks", per_visitor=5, window_s=600, per_day=40),   # 5 Tavily searches each
    "report":    Limit("weekly reports", per_visitor=6, window_s=600, per_day=120),
    "plan":      Limit("consultation plans", per_visitor=6, window_s=600, per_day=120),
    "write":     Limit("saved entries", per_visitor=30, window_s=600, per_day=600),
}

_lock = Lock()
_hits: dict[str, deque[float]] = {}


def _client_ip(request: Request) -> str:
    """Right-most X-Forwarded-For hop (added by Google's front end; earlier hops are client-supplied)."""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


def _take(key: str, limit: int, window_s: int, now: float) -> float:
    """Record a hit if under `limit` in the window; return 0, or seconds until a slot frees."""
    q = _hits.setdefault(key, deque())
    while q and q[0] <= now - window_s:
        q.popleft()
    if len(q) >= limit:
        return q[0] + window_s - now
    q.append(now)
    return 0.0


def check(bucket: str, visitor: str, now: float | None = None) -> None:
    """Raise 429 if `visitor` or everyone has used up `bucket`."""
    rule = LIMITS[bucket]
    now = time.time() if now is None else now
    with _lock:
        # Check the global ceiling first without consuming, so a refused visitor costs nothing.
        day_q = _hits.setdefault(f"{bucket}|*", deque())
        while day_q and day_q[0] <= now - DAY_S:
            day_q.popleft()
        if len(day_q) >= rule.per_day:
            wait, scope = day_q[0] + DAY_S - now, "today's limit for everyone"
        else:
            wait = _take(f"{bucket}|{visitor}", rule.per_visitor, rule.window_s, now)
            scope = "your limit"
            if not wait:
                day_q.append(now)
    if wait:
        minutes = max(1, math.ceil(wait / 60))
        log.info("rate_limited", bucket=bucket, scope=scope)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(f"This hosted app has reached {scope} for {rule.what}. "
                    f"Please try again in about {minutes} minute{'s' if minutes != 1 else ''}."),
            headers={"Retry-After": str(math.ceil(wait))},
        )


def reset() -> None:
    """Clear all counts (tests)."""
    with _lock:
        _hits.clear()


def rate_limit(bucket: str) -> Callable:
    """FastAPI dependency enforcing LIMITS[bucket] for the signed-in caller."""
    if bucket not in LIMITS:
        raise ValueError(f"unknown rate-limit bucket: {bucket}")

    def dependency(request: Request, user: dict = Depends(require_user)) -> None:
        if settings.RATE_LIMITS_ENABLED:
            check(bucket, f"{user.get('uid', '')}|{_client_ip(request)}")

    return dependency
