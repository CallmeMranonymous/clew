"""Clew vs vector RAG on MultiHop-RAG. `make eval` runs: fetch → index → answer → score.

    python -m eval.run fetch
    python -m eval.run index                     # Clew graph in HydraDB + the RAG vector index (idempotent)
    python -m eval.run answer --split test       # both systems; resumes unless --fresh
    python -m eval.run score --split test        # writes eval/results/<run>/report.md and summary.json
    python -m eval.run all --split test          # everything above

Both systems answer every question with the same model (CLEW_MODEL). Index-time model calls are cached on
disk (rebuilding the index replays them); answering runs with the cache off, so cost and latency per
question are measured on every run.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
API = ROOT.parent
WS = "multihoprag"


def setup(cache: bool) -> None:
    from clew.config import override

    os.environ.setdefault("OPENROUTER_API_KEY", "set-by-proxy-or-env")
    override(data_dir=str(API / "data" / "eval"), llm_cache=cache, default_workspace=WS)


def run_dir(split: str, limit: int | None) -> Path:
    d = ROOT / "results" / (f"{split}-{limit}" if limit else split)
    d.mkdir(parents=True, exist_ok=True)
    return d


async def index() -> None:
    from clew import llm
    from clew.config import settings
    from clew.docstore import DocStore
    from clew.graph import GraphService
    from clew.ingest import Ingestor

    from . import data
    from .rag import VectorRAG

    setup(cache=True)
    docs_all = data.corpus()
    store = DocStore()
    store.add_workspace(WS, "MultiHop-RAG (evaluation)")
    graph = GraphService(store)
    have = {d["id"] for d in store.documents(WS) if await graph.has_article(WS, d["id"])}
    todo = [d for d in docs_all if d["id"] not in have]
    if todo:
        # Articles stored but missing from the graph (an interrupted run) are written again.
        print(f"{len(have)} articles already indexed")
    info_p = settings().data_dir / "clew_index.json"
    info = json.loads(info_p.read_text()) if info_p.exists() else {"index_cost_usd": 0.0, "index_seconds": 0.0, "articles": 0, "dropped": {}}
    if todo:
        print(f"Clew: indexing {len(todo)} articles into HydraDB (namespace {WS!r})")
        usage = llm.start_usage()
        t0 = time.perf_counter()
        ing = Ingestor(store, graph)
        job = await ing.documents(WS, todo, label="MultiHop-RAG corpus", progress=lambda n, t: print(f"  {n}/{t} articles  ${usage.cost_usd:.2f}", flush=True))
        if job["status"] != "done":
            raise SystemExit(f"indexing failed: {job.get('error')}")
        info["index_cost_usd"] = round(info["index_cost_usd"] + usage.cost_usd, 4)
        info["index_seconds"] = round(info["index_seconds"] + time.perf_counter() - t0, 1)
        info["articles"] = len(have) + len(todo) - len(job.get("failed", []))
        info["failed_articles"] = job.get("failed", [])
        for k, v in (job.get("dropped") or {}).items():
            info["dropped"][k] = info["dropped"].get(k, 0) + v
        info["llm_calls_from_cache"] = usage.cached_calls
    view = await graph.view(WS)
    info.update(facts=len(view.facts), entities=len(view.entities), mentions=sum(len(m) for m in view.mentions.values()), passages=len(view.passages.passages))
    info_p.write_text(json.dumps(info, indent=1))
    print("Clew index:", info)
    await graph.close()

    rag = VectorRAG(settings().data_dir)
    print("RAG index:", await rag.build(docs_all))


async def answer(split: str, limit: int | None, systems: list[str], concurrency: int, fresh: bool) -> None:
    import httpx

    from clew.config import settings
    from clew.docstore import DocStore
    from clew.graph import GraphService

    from . import data
    from .rag import VectorRAG

    setup(cache=os.environ.get("EVAL_CACHE") == "1")
    qs = data.queries(split, limit)
    out = run_dir(split, limit)
    store = DocStore()
    graph = GraphService(store)
    rag = VectorRAG(settings().data_dir)
    await rag.build([])  # loads the saved index
    await graph.view(WS)

    for system in systems:
        path = out / f"{system}.jsonl"
        done = set()
        if path.exists() and not fresh:
            done = {json.loads(l)["qid"] for l in path.read_text().splitlines() if l.strip()}
        elif path.exists():
            path.unlink()
        todo = [q for q in qs if q["qid"] not in done]
        print(f"{system}: {len(todo)} questions to answer ({len(done)} already done)")
        sem = asyncio.Semaphore(concurrency)
        n = 0
        async with httpx.AsyncClient() as client:

            async def one(q):
                nonlocal n
                async with sem:
                    for attempt in range(3):
                        try:
                            rec = await (_clew(graph, q) if system == "clew" else rag.answer(q["query"], client, k=20 if system == "rag20" else 10))
                            break
                        except Exception as e:  # a failed question is recorded as failed, never dropped
                            rec = {"prediction": "", "error": f"{e.__class__.__name__}: {e}"[:300], "cost_usd": None, "latency_ms": None}
                            await asyncio.sleep(3 * (attempt + 1))
                    rec = {"qid": q["qid"], "type": q["type"], "gold": q["answer"], **rec}
                    with path.open("a") as f:
                        f.write(json.dumps(rec) + "\n")
                    n += 1
                    if n % 25 == 0:
                        print(f"  {system}: {n}/{len(todo)}", flush=True)

            await asyncio.gather(*(one(q) for q in todo))
    await graph.close()


async def _clew(graph, q: dict) -> dict:
    from clew.ask import ask

    r = await ask(graph, WS, q["query"])
    return {
        "prediction": r.get("short_answer") or "",
        "prediction_unchecked": r.get("short_answer_unchecked") or "",
        "status": r["status"],
        "route": r["route"],
        "cost_usd": r["cost_usd"],
        "latency_ms": r["latency_ms"],
        "tokens_in": r["tokens"]["in"],
        "tokens_out": r["tokens"]["out"],
        "steps": len(r["planner_steps"]),
        "verification": r["verification"],
        "path_hops": len(r["path"]),
        "cited_sources": [s["id"] for s in r["sources"]],
        "answer": r["answer"],
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("phase", choices=["fetch", "index", "answer", "score", "all"])
    ap.add_argument("--split", default=os.environ.get("EVAL_SPLIT", "test"), choices=["dev", "test", "all"])
    ap.add_argument("--limit", type=int, default=int(os.environ.get("EVAL_LIMIT", "0")) or None)
    ap.add_argument("--systems", default=os.environ.get("EVAL_SYSTEMS", "clew,rag,rag20"))
    ap.add_argument("--concurrency", type=int, default=int(os.environ.get("EVAL_CONCURRENCY", "12")))
    ap.add_argument("--fresh", action="store_true", help="discard saved answers for this run and answer again")
    a = ap.parse_args()
    from . import data, score

    if a.phase in ("fetch", "all"):
        data.fetch()
    if a.phase in ("index", "all"):
        asyncio.run(index())
    if a.phase in ("answer", "all"):
        asyncio.run(answer(a.split, a.limit, a.systems.split(","), a.concurrency, a.fresh or a.phase == "all"))
    if a.phase in ("score", "all"):
        setup(cache=False)
        score.report(run_dir(a.split, a.limit), a.split, a.limit)


if __name__ == "__main__":
    main()
