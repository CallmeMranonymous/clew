"""The graph: SelfGraph over HydraDB, and Clew's fact view on top of it.

Writes go through SelfGraph (`insert.text` with grounded `facts=`), so HydraDB holds every entity,
relation, evidence span and relation version. Supersession is SelfGraph's: the ontology marks
functional relations (one CEO per company) and `contradiction="supersede"` retires the older fact.

Reads for the UI come from a per-workspace fact view rebuilt after each ingest: one record per
relation, with its first sourced quote, its validity window in world time and its status. Paths use
HydraDB's shortest path through SelfGraph, plus an all-shortest-paths search over the view so the
finder can show more than one route.
"""

from __future__ import annotations

import asyncio
import pickle
import re
from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from selfgraph import SelfGraph
from selfgraph.models import EntityInput, EvidenceInput, Extraction, RelationInput

from .config import settings
from .docstore import DocStore
from .extract import Entity, ExtractionResult
from .ontology import ARTICLE, INTERNAL_RELS, MENTIONED_IN, selfgraph_schema
from .passages import PassageIndex
from .text import split_sentences

PAGE = 1000
VIEW_VERSION = 1


def article_id(source_id: str) -> str:
    from selfgraph.ids import entity_id

    return entity_id(ARTICLE, source_id)


def make_store():
    s = settings()
    if s.store == "hydradb":
        from selfgraph import HydraDBStore

        return HydraDBStore(s.hydradb_uri, auth=("neo4j", s.hydradb_token))
    from selfgraph import SQLiteStore

    return SQLiteStore(str(s.data_dir / "graph.sqlite"))


def _d(v: Any) -> str | None:
    if v is None:
        return None
    if isinstance(v, (datetime, date)):
        return v.isoformat()[:10]
    return str(v)[:10]


@dataclass
class FactRec:
    id: str
    from_: str
    rel: str
    to: str
    source_id: str
    quote: str
    phrase: str | None
    published_at: str
    valid_from: str | None
    valid_to: str | None
    status: str
    superseded_by: str | None
    sources: list[str] = field(default_factory=list)
    ended_by: str | None = None
    retracted_by: str | None = None

    @property
    def start(self) -> str:
        """When the fact began to hold, for as_of filtering: the stated date, else first report."""
        return self.valid_from or self.published_at

    def holds(self, as_of: str | None) -> bool:
        if as_of is None:
            return self.status == "active"
        if self.start > as_of:
            return False
        if self.retracted_by:
            return False  # never true; a retraction removes it from world time entirely
        return not (self.valid_to and self.valid_to <= as_of)

    def known(self, known_at: str | None) -> bool:
        """What the archive said on that date: reported by then, not yet retired or retracted by a later report."""
        if known_at is None:
            return self.status == "active"
        if self.published_at > known_at:
            return False
        return not (self.status == "retired" and self.valid_to and self.valid_to <= known_at)

    def api(self) -> dict:
        d = {
            "id": self.id,
            "from": self.from_,
            "rel": self.rel,
            "to": self.to,
            "source_id": self.source_id,
            "quote": self.quote,
            "published_at": self.published_at,
            "status": self.status,
        }
        for k in ("phrase", "valid_from", "valid_to", "superseded_by"):
            v = getattr(self, k)
            if v:
                d[k] = v
        return d

    def path_item(self, reverse: bool = False) -> dict:
        d = {"from": self.from_, "rel": self.rel, "to": self.to, "source_id": self.source_id, "quote": self.quote, "published_at": self.published_at, "fact_id": self.id}
        if self.phrase:
            d["phrase"] = self.phrase
        return d


@dataclass
class View:
    facts: dict[str, FactRec]
    entities: dict[str, dict]
    sources: dict[str, dict]
    out: dict[str, list[str]]
    inc: dict[str, list[str]]
    mentions: dict[str, dict[str, list[int]]] = field(default_factory=dict)
    passages: PassageIndex | None = None

    def touching(self, eid: str) -> list[FactRec]:
        return [self.facts[i] for i in self.out.get(eid, []) + self.inc.get(eid, [])]

    def visible(self, as_of: str | None = None, known_at: str | None = None) -> list[FactRec]:
        if known_at:
            return [f for f in self.facts.values() if f.known(known_at)]
        if as_of:
            return [f for f in self.facts.values() if f.holds(as_of)]
        return list(self.facts.values())

    def entity_ref(self, eid: str) -> dict:
        e = self.entities.get(eid)
        if e:
            return {"id": eid, "name": e["name"], "type": e["type"]}
        return {"id": eid, "name": eid.split(":", 1)[-1].replace("-", " ").title(), "type": eid.split(":", 1)[0]}

    def source_ref(self, sid: str) -> dict:
        s = self.sources.get(sid)
        if not s:
            return {"id": sid, "title": sid, "publisher": "unknown", "published_at": ""}
        d = {"id": sid, "title": s["title"], "publisher": s["publisher"], "published_at": s["published_at"]}
        if s.get("url"):
            d["url"] = s["url"]
        return d

    def all_shortest_paths(self, a: str, b: str, *, max_depth: int = 4, as_of: str | None = None, known_at: str | None = None, limit: int = 6) -> list[list[FactRec]]:
        """Every shortest path (undirected) between two entities through facts visible at the date."""
        ok = {f.id for f in self.visible(as_of, known_at)} if (as_of or known_at) else {f.id for f in self.facts.values() if f.status == "active"}
        adj: dict[str, list[tuple[str, str]]] = defaultdict(list)
        for f in self.facts.values():
            if f.id in ok:
                adj[f.from_].append((f.to, f.id))
                adj[f.to].append((f.from_, f.id))
        dist = {a: 0}
        parents: dict[str, list[tuple[str, str]]] = defaultdict(list)
        q = deque([a])
        while q:
            u = q.popleft()
            if u == b or dist[u] >= max_depth:
                continue
            for v, fid in adj[u]:
                if v not in dist:
                    dist[v] = dist[u] + 1
                    q.append(v)
                if dist[v] == dist[u] + 1:
                    parents[v].append((u, fid))
        if b not in dist:
            return []
        paths: list[list[str]] = []

        def walk(node: str, acc: list[str]) -> None:
            if len(paths) >= limit:
                return
            if node == a:
                paths.append(list(reversed(acc)))
                return
            for p, fid in sorted(parents[node]):
                walk(p, acc + [fid])

        walk(b, [])
        return [[self.facts[i] for i in p] for p in paths]


class GraphService:
    def __init__(self, docs: DocStore) -> None:
        self.docs = docs
        self.store = make_store()
        self._graphs: dict[str, SelfGraph] = {}
        self._views: dict[str, View] = {}
        self._locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        self._known: dict[str, dict[str, Entity]] = {}

    async def graph(self, ws: str) -> SelfGraph:
        g = self._graphs.get(ws)
        if g is None:
            g = SelfGraph(self.store, namespace=ws, schema=selfgraph_schema(), schema_mode="warn", resolver="exact", contradiction="supersede")
            await g.__aenter__()
            self._graphs[ws] = g
        return g

    async def close(self) -> None:
        for g in self._graphs.values():
            await g.__aexit__(None, None, None)
        self._graphs.clear()

    def lock(self, ws: str) -> asyncio.Lock:
        return self._locks[ws]

    # ---------- writes ----------

    async def write(self, ws: str, doc: dict, ex: ExtractionResult) -> dict:
        """Write one article's grounded facts. Caller holds the workspace lock."""
        g = await self.graph(ws)
        sid = doc["id"]
        pub = doc["published_at"][:10]
        await self.known_entities(ws)  # load the name index once, before this write updates it

        async def stored(frm: str, rel: str, to: str, active_only: bool = True) -> str | None:
            """Look the relation up in the graph store itself (no view rebuild during ingest)."""
            page = await g.relations.list(from_entity=frm, type=rel, to_entity=to, limit=5, include_invalidated=not active_only)
            for r in page.items:
                if not active_only or (r.is_current and not (r.properties or {}).get("ended")):
                    return r.id
            return None

        def evidence(f) -> list[EvidenceInput]:
            return [EvidenceInput(source_id=sid, quote=f.sentence.text, start_offset=f.phrase_start, end_offset=f.phrase_end)]

        # Ended roles ("replacing X", "former chair"): mark the stored relation ended rather than restating it,
        # so a restatement can never retire the new holder. With no stored relation, record it as ended.
        current = []
        ended_updates = 0
        for f in ex.facts:
            if not f.ended:
                current.append(f)
                continue
            existing = await stored(f.from_id, f.rel, f.to_id)
            props = {"ended": True, "ended_source": sid, "ended_on": f.valid_to or pub, "ended_start": f.phrase_start, "ended_end": f.phrase_end}
            if existing:
                await g.relations.update(existing, set_properties=props)
            elif await stored(f.from_id, f.rel, f.to_id, active_only=False):
                pass  # already retired (superseded or ended): nothing to mark
            else:
                await g.relations.create(
                    f.from_id, f.rel, f.to_id,
                    properties={**props, **({"stated_from": f.valid_from} if f.valid_from else {})},
                    event_time=f.valid_from or None,
                    evidence=evidence(f),
                    contradiction="off",
                    placeholders=True,
                )
                for eid in (f.from_id, f.to_id):
                    e = ex.entities.get(eid)
                    if e:
                        await self._ensure_entity(g, e)
            ended_updates += 1

        article = article_id(sid)
        first_quote = {}
        sents = split_sentences(doc["body"]) if ex.mentions else []
        for eid, idx in ex.mentions.items():
            s0 = sents[idx[0]]
            first_quote[eid] = EvidenceInput(source_id=sid, quote=s0.text, start_offset=s0.start, end_offset=s0.end)
        extraction = Extraction(
            entities=[EntityInput(id=e.id, type=e.type, name=e.name, aliases=e.aliases) for e in ex.entities.values()]
            + [EntityInput(id=article, type=ARTICLE, name=sid, properties={"title": doc["title"], "publisher": doc["publisher"], "published_at": doc["published_at"]})],
            relations=[
                RelationInput(from_entity=eid, type=MENTIONED_IN, to_entity=article, event_time=pub, properties={"sentences": idx[:200]}, evidence=[first_quote[eid]])
                for eid, idx in ex.mentions.items()
                if eid in ex.entities
            ]
            + [
                RelationInput(
                    from_entity=f.from_id,
                    type=f.rel,
                    to_entity=f.to_id,
                    event_time=f.valid_from or pub,
                    properties={k: v for k, v in {"stated_from": f.valid_from, "stated_to": f.valid_to}.items() if v},
                    evidence=evidence(f),
                )
                for f in current
            ],
        )
        res = await g.insert.text(
            doc["body"],
            source_id=sid,
            event_time=pub,
            metadata={"title": doc["title"], "publisher": doc["publisher"], "published_at": pub, "url": doc.get("url") or ""},
            facts=extraction,
            contradiction="supersede",
            force=True,
        )

        # Corrections: the earlier relation is marked retracted by this source, never deleted.
        retracted = 0
        written = {(r.from_entity, r.type, r.to_entity): r.id for r in res.relations}
        names: dict[str, str] = {}
        for e in list(self._known.get(ws, {}).values()) + list(ex.entities.values()):
            for n in [e.name, *e.aliases]:
                names.setdefault(n.strip().lower(), e.id)
        rid = lambda n: names.get(n.strip().lower())
        for c in ex.corrections:
            a, b = rid(c.from_name), rid(c.to_name)
            target = await stored(a, c.rel, b, active_only=False) if a and b else None
            if not target:
                continue
            props: dict = {"retracted_by": sid, "retracted_on": pub, "retract_start": c.sentence.start, "retract_end": c.sentence.end}
            if c.replaced_by:
                key = (rid(c.replaced_by[0]), c.replaced_by[1], rid(c.replaced_by[2]))
                if key in written:
                    props["replaced_by"] = written[key]
            try:
                await g.relations.update(target, set_properties=props)
                retracted += 1
            except Exception:
                pass  # the relation was already retired by a later fact; the retraction changes nothing shown

        self._views.pop(ws, None)
        known = self._known.setdefault(ws, {})
        for e in ex.entities.values():
            known[e.id] = e
        return {
            "relations_written": len(res.relations),
            "entities_written": len(res.entities),
            "ended": ended_updates,
            "retracted": retracted,
            "warnings": [w.code for w in res.warnings],
        }

    async def has_article(self, ws: str, source_id: str) -> bool:
        g = await self.graph(ws)
        try:
            return await g.entities.get(article_id(source_id)) is not None
        except Exception:
            return False

    async def _ensure_entity(self, g: SelfGraph, e: Entity) -> None:
        try:
            await g.entities.update(e.id, name=e.name, type=e.type)
        except Exception:
            try:
                await g.entities.create(e.type, e.name, aliases=e.aliases, id=e.id)
            except Exception:
                pass

    # ---------- reads ----------

    async def known_entities(self, ws: str) -> list[Entity]:
        """Entities for resolution hints, kept in memory and updated on write, so ingest never rebuilds the view."""
        if ws not in self._known:
            v = await self.view(ws)
            self._known[ws] = {k: Entity(id=k, type=e["type"].capitalize(), name=e["name"], aliases=e.get("aliases", [])) for k, e in v.entities.items()}
        return list(self._known[ws].values())

    async def view(self, ws: str) -> View:
        v = self._views.get(ws)
        if v is None:
            v = self._load_snapshot(ws)
        if v is None:
            v = await self._build_view(ws)
            self._save_snapshot(ws, v)
        self._views[ws] = v
        return v

    # Reading every relation back through SelfGraph is slow on large graphs (seconds per page), so the
    # built view is snapshotted to disk and reused until the workspace's documents change.
    def _stamp(self, ws: str) -> str:
        row = self.docs.db.execute("select count(*), coalesce(max(ingested_at), '') from documents where workspace = ?", (ws,)).fetchone()
        return f"{VIEW_VERSION}:{row[0]}:{row[1]}:{settings().store}"

    def _snapshot_path(self, ws: str):
        return settings().data_dir / "views" / f"{re.sub(r'[^a-zA-Z0-9_-]', '_', ws)}.pkl"

    def _load_snapshot(self, ws: str) -> View | None:
        p = self._snapshot_path(ws)
        if not p.exists():
            return None
        try:
            stamp, v = pickle.loads(p.read_bytes())
        except Exception:
            return None
        return v if stamp == self._stamp(ws) else None

    def _save_snapshot(self, ws: str, v: View) -> None:
        p = self._snapshot_path(ws)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".tmp")
        tmp.write_bytes(pickle.dumps((self._stamp(ws), v)))
        tmp.replace(p)

    async def _build_view(self, ws: str) -> View:
        g = await self.graph(ws)
        docs = {d["id"]: d for d in self.docs.documents(ws)}

        entities: dict[str, dict] = {}
        article_src: dict[str, str] = {}
        async for e in g.entities.iterate(limit=PAGE):
            t = e.type.lower()
            if t == ARTICLE.lower():
                article_src[e.id] = e.name
                continue
            entities[e.id] = {"name": e.name, "type": t if t in {"person", "organization", "fund", "event", "location", "product"} else "organization", "aliases": e.aliases}

        rels = []
        cursor = None
        while True:
            page = await g.relations.list(include_invalidated=True, limit=PAGE, cursor=cursor)
            rels.extend(page.items)
            cursor = page.next_cursor
            if not cursor:
                break
        # Mentions (internal layer): entity -> {source id: sentence indices}.
        mentions: dict[str, dict[str, list[int]]] = defaultdict(dict)
        for r in rels:
            if r.type in INTERNAL_RELS and r.is_current:
                sid = article_src.get(r.to_entity)
                if sid in docs:
                    mentions[r.from_entity][sid] = list((r.properties or {}).get("sentences") or [])
        rels = [r for r in rels if r.type not in INTERNAL_RELS]
        # One record per relation id: its newest version decides the status.
        latest: dict[str, Any] = {}
        version_owner: dict[str, str] = {}
        for r in rels:
            if r.id not in latest or r.revision > latest[r.id].revision:
                latest[r.id] = r
        for r in rels:
            for k in ("version_id", "uid"):
                vid = getattr(r, k, None)
                if vid:
                    version_owner[vid] = r.id

        sem = asyncio.Semaphore(8)

        async def ev(rid: str):
            async with sem:
                page = await g.relations.evidence(rid)
                return rid, page.items

        evidence = dict(await asyncio.gather(*(ev(rid) for rid in latest)))

        facts: dict[str, FactRec] = {}
        for rid, r in latest.items():
            evs = [e for e in evidence.get(rid, []) if e.source_id in docs and e.quote]
            if not evs:
                continue  # never display a relation without a quoted source
            evs.sort(key=lambda e: (docs[e.source_id]["published_at"], e.source_id))
            first = evs[0]
            body = docs[first.source_id]["body"]
            phrase = body[first.start_offset : first.end_offset] if first.start_offset is not None and first.end_offset is not None else None
            if phrase and phrase not in first.quote:
                phrase = None
            p = r.properties or {}
            published = docs[first.source_id]["published_at"][:10]
            valid_from = _d(p.get("stated_from"))
            valid_to = _d(p.get("stated_to"))
            status = "active"
            superseded = None
            ended_by = p.get("ended_source") if p.get("ended") else None
            retracted_by = p.get("retracted_by")
            if ended_by:
                status, valid_to = "retired", valid_to or _d(p.get("ended_on"))
            if not r.is_current:
                status = "retired"
                inv = r.invalidated_by
                superseded = version_owner.get(inv, inv) if inv else None
                valid_to = valid_to or _d(r.invalidated_at)
            if retracted_by:
                status = "retired"
                superseded = p.get("replaced_by") or superseded
                valid_to = _d(p.get("retracted_on"))
            if status == "active" and valid_to and valid_to <= date.today().isoformat():
                status = "retired"
            facts[rid] = FactRec(
                id=rid, from_=r.from_entity, rel=r.type, to=r.to_entity, source_id=first.source_id, quote=first.quote, phrase=phrase,
                published_at=published, valid_from=valid_from, valid_to=valid_to, status=status, superseded_by=superseded if superseded in latest else None,
                sources=sorted({e.source_id for e in evs}, key=lambda s: docs[s]["published_at"]), ended_by=ended_by, retracted_by=retracted_by,
            )

        # A superseded fact ends when its replacement begins (world time), not when it was written.
        for f in facts.values():
            if f.superseded_by and f.superseded_by in facts and not f.retracted_by and not f.ended_by:
                f.valid_to = facts[f.superseded_by].start
            elif f.status == "retired" and not f.ended_by and not f.retracted_by and f.valid_to:
                # Retired with no dated replacement: invalidated_at is write time, so clamp it to the archive's dates.
                f.valid_to = min(f.valid_to, max((d["published_at"][:10] for d in docs.values()), default=f.valid_to))

        out: dict[str, list[str]] = defaultdict(list)
        inc: dict[str, list[str]] = defaultdict(list)
        for f in sorted(facts.values(), key=lambda f: (f.start, f.id)):
            out[f.from_].append(f.id)
            inc[f.to].append(f.id)
        sources = {k: {kk: d[kk] for kk in ("title", "publisher", "published_at", "url")} for k, d in docs.items()}
        index = await asyncio.to_thread(PassageIndex, list(docs.values()))
        return View(facts, entities, sources, dict(out), dict(inc), dict(mentions), index)

    async def hydra_path(self, ws: str, a: str, b: str, as_of: str | None = None) -> list[str]:
        """One shortest path from the graph store itself (HydraDB's shortestPath via SelfGraph): fact ids."""
        g = await self.graph(ws)
        try:
            res = await g.find_path(a, b, max_depth=4, direction="both", as_of=as_of)
        except Exception:
            return []
        return [s.relation.id for s in res.steps] if res.found else []
