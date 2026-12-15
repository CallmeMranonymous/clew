"""MultiHop-RAG (Tang & Yang, 2024): 609 news articles and 2,556 multi-document questions.

Files are pinned to one Hugging Face revision and checked by sha256. The dataset ships one query set
and no separate dev split, so Clew fixes its own: queries whose sha1 ends in 0 (1 in 16, 176 queries) are the
dev set used while building; every reported number is on the other 2,380, the test set.
"""

from __future__ import annotations

import hashlib
import json
import urllib.request
from pathlib import Path

REVISION = "71ac0d0bd1f951d2d6b70311f7d2ae404e1ffa82"
FILES = {
    "corpus.json": "20b61b5ab84de84a927420c5d265b7ec8d859ae49980699958a787ade9e4d28f",
    "MultiHopRAG.json": "03cfb4926461f868684903aadc8024447bdda5bb3f6804741424cce338515bff",
}
URL = "https://huggingface.co/datasets/yixuantt/MultiHopRAG/resolve/{rev}/{name}"
DIR = Path(__file__).resolve().parent / "data"


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def fetch() -> None:
    DIR.mkdir(parents=True, exist_ok=True)
    for name, sha in FILES.items():
        p = DIR / name
        if not p.exists() or _sha(p) != sha:
            print(f"downloading {name} @ {REVISION[:8]}")
            urllib.request.urlretrieve(URL.format(rev=REVISION, name=name), p)
        if _sha(p) != sha:
            raise SystemExit(f"{name}: checksum mismatch, refusing to evaluate on unexpected data")
    print("MultiHop-RAG data verified")


def doc_id(article: dict) -> str:
    return "mh:" + hashlib.sha1(article["url"].encode()).hexdigest()[:12]


def corpus() -> list[dict]:
    out, seen = [], set()
    for a in json.loads((DIR / "corpus.json").read_text()):
        i = doc_id(a)
        if i in seen:
            continue
        seen.add(i)
        out.append({"id": i, "title": a["title"].strip(), "publisher": a["source"].strip(), "published_at": a["published_at"], "url": a["url"], "body": a["body"]})
    return out


def split_of(query: str) -> str:
    return "dev" if hashlib.sha1(query.encode()).hexdigest()[-1] == "0" else "test"


def queries(split: str = "test", limit: int | None = None) -> list[dict]:
    rows = []
    for i, q in enumerate(json.loads((DIR / "MultiHopRAG.json").read_text())):
        if split != "all" and split_of(q["query"]) != split:
            continue
        rows.append({"qid": f"q{i:04d}", "query": q["query"], "answer": q["answer"], "type": q["question_type"]})
    if limit and limit < len(rows):
        # Deterministic, type-stratified subset: every type keeps its share.
        by: dict[str, list[dict]] = {}
        for r in rows:
            by.setdefault(r["type"], []).append(r)
        picked = []
        for t, rs in sorted(by.items()):
            rs = sorted(rs, key=lambda r: hashlib.sha1(r["qid"].encode()).hexdigest())
            picked += rs[: max(1, round(limit * len(rs) / len(rows)))]
        rows = sorted(picked, key=lambda r: r["qid"])[:limit]
    return rows


if __name__ == "__main__":
    fetch()
    print(len(corpus()), "articles;", {s: len(queries(s)) for s in ("dev", "test")})
