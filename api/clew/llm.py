"""One place for every LLM call: a content-hash cache and per-request usage accounting.

`openrouter/<model>` is called directly on OpenRouter's OpenAI-compatible endpoint, which also reports
what each call cost. Any other model goes through litellm, imported only then: it costs ~200 MB of
memory just to import, which matters on small hosts.

The cache makes reruns (evaluation, demos) cheap and identical: the same model, messages and tools
return the stored response. Temperature is fixed at 0.
"""

from __future__ import annotations

import asyncio
import contextvars
import hashlib
import json
import os
import sqlite3
import time
from dataclasses import dataclass, field
from typing import Any

import httpx

from .config import settings

os.environ.setdefault("OPENROUTER_API_KEY", "set-by-proxy-or-env")
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
_http: httpx.AsyncClient | None = None


class _Retryable(Exception):
    pass


async def _openrouter(kwargs: dict[str, Any]) -> dict:
    """One chat completion on OpenRouter. Returns the same shape as complete()."""
    global _http
    if _http is None:
        _http = httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=15.0))
    body = {**kwargs, "model": kwargs["model"].removeprefix("openrouter/"), "usage": {"include": True}}
    key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not key:
        raise ProviderUnavailable("key", "OPENROUTER_API_KEY is not set")
    r = await _http.post(OPENROUTER_URL, json=body, headers={"Authorization": f"Bearer {key}"})
    if r.status_code == 401:
        raise ProviderUnavailable("key", f"OpenRouter 401: {r.text[:300]}")
    if r.status_code == 402:
        raise ProviderUnavailable("credit", f"OpenRouter 402: {r.text[:300]}")
    if r.status_code == 429 or r.status_code >= 500:
        raise _Retryable(f"OpenRouter {r.status_code}: {r.text[:300]}")
    if r.status_code != 200:
        raise LLMError(f"OpenRouter {r.status_code}: {r.text[:300]}")
    data = r.json()
    if data.get("error") or not data.get("choices"):
        raise _Retryable(f"OpenRouter error: {str(data.get('error') or data)[:300]}")
    msg = data["choices"][0]["message"]
    calls = []
    for tc in msg.get("tool_calls") or []:
        fn = tc.get("function") or {}
        try:
            args = json.loads(fn.get("arguments") or "{}")
        except json.JSONDecodeError:
            args = {"_unparsed": fn.get("arguments")}
        calls.append({"id": tc.get("id"), "name": fn.get("name"), "arguments": args})
    u = data.get("usage") or {}
    cost = u.get("cost")
    return {
        "content": msg.get("content"),
        "tool_calls": calls,
        "usage": {
            "in": int(u.get("prompt_tokens") or 0),
            "out": int(u.get("completion_tokens") or 0),
            "cost": float(cost or 0.0),
            "cost_known": cost is not None,
        },
    }


async def _litellm(kwargs: dict[str, Any]) -> dict:
    import litellm

    litellm.suppress_debug_info = True
    resp = await litellm.acompletion(**kwargs)
    msg = resp.choices[0].message
    calls = []
    for tc in getattr(msg, "tool_calls", None) or []:
        try:
            args = json.loads(tc.function.arguments or "{}")
        except json.JSONDecodeError:
            args = {"_unparsed": tc.function.arguments}
        calls.append({"id": tc.id, "name": tc.function.name, "arguments": args})
    try:
        cost, cost_known = float(litellm.completion_cost(resp)), True
    except Exception:
        cost, cost_known = 0.0, False
    u = resp.usage
    return {"content": msg.content, "tool_calls": calls, "usage": {"in": u.prompt_tokens, "out": u.completion_tokens, "cost": cost, "cost_known": cost_known}}


@dataclass
class Usage:
    calls: int = 0
    cached_calls: int = 0
    tokens_in: int = 0
    tokens_out: int = 0
    cost_usd: float = 0.0
    cost_known: bool = True
    started: float = field(default_factory=time.perf_counter)

    @property
    def latency_ms(self) -> float:
        return (time.perf_counter() - self.started) * 1000


_usage: contextvars.ContextVar[Usage | None] = contextvars.ContextVar("clew_usage", default=None)


def start_usage() -> Usage:
    u = Usage()
    _usage.set(u)
    return u


class _Cache:
    def __init__(self) -> None:
        path = settings().data_dir / "llm_cache.sqlite"
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("create table if not exists cache (k text primary key, v text not null)")
        self.lock = asyncio.Lock()

    def get(self, k: str) -> dict | None:
        row = self.db.execute("select v from cache where k = ?", (k,)).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, k: str, v: dict) -> None:
        self.db.execute("insert or replace into cache (k, v) values (?, ?)", (k, json.dumps(v)))
        self.db.commit()


_cache: _Cache | None = None


def _get_cache() -> _Cache | None:
    global _cache
    if not settings().llm_cache:
        return None
    if _cache is None:
        _cache = _Cache()
    return _cache


class LLMError(RuntimeError):
    pass


class ProviderUnavailable(LLMError):
    """The model provider can't serve any request right now: no key, a rejected key,
    no credit, or the provider stayed busy or down through every retry. Unlike a
    bad reply, retrying the same question won't help, so the API says so plainly."""

    MESSAGES = {
        "key": "the model API key is missing or was rejected",
        "credit": "the model account is out of credit",
        "busy": "the model provider is busy or down; try again in a minute",
    }

    def __init__(self, reason: str, detail: str = ""):
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason = reason

    @property
    def public_message(self) -> str:
        return (
            f"Clew can't answer new questions right now: {self.MESSAGES.get(self.reason, self.reason)}. "
            "Browsing the graph, sources and earlier answers still works."
        )


async def complete(
    model: str,
    messages: list[dict],
    *,
    tools: list[dict] | None = None,
    tool_choice: Any = None,
    json_mode: bool = False,
    max_tokens: int = 2000,
) -> dict:
    """Returns {"content": str|None, "tool_calls": [{"id","name","arguments": dict}], "usage": {...}}."""
    key_src = json.dumps({"m": model, "msg": messages, "t": tools, "tc": tool_choice, "j": json_mode, "mt": max_tokens}, sort_keys=True)
    key = hashlib.sha256(key_src.encode()).hexdigest()
    cache = _get_cache()
    hit = cache.get(key) if cache else None
    if hit is not None:
        _account(hit["usage"], cached=True)
        return hit

    kwargs: dict[str, Any] = {"model": model, "messages": messages, "temperature": 0, "max_tokens": max_tokens}
    if tools:
        kwargs["tools"] = tools
        if tool_choice is not None:
            kwargs["tool_choice"] = tool_choice
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}

    call = _openrouter if model.startswith("openrouter/") else _litellm
    last: Exception | None = None
    for attempt in range(4):
        try:
            out = await call(kwargs)
            break
        except LLMError:
            raise
        except Exception as e:  # network / rate limit / provider errors
            last = e
            await asyncio.sleep(0.8 * (2**attempt))
    else:
        if isinstance(last, (_Retryable, httpx.HTTPError)):
            raise ProviderUnavailable("busy", str(last)) from last
        raise LLMError(f"LLM call failed after retries: {last}") from last

    if cache:
        cache.put(key, out)
    _account(out["usage"], cached=False)
    return out


def _account(u: dict, cached: bool) -> None:
    acc = _usage.get()
    if acc is None:
        return
    # Report what this request spent: a cached reply costs nothing and is counted as a cache hit.
    # (Evaluation runs with the cache off, so its cost and latency are measured, not replayed.)
    acc.calls += 1
    if cached:
        acc.cached_calls += 1
        return
    acc.tokens_in += u["in"]
    acc.tokens_out += u["out"]
    acc.cost_usd += u["cost"]
    acc.cost_known = acc.cost_known and u.get("cost_known", True)


def parse_json(text: str | None) -> dict:
    """Parse a JSON object from a model reply, tolerating code fences and leading prose."""
    if not text:
        raise LLMError("empty reply")
    t = text.strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1] if "\n" in t else t
        t = t.rsplit("```", 1)[0]
    start, end = t.find("{"), t.rfind("}")
    if start < 0 or end < 0:
        raise LLMError(f"no JSON object in reply: {text[:200]}")
    return json.loads(t[start : end + 1])
