"""Exact-quote passages, searchable within graph scopes.

Each passage is a window of consecutive sentences cut from an article body by character offsets, so
a passage is always a verbatim quote. Search is BM25, optionally limited to one publisher, a
publication window, or the articles the graph says mention an entity. The scoping comes from the
graph and the article metadata, which is what plain chunk retrieval does not have.
"""

from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass

from .text import split_sentences

_STOP = set(
    "a an and are as at be been but by did do does for from had has have he her his i in into is it its of on or our she so than that the their them they this to was were what when which while who whom will with would you about after before also between both during more most other over such then there these those through under until up".split()
)
WIN, STRIDE = 3, 2


def tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+(?:'[a-z]+)?", text.lower()) if t not in _STOP and len(t) > 1]


def norm_pub(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower().replace(".com", ""))


@dataclass
class Passage:
    id: int
    source_id: str
    start: int
    end: int
    first: int  # first sentence index
    last: int
    text: str


class PassageIndex:
    def __init__(self, docs: list[dict]) -> None:
        self.docs = {d["id"]: d for d in docs}
        self.passages: list[Passage] = []
        self.by_doc: dict[str, list[int]] = defaultdict(list)
        postings: dict[str, list[tuple[int, int]]] = defaultdict(list)
        lengths = []
        for d in docs:
            body = d["body"]
            sents = split_sentences(body)
            starts = list(range(0, max(len(sents) - WIN + 1, 1), STRIDE))
            if sents and starts[-1] + WIN < len(sents):
                starts.append(len(sents) - WIN)
            for i in starts:
                w = sents[i : i + WIN]
                if not w:
                    continue
                p = Passage(len(self.passages), d["id"], w[0].start, w[-1].end, w[0].i, w[-1].i, body[w[0].start : w[-1].end])
                self.passages.append(p)
                self.by_doc[d["id"]].append(p.id)
                toks = tokens(d["title"] + " " + p.text) if i == 0 else tokens(p.text)
                lengths.append(len(toks))
                for t, c in Counter(toks).items():
                    postings[t].append((p.id, c))
        self.postings = dict(postings)
        self.len = lengths
        self.avg = (sum(lengths) / len(lengths)) if lengths else 1.0
        n = len(self.passages)
        self.idf = {t: math.log(1 + (n - len(ps) + 0.5) / (len(ps) + 0.5)) for t, ps in self.postings.items()}
        self.pub_keys = {norm_pub(d["publisher"]): d["publisher"] for d in docs}

    def publisher_match(self, q: str | None) -> set[str] | None:
        """Publishers whose name matches the query, loosely ("TechCrunch" ~ "TechCrunch.com")."""
        if not q:
            return None
        k = norm_pub(q)
        hit = {v for key, v in self.pub_keys.items() if k and (k == key or k in key or key in k)}
        return hit

    def docs_where(self, publisher: str | None = None, after: str | None = None, before: str | None = None, within: set[str] | None = None) -> list[str]:
        pubs = self.publisher_match(publisher)
        out = []
        for sid, d in self.docs.items():
            if pubs is not None and d["publisher"] not in pubs:
                continue
            if after and d["published_at"] < after:
                continue
            if before and d["published_at"] > before + ("T23:59:59" if len(before) == 10 else ""):
                continue
            if within is not None and sid not in within:
                continue
            out.append(sid)
        return out

    def search(self, query: str, *, docs: list[str] | None = None, boost: dict[str, set[int]] | None = None, k: int = 8, per_doc: int = 3) -> list[tuple[float, Passage]]:
        allowed = None if docs is None else set(docs)
        scores: dict[int, float] = defaultdict(float)
        k1, b = 1.4, 0.75
        for t in set(tokens(query)):
            idf = self.idf.get(t)
            if idf is None:
                continue
            for pid, tf in self.postings[t]:
                if allowed is not None and self.passages[pid].source_id not in allowed:
                    continue
                scores[pid] += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * self.len[pid] / self.avg))
        if boost:
            for pid in list(scores):
                p = self.passages[pid]
                sents = boost.get(p.source_id)
                if sents and any(p.first <= i <= p.last for i in sents):
                    scores[pid] *= 1.25
        ranked = sorted(scores.items(), key=lambda x: (-x[1], x[0]))
        out, count = [], Counter()
        for pid, s in ranked:
            p = self.passages[pid]
            if count[p.source_id] >= per_doc:
                continue
            count[p.source_id] += 1
            out.append((s, p))
            if len(out) >= k:
                break
        return out
