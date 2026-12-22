"""Per-visitor windows and the daily ceiling for paid routes."""
import pytest
from fastapi import HTTPException

from backend.middleware import rate_limit as rl


@pytest.fixture(autouse=True)
def _clean():
    rl.reset()
    yield
    rl.reset()


def test_per_visitor_window_blocks_then_frees(monkeypatch):
    monkeypatch.setitem(rl.LIMITS, "t", rl.Limit("tests", per_visitor=2, window_s=60, per_day=100))
    rl.check("t", "a", now=0)
    rl.check("t", "a", now=1)
    with pytest.raises(HTTPException) as e:
        rl.check("t", "a", now=2)
    assert e.value.status_code == 429
    assert e.value.headers["Retry-After"] == "58"
    assert "your limit for tests" in e.value.detail
    rl.check("t", "b", now=2)          # another visitor is unaffected
    rl.check("t", "a", now=61)         # the window has moved on


def test_daily_ceiling_applies_to_everyone(monkeypatch):
    monkeypatch.setitem(rl.LIMITS, "t", rl.Limit("tests", per_visitor=10, window_s=60, per_day=3))
    for i, visitor in enumerate("abc"):
        rl.check("t", visitor, now=i)
    with pytest.raises(HTTPException) as e:
        rl.check("t", "d", now=10)
    assert "everyone" in e.value.detail
    rl.check("t", "d", now=rl.DAY_S + 1)


def test_refused_requests_do_not_use_up_the_window(monkeypatch):
    monkeypatch.setitem(rl.LIMITS, "t", rl.Limit("tests", per_visitor=1, window_s=60, per_day=100))
    rl.check("t", "a", now=0)
    for t in (1, 2, 3):
        with pytest.raises(HTTPException):
            rl.check("t", "a", now=t)
    rl.check("t", "a", now=60.5)


def test_client_ip_uses_rightmost_forwarded_hop():
    class Req:
        headers = {"x-forwarded-for": "1.2.3.4, 203.0.113.9"}
        client = None
    assert rl._client_ip(Req()) == "203.0.113.9"


def test_unknown_bucket_is_a_programming_error():
    with pytest.raises(ValueError):
        rl.rate_limit("nope")
