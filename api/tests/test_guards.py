"""Public-deployment guards: ingestion switch, per-IP rate limit, daily spend cap."""

from __future__ import annotations

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from clew.config import override


def test_rate_limit_and_budget(tmp_path):
    override(store="sqlite", data_dir=tmp_path, ask_per_minute=2, daily_budget_usd=0.01)
    from clew.api import Guard

    g = Guard()
    g.check("1.1.1.1")
    g.check("1.1.1.1")
    with pytest.raises(HTTPException) as e:
        g.check("1.1.1.1")
    assert e.value.status_code == 429
    g.check("2.2.2.2")  # limits are per client

    g.spend(0.004)
    g.check("3.3.3.3")
    g.spend(0.007)
    with pytest.raises(HTTPException) as e:
        g.check("4.4.4.4")
    assert e.value.status_code == 503


def test_guards_off_by_default(tmp_path):
    override(store="sqlite", data_dir=tmp_path)
    from clew.api import Guard

    g = Guard()
    for _ in range(50):
        g.check("1.1.1.1")
    g.spend(100.0)
    g.check("1.1.1.1")


def test_ingest_can_be_turned_off(tmp_path):
    override(store="sqlite", data_dir=tmp_path, ingest_enabled=False)
    from clew.api import app

    with TestClient(app) as c:
        r = c.post("/ingest", json={"url": "https://example.com/a"})
        assert r.status_code == 403
        assert "turned off" in r.json()["detail"]
        assert c.get("/health").json()["ingest_enabled"] is False


def test_health_answers_head(tmp_path):
    # Uptime monitors such as UptimeRobot probe with HEAD.
    override(store="sqlite", data_dir=tmp_path)
    from clew.api import app

    with TestClient(app) as c:
        assert c.head("/health").status_code == 200
        assert c.get("/health").json()["ok"] is True
