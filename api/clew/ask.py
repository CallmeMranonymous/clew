"""Ask: plan over the graph, answer only from facts seen, then verify every claim against its quote.

The planner is a tool-using model. Its tools read the graph (entity lookup, facts about an entity,
paths through HydraDB, keyword search over quotes) and every call becomes a planner step the UI
shows. It ends by calling `final_answer` with claims, each citing fact handles it was shown.

The verifier is two gates:
1. Structural: a claim may cite only handles issued during this run; unknown handles fail it.
2. Entailment: a separate model call checks each claim against the quotes it cites.

The answer text is built from verified claims only. Nothing unverified reaches the user, and
`verification.passed` is true only when every claim made was verified.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field

from . import llm
from .config import settings
from .graph import FactRec, GraphService, View
from .ontology import REL_BY_TYPE, RELATIONS

ROUTES = {"lookup", "multi_hop", "temporal", "comparison", "aggregate", "unanswerable_check"}

SYSTEM = """You are Clew, an analyst's research tool over a graph built from news articles.
You answer only from what your tools return. Two kinds of evidence carry handles you can cite:
- Facts (F3): a typed relation between two entities, its exact source quote, the source's publisher and date, when it held
  (valid_from / valid_to, if a source says) and whether it is active or retired.
- Passages (P7): an exact quote from an article, with the article's publisher, title and publication time.
The graph also knows which articles mention each entity, and every article's publisher and publication time.

Method:
1. Resolve the entities in the question with find_entities (it also says how many articles mention each).
2. Gather evidence. facts_about for an entity's typed relations; find_paths for how two entities connect; search_articles for what
   articles say, scoped by publisher, entity and publication window when the question names them ("a TechCrunch article",
   "published after 10 October"); list_articles to see which articles a publisher or entity has, with times.
   Questions that name publishers usually need one search per publisher. Use as_of for "in March 2023" questions about facts.
3. Call final_answer once.

Answering rules:
- Every claim must cite the handles (F or P) of the evidence that states it, and must stand on those quotes and their metadata alone: a summary
  ("X is connected to Y through Z") must cite every fact in the chain. Prefer one claim per fact. A claim says no more than its quotes say: no places, titles, numbers or dates the quotes do not give,
  even ones you know to be true.
- Never fill a gap with outside knowledge or a guess. If a needed fact is not in the graph, list it under "missing"
  with a plain reason (what no source establishes), and answer only what is sourced.
- Status: "answered" when the sourced facts fully answer the question; "partial" when part is sourced and part missing;
  "refused" when the sources do not establish the answer (then claims may be empty, and "missing" says what is absent).
- Dates matter. A retired fact held only until its valid_to. A fact with no valid_from is undated: it cannot be placed before or after a date;
  say so and list it as missing for date filters.
- "missing" lists only what the question needs and no source gives: a relation between two entities (from_id, relation, to_id), or for a
  wider gap (a date, a figure) leave relation empty. Do not list things the question did not ask about. Reasons are for a reader: no handles.
- path_fact_handles: for connection questions, the chain of facts from one entity to the other, in order. Otherwise the facts the answer rests on.
- Claims answer the question asked and nothing else: no background the question did not ask for.
- Write claims like a careful news brief: short, plain English, names not ids, dates as "5 June 2023".
  Never mention handles, facts, the graph, "active"/"retired" or "the source says" in claim text. Gaps go in "missing", not in claims.
- Be fast: call independent tools in the same turn (e.g. resolve both entities at once, or search two publishers at once),
  and answer as soon as you have what you need.
- short_answer: the answer in as few words as possible: a name, a date, a number. For a yes/no question it is exactly "Yes" or "No".
  If the evidence does not establish the answer, status is "refused" and short_answer is "Insufficient information".
- answer_claims: the indices (from 0) of the claims the short answer rests on. Include a claim that states the conclusion itself
  (e.g. "Both reports say X, so the portrayal did not change"), citing every handle it draws on. The short answer is shown only if
  all of these claims verify against their quotes."""


def _tools() -> list[dict]:
    rel_enum = [r.type for r in RELATIONS]
    fn = lambda name, desc, props, req: {"type": "function", "function": {"name": name, "description": desc, "parameters": {"type": "object", "properties": props, "required": req}}}
    date = {"type": "string", "description": "YYYY-MM-DD; facts as they held on this date"}
    return [
        fn("find_entities", "Find entities by name or alias. Returns ids, names, types.", {"name": {"type": "string"}}, ["name"]),
        fn(
            "facts_about",
            "Sourced facts touching an entity, active and retired, with quotes and dates.",
            {
                "entity_id": {"type": "string"},
                "relation": {"type": "string", "enum": rel_enum},
                "direction": {"type": "string", "enum": ["out", "in", "both"], "description": "out: entity is the subject"},
                "as_of": date,
            },
            ["entity_id"],
        ),
        fn("find_paths", "Shortest chains of sourced facts connecting two entities (HydraDB shortest path, up to 4 hops).", {"from_id": {"type": "string"}, "to_id": {"type": "string"}, "as_of": date}, ["from_id", "to_id"]),
        fn("search_facts", "Keyword search over fact quotes, entity names and relation types.", {"query": {"type": "string"}, "relation": {"type": "string", "enum": rel_enum}}, ["query"]),
        fn(
            "search_articles",
            "Search article text for passages (exact quotes), optionally only in one publisher's articles, articles mentioning an entity, or a publication window.",
            {
                "query": {"type": "string", "description": "keywords: the claim or topic to find"},
                "publisher": {"type": "string", "description": "publisher name as in the question, e.g. TechCrunch"},
                "entity_id": {"type": "string", "description": "only articles that mention this entity"},
                "published_after": {"type": "string", "description": "YYYY-MM-DD or full ISO time"},
                "published_before": {"type": "string", "description": "YYYY-MM-DD or full ISO time"},
            },
            ["query"],
        ),
        fn(
            "list_articles",
            "List articles (publisher, publication time, title) by publisher, entity mentioned, or publication window.",
            {"publisher": {"type": "string"}, "entity_id": {"type": "string"}, "published_after": {"type": "string"}, "published_before": {"type": "string"}},
            [],
        ),
        fn(
            "final_answer",
            "Give the answer. Call exactly once.",
            {
                "status": {"type": "string", "enum": ["answered", "partial", "refused"]},
                "route": {"type": "string", "enum": sorted(ROUTES)},
                "claims": {"type": "array", "items": {"type": "object", "properties": {"text": {"type": "string"}, "fact_handles": {"type": "array", "items": {"type": "string"}, "description": "F and P handles"}}, "required": ["text", "fact_handles"]}},
                "short_answer": {"type": "string"},
                "answer_claims": {"type": "array", "items": {"type": "integer"}},
                "path_fact_handles": {"type": "array", "items": {"type": "string"}},
                "missing": {
                    "type": "array",
                    "items": {"type": "object", "properties": {"from_id": {"type": "string"}, "relation": {"type": "string", "description": "a relation type, or empty"}, "to_id": {"type": "string"}, "reason": {"type": "string"}}, "required": ["from_id", "relation", "to_id", "reason"]},
                },
            },
            ["status", "route", "claims", "path_fact_handles", "missing", "short_answer"],
        ),
    ]


VERIFY_SYSTEM = """You check an analyst tool's claims against the source quotes each claim cites.
A claim is supported only if the cited quotes, with their metadata (relation, dates, status, publisher, publication time), state everything
the claim says. Statements about which publisher reported something, or when, are supported by that metadata.
Dates in the claim must come from the cited metadata or quotes. Wording may differ; meaning may not. Any extra detail is unsupported.
A conclusion drawn by comparing or combining the cited quotes (that two reports agree or differ, that one was published after the other,
that the entity described in all of them is the same) is supported when it follows directly from them, without outside knowledge.
Reply with JSON: {"verdicts": [{"i": int, "supported": bool}]}"""


@dataclass
class Run:
    view: View
    as_of: str | None
    known_at: str | None
    handles: dict[str, str] = field(default_factory=dict)  # handle -> fact id
    by_fact: dict[str, str] = field(default_factory=dict)
    steps: list[dict] = field(default_factory=list)
    traversal: set[str] = field(default_factory=set)
    passages: dict[str, int] = field(default_factory=dict)  # P handle -> passage id
    by_passage: dict[int, str] = field(default_factory=dict)

    def phandle(self, pid: int) -> str:
        h = self.by_passage.get(pid)
        if h is None:
            h = f"P{len(self.passages) + 1}"
            self.passages[h] = pid
            self.by_passage[pid] = h
        return h

    def pline(self, pid: int) -> str:
        p = self.view.passages.passages[pid]
        d = self.view.passages.docs[p.source_id]
        return f'{self.phandle(pid)} | {d["publisher"]} | published {d["published_at"]} | "{d["title"]}" | "{p.text}"'

    def cited_line(self, h: str) -> str | None:
        if h in self.handles:
            return self.line(self.view.facts[self.handles[h]])
        if h in self.passages:
            return self.pline(self.passages[h])
        return None

    def handle(self, f: FactRec) -> str:
        h = self.by_fact.get(f.id)
        if h is None:
            h = f"F{len(self.handles) + 1}"
            self.handles[h] = f.id
            self.by_fact[f.id] = h
        return h

    def name(self, eid: str) -> str:
        return self.view.entity_ref(eid)["name"]

    def status_at(self, f: FactRec) -> tuple[str, str | None]:
        """Status and end date as the archive stood at known_at (later retirements not yet known)."""
        if self.known_at and f.valid_to and f.valid_to > self.known_at:
            return "active", None
        return f.status, f.valid_to

    def line(self, f: FactRec) -> str:
        status, vto = self.status_at(f)
        src = self.view.source_ref(f.source_id)
        when = f"valid_from {f.valid_from or 'undated'}" + (f", valid_to {vto}" if vto else "")
        extra = " (retracted by a correction)" if f.retracted_by and status == "retired" else ""
        return f'{self.handle(f)} | {self.name(f.from_)} [{f.from_}] —{f.rel}→ {self.name(f.to)} [{f.to}] | {when} | {status}{extra} | {src["publisher"]}, {f.published_at} | "{f.quote}"'

    def pool(self, as_of: str | None = None) -> list[FactRec]:
        facts = self.view.visible(known_at=self.known_at) if self.known_at else list(self.view.facts.values())
        a = as_of or self.as_of
        if a:
            facts = [f for f in facts if f.start <= a]  # keep retired ones: they show what changed
        return facts


def _resolve(view: View, q: str, limit: int = 8) -> list[dict]:
    qn = q.lower().strip()
    toks = [t for t in re.split(r"[^a-z0-9]+", qn) if len(t) > 1]
    scored = []
    for eid, e in view.entities.items():
        names = [e["name"].lower(), *[a.lower() for a in e.get("aliases", [])]]
        if qn in names or eid == q:
            s = 100
        elif any(qn in n or n in qn for n in names):
            s = 60
        else:
            s = sum(10 for t in toks if any(t in n for n in names))
        if s:
            scored.append((s, eid))
    scored.sort(key=lambda x: (-x[0], x[1]))
    return [{**view.entity_ref(eid), "aliases": view.entities[eid].get("aliases", [])} for _, eid in scored[:limit]]


async def _call_tool(run: Run, gs: GraphService, ws: str, name: str, args: dict) -> str:
    v = run.view
    if name == "find_entities":
        q = str(args.get("name", ""))
        run.steps.append({"op": "resolve_entity", "label": f"resolve {q}"})
        hits = _resolve(v, q)
        for h in hits:
            h["facts"] = len(v.touching(h["id"]))
            h["articles"] = len(v.mentions.get(h["id"], {}))
        return json.dumps(hits) if hits else f"No entity matches {q!r}. Try search_articles."

    if name == "facts_about":
        eid = str(args.get("entity_id", ""))
        if eid not in v.entities:
            hits = _resolve(v, eid, 1)
            if not hits:
                return f"Unknown entity {eid!r}. Use find_entities first."
            eid = hits[0]["id"]
        rel, direction, as_of = args.get("relation"), args.get("direction") or "both", args.get("as_of")
        arrow = {"out": "→", "in": "←", "both": "↔"}[direction if direction in ("out", "in", "both") else "both"]
        run.steps.append({"op": "follow_relation", "label": f"follow {rel or 'all relations'} {arrow} {run.name(eid)}"})
        if as_of:
            run.steps.append({"op": "filter_date", "label": f"filter as_of {as_of}"})
        pool = {f.id for f in run.pool(as_of)}
        out = []
        for f in v.touching(eid):
            if f.id not in pool or (rel and f.rel != rel):
                continue
            if direction == "out" and f.from_ != eid or direction == "in" and f.to != eid:
                continue
            out.append(f)
        if not out:
            return f"No sourced facts{' of type ' + rel if rel else ''} for {run.name(eid)}{' as of ' + as_of if as_of else ''}."
        return "\n".join(run.line(f) for f in out[:40])

    if name == "find_paths":
        a, b, as_of = str(args.get("from_id", "")), str(args.get("to_id", "")), args.get("as_of") or run.as_of
        for x in (a, b):
            if x not in v.entities:
                return f"Unknown entity {x!r}. Use find_entities first."
        run.steps.append({"op": "find_path", "label": f"find path {run.name(a)} → {run.name(b)}, depth ≤ 4"})
        hydra = await gs.hydra_path(ws, a, b, as_of=as_of if not run.known_at else None)
        run.traversal.add("hydradb shortest path")
        paths = v.all_shortest_paths(a, b, as_of=as_of, known_at=run.known_at)
        if hydra and all(i in v.facts for i in hydra):
            hp = [v.facts[i] for i in hydra]
            if [f.id for f in hp] not in [[f.id for f in p] for p in paths]:
                paths.insert(0, hp)
        if not paths:
            return f"No chain of sourced facts connects {run.name(a)} and {run.name(b)} within 4 hops."
        return "\n\n".join(f"Path {i + 1}:\n" + "\n".join(run.line(f) for f in p) for i, p in enumerate(paths[:4]))

    if name == "search_facts":
        q, rel = str(args.get("query", "")), args.get("relation")
        run.steps.append({"op": "search", "label": f"search facts “{q}”"})
        toks = [t for t in re.split(r"[^a-z0-9]+", q.lower()) if len(t) > 2]
        scored = []
        for f in run.pool():
            if rel and f.rel != rel:
                continue
            hay = f"{f.quote} {run.name(f.from_)} {run.name(f.to)} {f.rel.replace('_', ' ')}".lower()
            s = sum(1 for t in toks if t in hay)
            if s:
                scored.append((s, f))
        scored.sort(key=lambda x: (-x[0], x[1].id))
        return "\n".join(run.line(f) for _, f in scored[:15]) or "No facts match."

    if name in ("search_articles", "list_articles"):
        idx = v.passages
        eid = args.get("entity_id") or None
        within = None
        if eid:
            if eid not in v.entities:
                hits = _resolve(v, str(eid), 1)
                eid = hits[0]["id"] if hits else None
            within = set(v.mentions.get(eid, {})) if eid else set()
        pub, after, before = args.get("publisher") or None, args.get("published_after") or None, args.get("published_before") or None
        if run.known_at:
            before = min(before, run.known_at) if before else run.known_at
        docs = idx.docs_where(pub, after, before, within)
        scope = ", ".join(x for x in [f"publisher {pub}" if pub else "", f"mentioning {run.name(eid)}" if eid else "", f"after {after}" if after else "", f"before {before}" if before else ""] if x)
        if pub and not idx.publisher_match(pub):
            return f"No publisher matches {pub!r}. Publishers: {', '.join(sorted(set(d['publisher'] for d in idx.docs.values()))[:60])}"
        if name == "list_articles":
            run.steps.append({"op": "list_articles", "label": f"list articles{' · ' + scope if scope else ''}"})
            rows = sorted((idx.docs[s] for s in docs), key=lambda d: d["published_at"])
            if not rows:
                return "No articles in that scope."
            return "\n".join(f'{d["publisher"]} | published {d["published_at"]} | "{d["title"]}"' for d in rows[:40]) + (f"\n... {len(rows) - 40} more" if len(rows) > 40 else "")
        q = str(args.get("query", ""))
        run.steps.append({"op": "search", "label": f"search articles “{q[:60]}”{' · ' + scope if scope else ''}"})
        run.traversal.add("entity → article mentions" if eid else "article index")
        boost = v.mentions.get(eid) if eid else None
        boost = {k: set(x) for k, x in boost.items()} if boost else None
        hits = idx.search(q, docs=docs if (pub or eid or after or before) else None, boost=boost, k=8)
        if not hits:
            return f"No passages match{' in ' + scope if scope else ''}."
        return "\n".join(run.pline(p.id) for _, p in hits)

    return f"Unknown tool {name}."


async def ask(gs: GraphService, ws: str, question: str, as_of: str | None = None, known_at: str | None = None) -> dict:
    s = settings()
    usage = llm.start_usage()
    view = await gs.view(ws)
    run = Run(view=view, as_of=as_of, known_at=known_at)
    tools = _tools()

    date_note = f"\nThe analyst has set the date to {as_of} (as_of: answer for the world on that date)." if as_of else ""
    if known_at:
        date_note = f"\nThe analyst has set known_at {known_at}: answer as the archive stood on that date; later reports are hidden."
    messages: list[dict] = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": f"Today is {time.strftime('%Y-%m-%d')}.{date_note}\n\nQuestion: {question}"}]

    final: dict | None = None
    verdicts: list[bool] | None = None
    revised = False
    for step in range(s.max_planner_steps + 1):
        last = step == s.max_planner_steps - 1
        out = await llm.complete(
            s.model, messages, tools=tools,
            tool_choice={"type": "function", "function": {"name": "final_answer"}} if last else "auto",
            max_tokens=2000,
        )
        calls = out["tool_calls"]
        if not calls:
            messages.append({"role": "assistant", "content": out["content"] or ""})
            messages.append({"role": "user", "content": "Use the tools, then call final_answer."})
            continue
        messages.append({"role": "assistant", "content": out["content"] or None, "tool_calls": [{"id": c["id"], "type": "function", "function": {"name": c["name"], "arguments": json.dumps(c["arguments"])}} for c in calls]})
        final = None
        for c in calls:
            if c["name"] == "final_answer":
                final = c["arguments"]
                result = "ok"
                claims = [x for x in final.get("claims") or [] if isinstance(x, dict)]
                verdicts = await _verify(run, claims) if claims else []
                basis = _basis(final, claims)
                failed = [i for i in basis if not verdicts[i]]
                if failed and not revised and step < s.max_planner_steps:
                    # One revision: tell the planner which claims did not hold against their quotes.
                    revised = True
                    run.steps.append({"op": "verify", "label": f"verifier rejected {len(failed)} claim{'s' if len(failed) > 1 else ''}; revising"})
                    result = (
                        "Verification failed for these claims; their quotes do not state everything they say:\n"
                        + "\n".join(f"[{i}] {claims[i].get('text', '')}" for i in failed)
                        + "\nRewrite them to say only what the cited quotes state (drop details the quotes do not give), cite more evidence, "
                        "or change the answer. Then call final_answer again with the full answer."
                    )
                    final = None
            else:
                result = await _call_tool(run, gs, ws, c["name"], c["arguments"])
            messages.append({"role": "tool", "tool_call_id": c["id"], "content": result})
        if final is not None:
            break

    if final is None:
        final, verdicts = {"status": "refused", "route": "unanswerable_check", "claims": [], "path_fact_handles": [], "missing": []}, []
    return await _assemble(run, question, final, verdicts or [], usage, gs.store.__class__.__name__)


def _basis(final: dict, claims: list[dict]) -> list[int]:
    """The claims the short answer rests on (all claims when the planner does not say)."""
    return [i for i in final.get("answer_claims") or [] if isinstance(i, int) and 0 <= i < len(claims)] or list(range(len(claims)))


async def _verify(run: Run, claims: list[dict]) -> list[bool]:
    items, results = [], [False] * len(claims)
    for i, c in enumerate(claims):
        lines = [run.cited_line(h) for h in c.get("fact_handles") or []]
        if not lines or any(x is None for x in lines) or not str(c.get("text", "")).strip():
            continue  # structural failure: no citation, or a handle this run never issued
        items.append({"i": i, "claim": c["text"], "cited": lines})
    if not items:
        return results
    out = await llm.complete(settings().verify_model, [{"role": "system", "content": VERIFY_SYSTEM}, {"role": "user", "content": json.dumps(items, ensure_ascii=False, indent=1)}], json_mode=True, max_tokens=2000)
    try:
        for v in llm.parse_json(out["content"]).get("verdicts", []):
            if isinstance(v, dict) and isinstance(v.get("i"), int) and 0 <= v["i"] < len(results):
                results[v["i"]] = bool(v.get("supported"))
    except (llm.LLMError, json.JSONDecodeError):
        pass
    return results


def _chain(facts: list[FactRec]) -> list[FactRec]:
    """Order facts into a connected chain when they form one; otherwise keep the given order."""
    if len(facts) < 2:
        return facts
    ends = lambda f: {f.from_, f.to}
    for start in facts:
        chain, left = [start], [f for f in facts if f is not start]
        while left:
            nxt = next((f for f in left if ends(f) & ends(chain[-1]) and not (len(chain) > 1 and ends(f) & ends(chain[-2]) == ends(chain[-1]) & ends(chain[-2]))), None)
            if nxt is None:
                break
            chain.append(nxt)
            left.remove(nxt)
        if not left:
            return chain
    return facts


async def _assemble(run: Run, question: str, final: dict, ok: list[bool], usage: llm.Usage, store_name: str) -> dict:
    view = run.view
    claims = [c for c in final.get("claims") or [] if isinstance(c, dict)]
    run.steps.append({"op": "verify", "label": f"verify {sum(ok)}/{len(claims)} claims" if claims else "no claims to verify"})
    kept = [c for c, good in zip(claims, ok) if good]

    status = final.get("status") if final.get("status") in ("answered", "partial", "refused") else "refused"
    if claims and not kept:
        status = "refused"
    elif len(kept) < len(claims) and status == "answered":
        status = "partial"
    if status != "refused" and not kept:
        status = "refused"

    cited: list[str] = []
    cited_passages: list[int] = []
    for c in kept:
        for h in c.get("fact_handles") or []:
            if h in run.handles and run.handles[h] not in cited:
                cited.append(run.handles[h])
            elif h in run.passages and run.passages[h] not in cited_passages:
                cited_passages.append(run.passages[h])
    path_ids = [run.handles[h] for h in final.get("path_fact_handles") or [] if h in run.handles]
    # The path shows only verified ground: facts cited by a verified claim.
    path_ids = [i for i in path_ids if i in cited] or cited
    path_facts = _chain([view.facts[i] for i in dict.fromkeys(path_ids)]) if status != "refused" else []

    missing = []
    for m in final.get("missing") or []:
        if not isinstance(m, dict) or not str(m.get("reason", "")).strip():
            continue
        a, b = str(m.get("from_id", "")), str(m.get("to_id", ""))
        rel = str(m.get("relation", "")).upper()
        reason = re.sub(r"\s*\(?\bF\d+\b\)?,?", "", str(m["reason"])).strip()
        missing.append({"from": a if a in view.entities else "", "rel": rel if rel in REL_BY_TYPE else "", "to": b if b in view.entities else "", "reason": reason})
    if status == "refused" and not missing:
        missing.append({"from": "", "rel": "", "to": "", "reason": "No sourced fact found by the planner answers this question."})

    # Context: sourced edges around the answer, labelled for what they are.
    on_path = {f.id for f in path_facts}
    focus = {f.from_ for f in path_facts} | {f.to for f in path_facts} | {m["from"] for m in missing} | {m["to"] for m in missing}
    context: list[dict] = []

    def add(f: FactRec, kind: str) -> None:
        if f.id in on_path or any(c["id"] == f.id for c in context) or len(context) >= 8:
            return
        d = {**f.path_item(), "id": f.id, "kind": kind}
        if kind == "retired":
            if f.superseded_by:
                d["superseded_by"] = f.superseded_by
            if f.valid_to:
                d["retired_at"] = f.valid_to
        context.append(d)

    for m in missing:
        for f in view.out.get(m["from"], []):
            fr = view.facts[f]
            if fr.rel == m["rel"] and fr.to == m["to"]:
                add(fr, "undated" if not fr.valid_from else "secondary")
    for fid in cited:
        add(view.facts[fid], "direct")
    seen_ids = set(run.handles.values())
    for fid in sorted(seen_ids):
        f = view.facts[fid]
        if f.status == "retired" and ({f.from_, f.to} & focus):
            add(f, "retired")
    for fid in sorted(seen_ids):
        f = view.facts[fid]
        if {f.from_, f.to} & focus:
            add(f, "secondary")

    ent_ids = []
    for f in path_facts + [view.facts[c["id"]] for c in context]:
        ent_ids += [f.from_, f.to]
    ent_ids += [x for m in missing for x in (m["from"], m["to"]) if x]
    idx = view.passages
    citations = []
    for pid in cited_passages:
        p = idx.passages[pid]
        d = idx.docs[p.source_id]
        citations.append({"id": len(citations), "source_id": p.source_id, "quote": p.text, "published_at": d["published_at"], "start": p.start, "end": p.end})
    cite_of = {pid: i for i, pid in enumerate(cited_passages)}
    # Each verified claim with what it cites, so the UI can mark every sentence with its own evidence.
    claim_out = []
    if status != "refused":
        for c in kept:
            hs = c.get("fact_handles") or []
            claim_out.append({
                "text": c["text"].strip().rstrip(".") + ".",
                "fact_ids": [run.handles[h] for h in hs if h in run.handles],
                "citations": [cite_of[run.passages[h]] for h in hs if h in run.passages],
            })
    src_ids = list(dict.fromkeys([f.source_id for f in path_facts] + [c["source_id"] for c in citations] + [c["source_id"] for c in context]))

    answer = " ".join(c["text"].strip().rstrip(".") + "." for c in kept) if status != "refused" else ""
    # The short answer stands only on verified claims: every claim it rests on must have passed.
    basis = _basis(final, claims)
    backed = status != "refused" and bool(basis) and all(ok[i] for i in basis)
    short = str(final.get("short_answer") or "").strip() if backed else "Insufficient information"
    tiers = {
        "graph": "hydradb" if store_name.startswith("HydraDB") else "sqlite",
        "extraction": "llm + grounding + verifier",
        "traversal": ", ".join(sorted(run.traversal)) or "fact index",
        "verification": "llm entailment",
    }
    if usage.cached_calls:
        tiers["llm_cache"] = f"{usage.cached_calls} of {usage.calls} model calls served from cache"
    return {
        "question": question,
        "answer": answer,
        "short_answer": short,
        "short_answer_unchecked": str(final.get("short_answer") or "").strip(),
        "claims": claim_out,
        "citations": citations,
        "status": status,
        "route": final.get("route") if final.get("route") in ROUTES else ("unanswerable_check" if status == "refused" else "lookup"),
        "path": [f.path_item() for f in path_facts],
        "sources": [view.source_ref(s) for s in src_ids],
        "entities": [view.entity_ref(e) for e in dict.fromkeys(ent_ids)],
        "context": context,
        "missing": missing,
        "verification": {"passed": bool(claims) and len(kept) == len(claims) or (not claims and status == "refused"), "claims_verified": len(kept), "claims_total": len(claims)},
        "planner_steps": run.steps,
        "tiers": tiers,
        "cost_usd": round(usage.cost_usd, 6) if usage.cost_known else None,
        "latency_ms": round(usage.latency_ms),
        "tokens": {"in": usage.tokens_in, "out": usage.tokens_out},
    }
