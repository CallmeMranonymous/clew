"""The document store: article text and metadata, ingestion jobs, and workspaces.

The graph (entities, relations, evidence, versions) lives in HydraDB through SelfGraph. Article bodies
and their publisher metadata live here, keyed by the same source ids, so every quote can be shown in
its document.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from typing import Any

from .config import settings

_SCHEMA = """
create table if not exists workspaces (id text primary key, name text not null);
create table if not exists documents (
  workspace text not null, id text not null, title text not null, publisher text not null,
  published_at text not null, url text, body text not null, ingested_at text not null,
  primary key (workspace, id)
);
create table if not exists jobs (
  id text primary key, workspace text not null, kind text not null, label text not null,
  status text not null, facts_extracted integer, entities_found integer, error text,
  started_at text not null, detail text
);
"""


class DocStore:
    def __init__(self, path: str | None = None) -> None:
        self.db = sqlite3.connect(path or str(settings().data_dir / "clew.sqlite"), check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(_SCHEMA)
        self.lock = threading.Lock()
        if not self.workspaces():
            self.add_workspace(settings().default_workspace, "Default workspace")

    # Workspaces
    def workspaces(self) -> list[dict]:
        return [dict(r) for r in self.db.execute("select id, name from workspaces order by name")]

    def add_workspace(self, id: str, name: str) -> None:
        with self.lock:
            self.db.execute("insert or ignore into workspaces (id, name) values (?, ?)", (id, name))
            self.db.commit()

    # Documents
    def put_document(self, ws: str, doc: dict) -> None:
        with self.lock:
            self.db.execute(
                "insert or replace into documents (workspace, id, title, publisher, published_at, url, body, ingested_at) values (?,?,?,?,?,?,?,?)",
                (ws, doc["id"], doc["title"], doc["publisher"], doc["published_at"], doc.get("url"), doc["body"], _now()),
            )
            self.db.commit()

    def document(self, ws: str, id: str) -> dict | None:
        r = self.db.execute("select * from documents where workspace = ? and id = ?", (ws, id)).fetchone()
        return dict(r) if r else None

    def documents(self, ws: str) -> list[dict]:
        return [dict(r) for r in self.db.execute("select * from documents where workspace = ? order by published_at desc, id", (ws,))]

    def has_url(self, ws: str, url: str) -> bool:
        return self.db.execute("select 1 from documents where workspace = ? and url = ?", (ws, url)).fetchone() is not None

    # Jobs
    def put_job(self, job: dict) -> None:
        with self.lock:
            self.db.execute(
                "insert or replace into jobs (id, workspace, kind, label, status, facts_extracted, entities_found, error, started_at, detail) values (?,?,?,?,?,?,?,?,?,?)",
                (job["id"], job["workspace"], job["kind"], job["label"], job["status"], job.get("facts_extracted"), job.get("entities_found"), job.get("error"), job["started_at"], json.dumps(job.get("detail") or {})),
            )
            self.db.commit()

    def update_job(self, id: str, **fields: Any) -> None:
        if not fields:
            return
        cols = ", ".join(f"{k} = ?" for k in fields)
        with self.lock:
            self.db.execute(f"update jobs set {cols} where id = ?", (*fields.values(), id))
            self.db.commit()

    def jobs(self, ws: str) -> list[dict]:
        rows = self.db.execute("select * from jobs where workspace = ? order by started_at desc, rowid desc", (ws,))
        out = []
        for r in rows:
            d = dict(r)
            d.pop("detail", None)
            d.pop("workspace", None)
            out.append({k: v for k, v in d.items() if v is not None})
        return out


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
