"""Ingestion jobs: uploads, single URLs and RSS feeds, run in the background, one workspace at a time.

Status moves queued → fetching → extracting → resolving → done (or failed, with the error). Articles
are written in publication order so newer facts supersede older ones in world order.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
import uuid
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse

import httpx

from .docstore import DocStore
from .extract import extract
from .graph import GraphService
from .text import Extracted, from_html, from_upload, normalize

log = logging.getLogger("clew.ingest")
UA = "Clew/0.1 (news-graph ingestion)"
MAX_FEED_ITEMS = 25
EXTRACT_BATCH = 12


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def _slug(s: str, n: int = 48) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:n] or "doc"


def make_doc(ex: Extracted, *, title: str | None, publisher: str | None, published_at: str | None, url: str | None, fallback_title: str) -> dict:
    body = ex.text.strip()
    if len(body) < 40:
        raise ValueError("No article text found in the document.")
    title = (title or ex.title or fallback_title).strip()
    published = (published_at or ex.published_at or _today())[:10]
    digest = hashlib.sha1(body.encode()).hexdigest()[:8]
    return {
        "id": f"src:{published}-{_slug(title, 40)}-{digest}",
        "title": title,
        # Never invent a publisher: the page's own site name, else the URL's host, else say it is unknown.
        "publisher": (publisher or ex.publisher or (urlparse(url).hostname if url else None) or "Unknown publisher").strip(),
        "published_at": published,
        "url": url,
        "body": body,
    }


class Ingestor:
    def __init__(self, docs: DocStore, graph: GraphService) -> None:
        self.docs = docs
        self.graph = graph
        self.tasks: set[asyncio.Task] = set()

    def _job(self, ws: str, kind: str, label: str) -> dict:
        job = {"id": f"job:{kind}:{uuid.uuid4().hex[:10]}", "workspace": ws, "kind": kind, "label": label, "status": "queued", "started_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        self.docs.put_job(job)
        return job

    def _spawn(self, coro) -> None:
        t = asyncio.create_task(coro)
        self.tasks.add(t)
        t.add_done_callback(self.tasks.discard)

    def public(self, job: dict) -> dict:
        return {k: v for k, v in job.items() if k != "workspace"}

    # ---- entry points ----

    def upload(self, ws: str, name: str, data: bytes, meta: dict | None = None) -> dict:
        job = self._job(ws, "upload", name)
        self._spawn(self._run(job, self._from_upload(name, data, meta or {})))
        return self.public(job)

    def url(self, ws: str, url: str) -> dict:
        job = self._job(ws, "url", url)
        self._spawn(self._run(job, self._from_url(job, url)))
        return self.public(job)

    def rss(self, ws: str, feed: str) -> dict:
        job = self._job(ws, "rss", feed)
        self._spawn(self._run(job, self._from_feed(job, feed)))
        return self.public(job)

    async def documents(self, ws: str, docs: list[dict], label: str = "batch", progress=None) -> dict:
        """Ingest prepared documents now (seeding, evaluation). Returns the finished job."""
        job = self._job(ws, "upload", label)

        async def ready():
            return docs

        await self._run(job, ready(), progress)
        return job

    # ---- sources ----

    async def _from_upload(self, name: str, data: bytes, meta: dict) -> list[dict]:
        ex = from_upload(name, data)
        return [make_doc(ex, title=meta.get("title"), publisher=meta.get("publisher"), published_at=meta.get("published_at"), url=None, fallback_title=name)]

    async def _fetch(self, url: str) -> httpx.Response:
        async with httpx.AsyncClient(follow_redirects=True, timeout=20, headers={"User-Agent": UA}) as c:
            r = await c.get(url)
            r.raise_for_status()
            return r

    async def _from_url(self, job: dict, url: str) -> list[dict]:
        self.docs.update_job(job["id"], status="fetching")
        r = await self._fetch(url)
        ctype = r.headers.get("content-type", "")
        ex = from_upload("doc.pdf", r.content) if "pdf" in ctype else from_html(r.text)
        return [make_doc(ex, title=None, publisher=None, published_at=None, url=str(r.url), fallback_title=url)]

    async def _from_feed(self, job: dict, feed: str) -> list[dict]:
        import feedparser

        self.docs.update_job(job["id"], status="fetching")
        r = await self._fetch(feed)
        parsed = feedparser.parse(r.content)
        if parsed.bozo and not parsed.entries:
            raise ValueError(f"Not a readable RSS or Atom feed ({parsed.bozo_exception}).")
        site = parsed.feed.get("title")
        out, ws = [], job["workspace"]
        for e in parsed.entries[:MAX_FEED_ITEMS]:
            link = e.get("link")
            if link and self.docs.has_url(ws, link):
                continue
            published = None
            for k in ("published", "updated"):
                if e.get(k):
                    try:
                        published = parsedate_to_datetime(e[k]).date().isoformat()
                    except (TypeError, ValueError):
                        published = str(e[k])[:10] if re.match(r"\d{4}-\d{2}-\d{2}", str(e[k])) else None
                    break
            content = " ".join(c.get("value", "") for c in e.get("content", [])) or e.get("summary", "")
            text = normalize(from_html(content).text if "<" in content else content)
            if len(text) < 400 and link:
                try:
                    page = await self._fetch(link)
                    ex = from_html(page.text)
                    text = ex.text if len(ex.text) > len(text) else text
                except httpx.HTTPError as err:
                    log.info("feed item %s: %s", link, err)
            try:
                out.append(make_doc(Extracted(text=text), title=e.get("title"), publisher=site, published_at=published, url=link, fallback_title=link or "feed item"))
            except ValueError:
                continue
        if not out:
            raise ValueError("The feed had no new articles with readable text.")
        return out

    # ---- pipeline ----

    async def _run(self, job: dict, docs_coro, progress=None) -> None:
        ws = job["workspace"]
        try:
            docs = await docs_coro
            docs.sort(key=lambda d: (d["published_at"], d["id"]))
            facts = 0
            entities: set[str] = set()
            dropped: dict[str, int] = {}
            failed: list[str] = []
            async with self.graph.lock(ws):
                # Extract a batch in parallel (against the entities known before it), then write in date order.
                for i in range(0, len(docs), EXTRACT_BATCH):
                    batch = docs[i : i + EXTRACT_BATCH]
                    self.docs.update_job(job["id"], status="extracting")
                    known = await self.graph.known_entities(ws)
                    results = await asyncio.gather(*(extract(d, known) for d in batch), return_exceptions=True)
                    self.docs.update_job(job["id"], status="resolving")
                    for d, ex in zip(batch, results):
                        try:
                            if isinstance(ex, BaseException):
                                raise ex
                            await self.graph.write(ws, d, ex)
                        except Exception as e:
                            # One bad article is counted and skipped; it is not recorded as ingested, so a rerun retries it.
                            log.warning("article %s failed: %s", d["id"], e)
                            failed.append(d["id"])
                            continue
                        self.docs.put_document(ws, d)  # recorded only once its facts are in the graph
                        for k, v in ex.dropped.items():
                            dropped[k] = dropped.get(k, 0) + v
                        facts += len(ex.facts)
                        entities |= set(ex.entities)
                    if progress:
                        progress(min(i + EXTRACT_BATCH, len(docs)), len(docs))
            if failed and len(failed) == len(docs):
                raise RuntimeError(f"No article could be written ({len(failed)} failed).")
            err = f"{len(failed)} of {len(docs)} articles failed and were skipped." if failed else None
            self.docs.update_job(job["id"], status="done", facts_extracted=facts, entities_found=len(entities), **({"error": err} if err else {}))
            job.update(status="done", facts_extracted=facts, entities_found=len(entities), dropped=dropped, failed=failed)
        except Exception as e:  # report every failure on the job; never leave it spinning
            log.exception("ingest job %s failed", job["id"])
            msg = _explain(e)
            self.docs.update_job(job["id"], status="failed", error=msg)
            job.update(status="failed", error=msg)


def _explain(e: Exception) -> str:
    if isinstance(e, httpx.HTTPStatusError):
        return f"Source returned {e.response.status_code} {e.response.reason_phrase}."
    if isinstance(e, httpx.HTTPError):
        return f"Could not fetch the source ({e.__class__.__name__})."
    return str(e) or e.__class__.__name__
