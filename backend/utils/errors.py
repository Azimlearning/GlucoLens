"""
Classifying infrastructure errors that should reach the client as "try again later" (503),
not as an opaque 500.
"""
from __future__ import annotations

QUOTA_MESSAGE = ("The database is over its usage limit right now. "
                 "Please try again in a little while.")


def is_quota_error(exc: BaseException) -> bool:
    """True for Firestore/Google API quota exhaustion (gRPC RESOURCE_EXHAUSTED / HTTP 429)."""
    try:
        from google.api_core import exceptions as gexc
        if isinstance(exc, (gexc.ResourceExhausted, gexc.TooManyRequests)):
            return True
    except ImportError:  # pragma: no cover — google libs are a hard dependency
        pass
    text = str(exc)
    return "Quota exceeded" in text or "RESOURCE_EXHAUSTED" in text
