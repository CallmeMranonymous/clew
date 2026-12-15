"""Stage the Hugging Face Space for the Clew API in deploy/build/space.

    python deploy/make_space.py          # stage only
    python deploy/make_space.py --run    # stage, then run it locally (no Docker) on :7860 to smoke-test

Stop the local HydraDB first: its data directory is copied as it is on disk.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
API = ROOT / "api"
SPACE = ROOT / "deploy" / "space"
OUT = ROOT / "deploy" / "build" / "space"


def stage() -> Path:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for f in ("Dockerfile", "README.md", "start.sh", "NOTICE.md", "LICENSE-hydradb", "cloudrun.sh", ".gcloudignore"):
        shutil.copy2(SPACE / f, OUT / f)
    (OUT / "api" / "scripts").mkdir(parents=True)
    for f in ("pyproject.toml", "README.md"):
        shutil.copy2(API / f, OUT / "api" / f)
    shutil.copytree(API / "clew", OUT / "api" / "clew", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(API / "bin", OUT / "api" / "bin")
    shutil.copy2(API / "scripts" / "hydradb.sh", OUT / "api" / "scripts" / "hydradb.sh")
    subprocess.run([sys.executable, "-m", "scripts.bundle_deploy", str(OUT / "data")], cwd=API, check=True)
    (OUT / ".gitattributes").write_text("api/bin/** filter=lfs diff=lfs merge=lfs -text\ndata/** filter=lfs diff=lfs merge=lfs -text\n")
    return OUT


def run_local(out: Path) -> None:
    """Run the staged app the way start.sh does, but from the staged folder and this venv."""
    env = {
        **os.environ,
        "CLEW_STORE": "hydradb",
        "CLEW_DATA_DIR": str(out / "data"),
        "CLEW_INGEST": "0",
        "CLEW_ASK_PER_MINUTE": "6",
        "CLEW_DAILY_BUDGET_USD": "3",
        "HYDRADB_BIN": str(out / "api" / "bin" / "graph-node"),
        "HYDRADB_DATA": str(out / "data" / "hydradb"),
    }
    hydra = subprocess.Popen([str(out / "api" / "scripts" / "hydradb.sh")], env=env)
    try:
        subprocess.run(
            [str(API / ".venv" / "bin" / "uvicorn"), "clew.api:app", "--port", "7860", "--app-dir", str(out / "api")],
            env=env,
            check=False,
        )
    finally:
        hydra.terminate()


if __name__ == "__main__":
    out = stage()
    print(f"staged {out}")
    if "--run" in sys.argv:
        run_local(out)
