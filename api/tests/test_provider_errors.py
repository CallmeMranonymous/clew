"""A dead model key must fail clearly: a 503 that says what broke and what still works."""

from __future__ import annotations

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from clew import llm
from clew.config import override

MODEL = "openrouter/test/model"


class _FakeClient:
    def __init__(self, status: int, body: str = "{}"):
        self.status, self.body, self.calls = status, body, 0

    async def post(self, url, json=None, headers=None):
        self.calls += 1
        return httpx.Response(self.status, text=self.body, request=httpx.Request("POST", url))


@pytest.fixture
def fake(monkeypatch, tmp_path):
    override(store="sqlite", data_dir=tmp_path, llm_cache=False)
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-test")
    real_sleep = asyncio.sleep
    monkeypatch.setattr(llm.asyncio, "sleep", lambda s: real_sleep(0))

    def use(status: int, body: str = "{}") -> _FakeClient:
        client = _FakeClient(status, body)
        monkeypatch.setattr(llm, "_http", client)
        return client

    return use


def _call():
    return asyncio.run(llm.complete(MODEL, [{"role": "user", "content": "hi"}]))


@pytest.mark.parametrize("status,reason", [(401, "key"), (402, "credit")])
def test_rejected_key_and_no_credit_fail_at_once(fake, status, reason):
    client = fake(status, '{"error":{"message":"nope"}}')
    with pytest.raises(llm.ProviderUnavailable) as e:
        _call()
    assert e.value.reason == reason
    assert client.calls == 1  # no point retrying
    assert "still works" in e.value.public_message


def test_missing_key(fake, monkeypatch):
    client = fake(200)
    monkeypatch.delenv("OPENROUTER_API_KEY")
    with pytest.raises(llm.ProviderUnavailable) as e:
        _call()
    assert e.value.reason == "key" and client.calls == 0


def test_provider_down_after_retries(fake):
    client = fake(503, "upstream down")
    with pytest.raises(llm.ProviderUnavailable) as e:
        _call()
    assert e.value.reason == "busy" and client.calls == 4


def test_api_returns_503_without_provider_text(fake, monkeypatch):
    fake(401, '{"error":{"message":"secret-ish provider text"}}')
    from clew.api import app

    with TestClient(app) as c:
        r = c.post("/ask", json={"question": "Who runs Corvane Holdings?"})
    assert r.status_code == 503
    body = r.json()
    assert body["reason"] == "key"
    assert "still works" in body["detail"]
    assert "secret-ish" not in r.text
