"""Scoring. Two accuracy measures, reported side by side:

- official: MultiHop-RAG's qa_evaluate.py rule: correct when the lowercased prediction and gold answer
  share any whitespace token. Lenient, and it rewards long answers, so both systems give short answers.
- strict: normalized exact match (case, punctuation and articles ignored); a yes/no gold answer must match
  the prediction's first word; "Insufficient information" must be the prediction.
"""

from __future__ import annotations

import json
import re
import statistics
from collections import defaultdict
from pathlib import Path

TYPES = ["inference_query", "comparison_query", "temporal_query", "null_query"]


def official(pred: str, gold: str) -> bool:
    return bool(set(pred.lower().split()) & set(gold.lower().split()))


def _n(s: str) -> str:
    s = re.sub(r"[^a-z0-9 ]", " ", s.lower())
    return " ".join(w for w in s.split() if w not in {"a", "an", "the"})


def strict(pred: str, gold: str) -> bool:
    p, g = _n(pred), _n(gold)
    if g in ("yes", "no"):
        return p.split()[:1] == [g]
    if g.startswith("insufficient information"):
        return p.startswith("insufficient information")
    return p == g


def _pct(xs, q):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(round(q * (len(xs) - 1))))] if xs else None


def summarize(rows: list[dict]) -> dict:
    out = {"n": len(rows)}
    for name, fn in (("official", official), ("strict", strict)):
        out[f"acc_{name}"] = sum(fn(r["prediction"], r["gold"]) for r in rows) / len(rows) if rows else 0.0
    costs = [r["cost_usd"] for r in rows if r.get("cost_usd") is not None]
    lats = [r["latency_ms"] for r in rows if r.get("latency_ms") is not None]
    out["cost_per_q"] = statistics.mean(costs) if costs else None
    out["latency_p50_ms"] = _pct(lats, 0.5)
    out["latency_p95_ms"] = _pct(lats, 0.95)
    out["tokens_in_per_q"] = statistics.mean(r.get("tokens_in") or 0 for r in rows) if rows else 0
    out["errors"] = sum(1 for r in rows if r.get("error"))
    refused = [r for r in rows if _n(r["prediction"]).startswith("insufficient information")]
    out["said_insufficient"] = len(refused)
    nonnull = [r for r in rows if r["type"] != "null_query"]
    out["false_insufficient_rate"] = sum(1 for r in nonnull if _n(r["prediction"]).startswith("insufficient information")) / len(nonnull) if nonnull else 0.0
    out["by_type"] = {}
    for t in TYPES:
        rs = [r for r in rows if r["type"] == t]
        if rs:
            out["by_type"][t] = {"n": len(rs), "acc_official": sum(official(r["prediction"], r["gold"]) for r in rs) / len(rs), "acc_strict": sum(strict(r["prediction"], r["gold"]) for r in rs) / len(rs)}
    return out


def _load(p: Path) -> list[dict]:
    if not p.exists():
        return []
    rows = {}
    for line in p.read_text().splitlines():
        if line.strip():
            r = json.loads(line)
            rows[r["qid"]] = r
    return list(rows.values())


SYSTEMS = {"clew": "Clew", "rag": "Vector RAG (k=10)", "rag20": "Vector RAG (k=20)"}


def report(d: Path, split: str, limit: int | None) -> dict:
    from clew.config import settings

    data_dir = settings().data_dir
    sys_rows = {s: rows for s in SYSTEMS if (rows := _load(d / f"{s}.jsonl"))}
    common = set.intersection(*(set(r["qid"] for r in rows) for rows in sys_rows.values())) if sys_rows else set()
    summary: dict = {s: summarize([r for r in rows if r["qid"] in common]) for s, rows in sys_rows.items()}
    idx = {}
    for name in ("clew_index.json", "rag_index.json"):
        p = data_dir / name
        if p.exists():
            idx[name.split("_")[0]] = json.loads(p.read_text())
    summary["index"] = idx
    summary["config"] = {"split": split, "limit": limit, "answer_model": settings().model, "extract_model": settings().extract_model, "verify_model": settings().verify_model, "questions_compared": len(common)}
    (d / "summary.json").write_text(json.dumps(summary, indent=1))

    pct = lambda x: "n/a" if x is None else f"{x * 100:.1f}%"
    money = lambda x: "n/a" if x is None else f"${x:.5f}"
    names = list(sys_rows)
    row = lambda label, fn: f"| {label} | " + " | ".join(fn(summary[s]) for s in names) + " |"
    lines = [
        f"# Clew vs vector RAG on MultiHop-RAG ({split}{f', {limit} questions' if limit else ''})",
        "",
        f"Same 609 articles, same answering model (`{settings().model}`), {len(common)} questions answered by every system.",
        "",
        "| | " + " | ".join(SYSTEMS[s] for s in names) + " |",
        "|---|" + "---:|" * len(names),
        row("**Accuracy, strict exact match**", lambda x: f"**{pct(x['acc_strict'])}**"),
        row("Accuracy, official metric (any shared word)", lambda x: pct(x["acc_official"])),
    ]
    for t in TYPES:
        if all(t in summary[s]["by_type"] for s in names):
            n = summary[names[0]]["by_type"][t]["n"]
            lines.append(row(f"· {t.replace('_query', '')} (strict, n={n})", lambda x, t=t: pct(x["by_type"][t]["acc_strict"])))
    lines += [
        row("Cost per question", lambda x: money(x["cost_per_q"])),
        row("Latency p50 / p95", lambda x: f"{x['latency_p50_ms']:,} / {x['latency_p95_ms']:,} ms" if x["latency_p50_ms"] is not None else "n/a"),
        row("Input tokens per question", lambda x: f"{x['tokens_in_per_q']:,.0f}"),
        row("Said \"insufficient\" on answerable questions", lambda x: pct(x["false_insufficient_rate"])),
        row("Errors", lambda x: str(x["errors"])),
        "",
        "## Index (one-time)",
        "",
    ]
    ci, ri = idx.get("clew", {}), idx.get("rag", {})
    if ci:
        lines.append(f"- Clew: {ci.get('articles')} articles → {ci.get('facts')} sourced facts, {ci.get('entities')} entities and {ci.get('mentions')} entity→article mentions in HydraDB, plus {ci.get('passages')} exact-quote passages. Extraction cost ${ci.get('index_cost_usd')}.")
    if ri:
        lines.append(f"- Vector RAG: {ri.get('chunks')} chunks (~256 tokens, with title/publisher/time headers) embedded with `{ri.get('embed_model')}`; cost ${ri.get('index_cost_usd')}.")
    lines += [
        "",
        "Clew's short answer is shown only when every claim it rests on passed the verifier; otherwise it answers \"Insufficient information\".",
        "Rerun with `make eval`. Metrics: `eval/score.py`. Split: `eval/data.py`.",
    ]
    (d / "report.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    return summary
