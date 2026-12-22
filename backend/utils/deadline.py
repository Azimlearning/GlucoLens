"""
Per-task LLM deadline.

The orchestrator sets a deadline before it runs an agent node in a worker thread
(`asyncio.to_thread` copies the context, so the thread sees it). `openai_tools` reads it to
shorten request timeouts and to stop retrying once too little time is left, so a slow
provider makes the agent use its own fallback instead of hitting the node timeout.
"""
from __future__ import annotations

import time
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Iterator, Optional

_deadline: ContextVar[Optional[float]] = ContextVar("llm_deadline", default=None)


def remaining_s() -> Optional[float]:
    """Seconds left before the current task's deadline, or None when no deadline is set."""
    d = _deadline.get()
    return None if d is None else d - time.monotonic()


def set_deadline(seconds_from_now: float) -> object:
    """Set the deadline for the current context; returns a token for `reset_deadline`."""
    return _deadline.set(time.monotonic() + max(0.0, seconds_from_now))


def reset_deadline(token: object) -> None:
    _deadline.reset(token)  # type: ignore[arg-type]


@contextmanager
def deadline(seconds_from_now: float) -> Iterator[None]:
    token = set_deadline(seconds_from_now)
    try:
        yield
    finally:
        reset_deadline(token)
