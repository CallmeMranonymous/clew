"""Load the fictional sample corpus (fixtures/sample_corpus.json) into a workspace.

    python -m scripts.seed_sample [--workspace default] [--reset]
"""

from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path

from clew.docstore import DocStore
from clew.graph import GraphService
from clew.ingest import Ingestor
from clew import llm

ROOT = Path(__file__).resolve().parent.parent


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workspace", default=None)
    ap.add_argument("--name", default="Sample: Corvane & Calder Bay (fictional)")
    args = ap.parse_args()
    docs = DocStore()
    ws = args.workspace or "default"
    docs.add_workspace(ws, args.name)
    graph = GraphService(docs)
    corpus = json.loads((ROOT / "fixtures" / "sample_corpus.json").read_text())
    have = {d["id"] for d in docs.documents(ws)}
    todo = [d for d in corpus if d["id"] not in have]
    usage = llm.start_usage()
    job = await Ingestor(docs, graph).documents(ws, todo, label="sample corpus")
    view = await graph.view(ws)
    print(f"{job['status']}: {len(todo)} new articles, {job.get('facts_extracted', 0)} facts kept, dropped {job.get('dropped', {})}")
    print(f"workspace {ws!r}: {len(view.facts)} facts, {len(view.entities)} entities; extraction cost ${usage.cost_usd:.4f}")
    if job["status"] != "done":
        print("error:", job.get("error"))
    await graph.close()


if __name__ == "__main__":
    asyncio.run(main())
