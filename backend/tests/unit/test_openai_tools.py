"""openai_tools: retry policy, JSON parsing, strict-retry helper (no network)."""
from types import SimpleNamespace

import httpx
import pytest
from openai import APIConnectionError, BadRequestError

from backend.tools import openai_tools


def _resp(text: str):
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=text))])


class _FakeClient:
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)
        self.calls = 0
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    def with_options(self, **_kwargs):
        return self

    def _create(self, **_kwargs):
        self.calls += 1
        out = self.outcomes.pop(0)
        if isinstance(out, Exception):
            raise out
        return _resp(out)


_REQ = httpx.Request("POST", "https://api.openai.com/v1/chat/completions")


@pytest.fixture
def no_sleep(monkeypatch):
    sleeps: list[float] = []
    monkeypatch.setattr(openai_tools.time, "sleep", lambda s: sleeps.append(s))
    return sleeps


def test_retries_connection_errors_then_succeeds(monkeypatch, no_sleep):
    client = _FakeClient([APIConnectionError(request=_REQ), "hello"])
    monkeypatch.setattr(openai_tools, "_get_client", lambda: client)
    assert openai_tools.chat_completion("s", "u") == "hello"
    assert client.calls == 2
    assert len(no_sleep) == 1


def test_no_sleep_after_final_failure(monkeypatch, no_sleep):
    client = _FakeClient([APIConnectionError(request=_REQ)] * 3)
    monkeypatch.setattr(openai_tools, "_get_client", lambda: client)
    with pytest.raises(RuntimeError):
        openai_tools.chat_completion("s", "u", max_retries=3)
    assert client.calls == 3
    assert len(no_sleep) == 2  # between attempts only


def test_non_retryable_error_raises_immediately(monkeypatch, no_sleep):
    err = BadRequestError("bad", response=httpx.Response(400, request=_REQ), body=None)
    client = _FakeClient([err, "never"])
    monkeypatch.setattr(openai_tools, "_get_client", lambda: client)
    with pytest.raises(BadRequestError):
        openai_tools.chat_completion("s", "u")
    assert client.calls == 1
    assert no_sleep == []


def test_chat_json_returns_fallback_on_api_failure(monkeypatch, no_sleep):
    client = _FakeClient([APIConnectionError(request=_REQ)] * 3)
    monkeypatch.setattr(openai_tools, "_get_client", lambda: client)
    assert openai_tools.chat_json("s", "u", fallback={"x": 1}) == {"x": 1}


@pytest.mark.parametrize("text,expected", [
    ('{"a": 1}', {"a": 1}),
    ('```json\n{"a": 1}\n```', {"a": 1}),
    ('Sure! Here you go: {"a": {"b": [1, 2]}} hope that helps', {"a": {"b": [1, 2]}}),
    ('["x", "y"] trailing', ["x", "y"]),
    ('{"s": "brace } inside string"}', {"s": "brace } inside string"}),
])
def test_parse_json_safe(text, expected):
    assert openai_tools.parse_json_safe(text) == expected


def test_parse_json_safe_fallback():
    assert openai_tools.parse_json_safe("not json at all", fallback="fb") == "fb"
    assert openai_tools.parse_json_safe("", fallback=None) is None


def test_coerce_list():
    assert openai_tools.coerce_list([1]) == [1]
    assert openai_tools.coerce_list({"suggestions": ["a"]}, ("suggestions",)) == ["a"]
    assert openai_tools.coerce_list({"whatever": ["a"], "n": 1}) == ["a"]
    assert openai_tools.coerce_list({"a": [1], "b": [2]}) is None
    assert openai_tools.coerce_list("nope") is None


def test_chat_json_array_unwraps_object(monkeypatch):
    monkeypatch.setattr(openai_tools, "chat_completion", lambda *a, **k: '{"suggestions": ["a", "b"]}')
    assert openai_tools.chat_json_array("s", "u") == ["a", "b"]


def test_json_with_retry_uses_stricter_prompt_once():
    seen: list[str] = []

    def call(system):
        seen.append(system)
        return None if len(seen) == 1 else {"ok": True}

    out = openai_tools.json_with_retry(call, "SYS", validate=lambda r: isinstance(r, dict))
    assert out == {"ok": True}
    assert len(seen) == 2 and seen[1].startswith("SYS") and openai_tools.STRICT_JSON_SUFFIX in seen[1]


def test_json_with_retry_fallback_after_two_failures():
    calls = []
    out = openai_tools.json_with_retry(lambda s: calls.append(s), "SYS", fallback="fb")
    assert out == "fb" and len(calls) == 2


def test_to_image_url_sniffs_mime():
    assert openai_tools.to_image_url("iVBORw0KGgo").startswith("data:image/png;base64,")
    assert openai_tools.to_image_url("/9j/4AAQ").startswith("data:image/jpeg;base64,")
    assert openai_tools.to_image_url("data:image/webp;base64,xx") == "data:image/webp;base64,xx"


def test_llm_call_gives_up_when_agent_deadline_is_too_close(monkeypatch, no_sleep):
    from backend.utils import deadline as llm_deadline
    client = _FakeClient(["never reached"])
    monkeypatch.setattr(openai_tools, "_get_client", lambda: client)
    with llm_deadline.deadline(1.0), pytest.raises(RuntimeError):
        openai_tools.chat_completion("s", "u")
    assert client.calls == 0


def test_llm_call_runs_with_enough_time_left(monkeypatch, no_sleep):
    from backend.utils import deadline as llm_deadline
    client = _FakeClient(["ok"])
    monkeypatch.setattr(openai_tools, "_get_client", lambda: client)
    with llm_deadline.deadline(30.0):
        assert openai_tools.chat_completion("s", "u") == "ok"
