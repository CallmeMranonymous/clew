"""The Clew HTTP API. Shapes match web/lib/types.ts.

Every GET takes an optional `workspace` query parameter; without it, the default workspace is used.
"""

from __future__ import annotations

import logging
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import llm
from .ask import _resolve, ask
from .config import settings
from .docstore import DocStore
from .graph import FactRec, GraphService, View
from .ingest import Ingestor

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("clew.api")


class State:
    docs: DocStore
    graph: GraphService
    ingest: Ingestor


S = State()


@asynccontextmanager
async def lifespan(app: FastAPI):
    S.docs = DocStore()
    S.graph = GraphService(S.docs)
    S.ingest = Ingestor(S.docs, S.graph)
    yield
    await S.graph.close()


app = FastAPI(title="Clew API", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=list(settings().cors_origins), allow_origin_regex=r"https://clew(-[a-z0-9-]+)?\.vercel\.app", allow_methods=["*"], allow_headers=["*"])


def _ws(ws: str | None) -> str:
    ws = ws or settings().default_workspace
    if ws not in {w["id"] for w in S.docs.workspaces()}:
        raise HTTPException(404, f"Unknown workspace {ws!r}.")
    return ws


def _date(v: str | None, name: str) -> str | None:
    if v is None or v == "":
        return None
    import re

    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        raise HTTPException(422, f"{name} must be a date like 2024-03-31.")
    return v


def _pack(view: View, facts: list[FactRec], extra_entities: list[str] = ()) -> dict:
    ents = list(dict.fromkeys([x for f in facts for x in (f.from_, f.to)] + list(extra_entities)))
    srcs = sorted({f.source_id for f in facts}, key=lambda s: view.sources.get(s, {}).get("published_at", ""))
    return {"facts": [f.api() for f in facts], "entities": [view.entity_ref(e) for e in ents], "sources": [view.source_ref(s) for s in srcs]}


def _filter(view: View, as_of: str | None, known_at: str | None) -> list[FactRec]:
    if known_at:
        return view.visible(known_at=known_at)
    if as_of:
        return [f for f in view.facts.values() if f.start <= as_of]
    return list(view.facts.values())


class Guard:
    """Per-IP rate limit and a daily LLM spend cap for /ask (both off unless configured)."""

    def __init__(self) -> None:
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.day = ""
        self.spent = 0.0

    def _today(self) -> str:
        d = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        if d != self.day:
            self.day, self.spent = d, 0.0
        return d

    def check(self, ip: str) -> None:
        cfg = settings()
        if cfg.daily_budget_usd > 0:
            self._today()
            if self.spent >= cfg.daily_budget_usd:
                raise HTTPException(503, "This public demo has used today's model budget. It resets at 00:00 UTC; run Clew locally to keep asking.")
        if cfg.ask_per_minute > 0:
            now = time.monotonic()
            q = self.hits[ip]
            while q and now - q[0] > 60:
                q.popleft()
            if len(q) >= cfg.ask_per_minute:
                raise HTTPException(429, f"Up to {cfg.ask_per_minute} questions a minute. Try again shortly.")
            q.append(now)

    def spend(self, usd: float | None) -> None:
        self._today()
        self.spent += usd or 0.0


GUARD = Guard()


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "?")


@app.exception_handler(llm.ProviderUnavailable)
async def _provider_down(request: Request, exc: llm.ProviderUnavailable):
    # The provider's own text can echo request details; log it, don't return it.
    log.warning("model provider unavailable (%s): %s", exc.reason, exc)
    return JSONResponse({"detail": exc.public_message, "reason": exc.reason}, status_code=503)


@app.exception_handler(llm.LLMError)
async def _llm_failed(request: Request, exc: llm.LLMError):
    log.warning("model call failed: %s", exc)
    return JSONResponse({"detail": "The model call failed for this question. Try again, or rephrase it."}, status_code=502)


@app.api_route("/health", methods=["GET", "HEAD"])
async def health():
    cfg = settings()
    view = await S.graph.view(cfg.default_workspace)
    return {
        "ok": True,
        "store": cfg.store,
        "facts": len(view.facts),
        "entities": len(view.entities),
        "sources": len(view.sources),
        "ingest_enabled": cfg.ingest_enabled,
    }


@app.get("/workspaces")
async def workspaces():
    return S.docs.workspaces()


class AskBody(BaseModel):
    question: str
    as_of: str | None = None
    known_at: str | None = None
    workspace: str | None = None


@app.post("/ask")
async def post_ask(body: AskBody, request: Request):
    q = body.question.strip()
    if not q:
        raise HTTPException(422, "Ask a question.")
    if len(q) > 1000:
        raise HTTPException(422, "Questions are limited to 1,000 characters.")
    ws = _ws(body.workspace)
    GUARD.check(_client_ip(request))
    res = await ask(S.graph, ws, q, as_of=_date(body.as_of, "as_of"), known_at=_date(body.known_at, "known_at"))
    GUARD.spend(res.get("cost_usd"))
    return res


@app.get("/entities")
async def entities(q: str | None = None, workspace: str | None = None):
    view = await S.graph.view(_ws(workspace))
    if q is not None:
        return [{k: v for k, v in e.items() if k != "aliases"} for e in _resolve(view, q, 8)] if q.strip() else []
    counts = {eid: len(view.touching(eid)) for eid in view.entities}
    rows = [{**view.entity_ref(eid), "facts": n} for eid, n in counts.items() if n]
    return sorted(rows, key=lambda r: (-r["facts"], r["name"]))


@app.get("/entity/{eid:path}")
async def entity(eid: str, as_of: str | None = None, known_at: str | None = None, workspace: str | None = None):
    view = await S.graph.view(_ws(workspace))
    if eid not in view.entities:
        raise HTTPException(404, f"No entity {eid!r} in this workspace.")
    allowed = {f.id for f in _filter(view, _date(as_of, "as_of"), _date(known_at, "known_at"))}
    facts = sorted((f for f in view.touching(eid) if f.id in allowed), key=lambda f: (f.start, f.id))
    e = view.entities[eid]
    packed = _pack(view, facts)
    return {
        "entity": {**view.entity_ref(eid), "aliases": e.get("aliases", [])},
        "facts": packed["facts"],
        "sources": packed["sources"],
        "neighbours": [view.entity_ref(x) for x in dict.fromkeys(f.to if f.from_ == eid else f.from_ for f in facts)],
    }


@app.get("/neighbours")
async def neighbours(ids: str = Query(...), workspace: str | None = None):
    view = await S.graph.view(_ws(workspace))
    want = [i for i in ids.split(",") if i]
    facts = list({f.id: f for i in want for f in view.touching(i)}.values())
    return _pack(view, facts, [i for i in want if i in view.entities])


@app.get("/path")
async def path(from_: str = Query(..., alias="from"), to: str = Query(...), as_of: str | None = None, workspace: str | None = None):
    ws = _ws(workspace)
    view = await S.graph.view(ws)
    for x in (from_, to):
        if x not in view.entities:
            raise HTTPException(404, f"No entity {x!r} in this workspace.")
    as_of = _date(as_of, "as_of")
    paths = view.all_shortest_paths(from_, to, as_of=as_of)
    hydra = await S.graph.hydra_path(ws, from_, to, as_of=as_of)
    if hydra and all(i in view.facts for i in hydra) and hydra not in [[f.id for f in p] for p in paths]:
        paths.insert(0, [view.facts[i] for i in hydra])
    used = list({f.id: f for p in paths for f in p}.values())
    packed = _pack(view, used, [from_, to])
    return {"from": from_, "to": to, "paths": [[f.path_item() for f in p] for p in paths], "entities": packed["entities"], "sources": packed["sources"]}


@app.get("/diff")
async def diff(since: str, until: str, workspace: str | None = None):
    view = await S.graph.view(_ws(workspace))
    since, until = _date(since, "since"), _date(until, "until")
    rng = lambda d: bool(d) and since < d <= until
    facts = view.facts
    added = [f for f in facts.values() if rng(f.start)]
    retired = [f for f in facts.values() if f.status == "retired" and rng(f.valid_to)]
    revised = [(f, facts[f.superseded_by]) for f in retired if f.superseded_by in facts and rng(facts[f.superseded_by].start)]
    rev_ids = {x.id for pair in revised for x in pair}
    added = sorted((f for f in added if f.id not in rev_ids), key=lambda f: f.start)
    retired = sorted((f for f in retired if f.id not in rev_ids), key=lambda f: f.valid_to or "")
    allf = added + retired + [x for pair in revised for x in pair]
    packed = _pack(view, allf)
    return {
        "since": since,
        "until": until,
        "added": [f.api() for f in added],
        "revised": [{"before": a.api(), "after": b.api()} for a, b in revised],
        "retired": [f.api() for f in retired],
        "entities": packed["entities"],
        "sources": packed["sources"],
    }


@app.get("/timeline")
async def timeline(workspace: str | None = None):
    view = await S.graph.view(_ws(workspace))
    facts = sorted(view.facts.values(), key=lambda f: (f.start, f.id))
    events = []
    for f in facts:
        events.append({"date": f.start, "fact_id": f.id, "change": "added"})
        if f.valid_to:
            events.append({"date": f.valid_to, "fact_id": f.id, "change": "retired"})
    events.sort(key=lambda e: e["date"])
    return {**_pack(view, facts), "events": events}


def _source_doc(view: View, d: dict) -> dict:
    facts = sorted((f for f in view.facts.values() if f.source_id == d["id"]), key=lambda f: f.id)
    out = {"id": d["id"], "title": d["title"], "publisher": d["publisher"], "published_at": d["published_at"], "body": d["body"], "facts": [f.api() for f in facts], "ingest_status": "done"}
    if d.get("url"):
        out["url"] = d["url"]
    return out


@app.get("/sources")
async def sources(workspace: str | None = None):
    ws = _ws(workspace)
    view = await S.graph.view(ws)
    return [_source_doc(view, d) for d in S.docs.documents(ws)]


@app.get("/sources/{sid:path}")
async def source(sid: str, workspace: str | None = None):
    ws = _ws(workspace)
    d = S.docs.document(ws, sid)
    if not d:
        raise HTTPException(404, f"No source {sid!r} in this workspace.")
    return _source_doc(await S.graph.view(ws), d)


@app.get("/ingest")
async def jobs(workspace: str | None = None):
    return S.docs.jobs(_ws(workspace))


MAX_UPLOAD = 20 * 1024 * 1024


@app.post("/ingest")
async def post_ingest(request: Request, workspace: str | None = None):
    if not settings().ingest_enabled:
        raise HTTPException(403, "Adding sources is turned off on this public demo. Run Clew locally to ingest your own.")
    ws = _ws(workspace)
    ctype = request.headers.get("content-type", "")
    if ctype.startswith("multipart/form-data"):
        form = await request.form()
        files = form.getlist("files")
        if not files:
            raise HTTPException(422, "Attach at least one file as 'files'.")
        out = []
        for f in files:
            name = getattr(f, "filename", None) or "upload"
            if not name.lower().endswith((".pdf", ".html", ".htm", ".md", ".txt")):
                raise HTTPException(415, f"{name}: Clew reads PDF, HTML, Markdown and plain text.")
            data = await f.read()
            if len(data) > MAX_UPLOAD:
                raise HTTPException(413, f"{name} is larger than 20 MB.")
            meta = {k: str(form.get(k)) for k in ("title", "publisher", "published_at") if form.get(k)}
            out.append(S.ingest.upload(ws, name, data, meta))
        return out
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(422, "Send files as multipart, or JSON with 'rss' or 'url'.")
    out = []
    for key in ("url", "rss"):
        v = (body or {}).get(key)
        if v:
            if not str(v).startswith(("http://", "https://")):
                raise HTTPException(422, f"{key} must be an http(s) URL.")
            out.append(S.ingest.url(ws, v) if key == "url" else S.ingest.rss(ws, v))
    if not out:
        raise HTTPException(422, "Give a 'url' or an 'rss' feed.")
    return out
