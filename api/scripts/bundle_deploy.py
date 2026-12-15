"""Bundle the data a deployed Clew API serves, from what is already built locally.

One data directory with two workspaces:
  default      the fictional sample corpus (from ./data)
  multihoprag  the MultiHop-RAG benchmark corpus, as indexed by `make eval` (from ./data/eval)

Both workspaces' graphs live in the same local HydraDB node (./data/hydradb), which is copied
whole. Stop HydraDB first so its files are consistent. Graph view snapshots and the LLM caches
are copied too, so the deployed API starts warm and repeat questions cost nothing.

    python -m scripts.bundle_deploy OUT_DIR
"""

from __future__ import annotations

import shutil
import sqlite3
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
SRC = HERE / "data"
EVAL = SRC / "eval"
NAMES = {"default": "Sample · fictional", "multihoprag": "MultiHop-RAG corpus"}


def _merge_docstore(out: Path) -> None:
    dst = out / "clew.sqlite"
    shutil.copyfile(SRC / "clew.sqlite", dst)
    c = sqlite3.connect(dst)
    c.execute("attach database ? as ev", (str(EVAL / "clew.sqlite"),))
    for t in ("workspaces", "documents", "jobs"):
        c.execute(f"insert or replace into {t} select * from ev.{t}")
    for ws, name in NAMES.items():
        c.execute("update workspaces set name = ? where id = ?", (name, ws))
    c.commit()
    c.execute("detach database ev")
    c.execute("vacuum")
    c.close()


def _merge_cache(out: Path) -> None:
    dst = out / "llm_cache.sqlite"
    shutil.copyfile(SRC / "llm_cache.sqlite", dst)
    c = sqlite3.connect(dst)
    c.execute("attach database ? as ev", (str(EVAL / "llm_cache.sqlite"),))
    c.execute("insert or ignore into cache select * from ev.cache")
    c.commit()
    c.close()


def main(out: Path) -> None:
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    _merge_docstore(out)
    _merge_cache(out)
    (out / "views").mkdir()
    shutil.copyfile(SRC / "views" / "default.pkl", out / "views" / "default.pkl")
    shutil.copyfile(EVAL / "views" / "multihoprag.pkl", out / "views" / "multihoprag.pkl")
    shutil.copytree(SRC / "hydradb", out / "hydradb")
    c = sqlite3.connect(out / "clew.sqlite")
    for ws, name in c.execute("select id, name from workspaces"):
        n = c.execute("select count(*) from documents where workspace = ?", (ws,)).fetchone()[0]
        print(f"{ws:12s} {name:24s} {n} documents")
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print(f"bundle: {out} ({size / 1e6:.0f} MB)")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]).resolve())
