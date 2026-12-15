"""The baseline: standard vector RAG over the same articles, answered by the same model.

- Chunks: sentence-packed, about 256 tokens with a one-sentence overlap, as in the MultiHop-RAG paper's setup.
  Each chunk carries a header with the article's title, publisher and publication time, so the baseline
  sees the same metadata Clew does.
- Embeddings: openai/text-embedding-3-small (through OpenRouter), cosine similarity, top-k chunks.
- Answer: one call to the same answering model as Clew, with the same short-answer rules.
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from pathlib import Path

import httpx
import numpy as np

from clew import llm
from clew.config import settings
from clew.text import split_sentences

EMBED_MODEL = os.environ.get("EVAL_EMBED_MODEL", "openai/text-embedding-3-small")
EMBED_URL = "https://openrouter.ai/api/v1/embeddings"
CHUNK_TOKENS = 256
TOP_K = int(os.environ.get("EVAL_RAG_K", "10"))

SYSTEM = """Answer the question using only the passages given. Passages come from news articles; each shows its title, publisher and
publication time. Reply with JSON: {"answer": short answer}. The short answer is as few words as possible: a name, "Yes" or "No",
a date, a number. If the passages do not establish the answer, reply {"answer": "Insufficient information"}."""


def _tok(text: str) -> int:
    return max(1, round(len(text.split()) * 1.33))


def chunks(doc: dict) -> list[dict]:
    head = f"Title: {doc['title']}\nPublisher: {doc['publisher']}\nPublished: {doc['published_at']}\n"
    sents = split_sentences(doc["body"])
    out, cur = [], []
    for s in sents:
        if cur and sum(_tok(x.text) for x in cur) + _tok(s.text) > CHUNK_TOKENS:
            out.append(cur)
            cur = cur[-1:]
        cur.append(s)
    if cur:
        out.append(cur)
    return [{"source_id": doc["id"], "text": head + " ".join(x.text for x in c)} for c in out]


async def embed(texts: list[str], client: httpx.AsyncClient) -> tuple[np.ndarray, float]:
    key = os.environ.get("OPENROUTER_API_KEY", "")
    for attempt in range(5):
        try:
            r = await client.post(EMBED_URL, json={"model": EMBED_MODEL, "input": texts}, headers={"Authorization": f"Bearer {key}"}, timeout=120)
            r.raise_for_status()
            d = r.json()
            vecs = np.array([x["embedding"] for x in sorted(d["data"], key=lambda x: x["index"])], dtype=np.float32)
            vecs /= np.linalg.norm(vecs, axis=1, keepdims=True) + 1e-9
            return vecs, float(d.get("usage", {}).get("cost") or 0.0)
        except (httpx.HTTPError, KeyError, ValueError):
            await asyncio.sleep(2 * (attempt + 1))
    raise RuntimeError("embedding request failed")


class VectorRAG:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.chunks: list[dict] = []
        self.vecs: np.ndarray | None = None

    async def build(self, docs: list[dict]) -> dict:
        meta_p, vec_p = self.root / "rag_chunks.json", self.root / "rag_vectors.npy"
        if meta_p.exists() and vec_p.exists():
            self.chunks = json.loads(meta_p.read_text())
            self.vecs = np.load(vec_p)
            return json.loads((self.root / "rag_index.json").read_text())
        t0 = time.perf_counter()
        self.chunks = [c for d in docs for c in chunks(d)]
        cost, parts = 0.0, []
        async with httpx.AsyncClient() as client:
            sem = asyncio.Semaphore(4)

            async def batch(i):
                async with sem:
                    return await embed([c["text"] for c in self.chunks[i : i + 128]], client)

            for vecs, c in await asyncio.gather(*(batch(i) for i in range(0, len(self.chunks), 128))):
                parts.append(vecs)
                cost += c
        self.vecs = np.vstack(parts)
        self.root.mkdir(parents=True, exist_ok=True)
        meta_p.write_text(json.dumps(self.chunks))
        np.save(vec_p, self.vecs)
        info = {"chunks": len(self.chunks), "embed_model": EMBED_MODEL, "index_cost_usd": round(cost, 4), "index_seconds": round(time.perf_counter() - t0, 1)}
        (self.root / "rag_index.json").write_text(json.dumps(info, indent=1))
        return info

    async def answer(self, question: str, client: httpx.AsyncClient, k: int = TOP_K) -> dict:
        usage = llm.start_usage()
        t0 = time.perf_counter()
        qv, ecost = await embed([question], client)
        scores = self.vecs @ qv[0]
        top = np.argsort(-scores)[:k]
        ctx = "\n\n".join(f"[{n + 1}] {self.chunks[i]['text']}" for n, i in enumerate(top))
        out = await llm.complete(settings().model, [{"role": "system", "content": SYSTEM}, {"role": "user", "content": f"PASSAGES\n{ctx}\n\nQUESTION: {question}"}], json_mode=True, max_tokens=2000)
        try:
            ans = str(llm.parse_json(out["content"]).get("answer", "")).strip()
        except Exception:
            ans = (out["content"] or "").strip()
        return {
            "prediction": ans,
            "cost_usd": usage.cost_usd + ecost,
            "latency_ms": round((time.perf_counter() - t0) * 1000),
            "tokens_in": usage.tokens_in,
            "tokens_out": usage.tokens_out,
            "retrieved": [self.chunks[i]["source_id"] for i in top],
        }
