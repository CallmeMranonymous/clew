"""Runtime settings, all from environment variables (see .env.example)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _env(name: str, default: str) -> str:
    v = os.environ.get(name)
    return v if v not in (None, "") else default


@dataclass(frozen=True)
class Settings:
    # Graph store: "hydradb" (the default, required by the hackathon) or "sqlite" (tests, offline dev).
    store: str = field(default_factory=lambda: _env("CLEW_STORE", "hydradb"))
    hydradb_uri: str = field(default_factory=lambda: _env("CLEW_HYDRADB_URI", "bolt://127.0.0.1:7687"))
    hydradb_token: str = field(default_factory=lambda: _env("CLEW_HYDRADB_TOKEN", "local-development-token-32-bytes"))
    data_dir: Path = field(default_factory=lambda: Path(_env("CLEW_DATA_DIR", "./data")).resolve())

    # LLMs. "openrouter/<model>" is called on OpenRouter directly with OPENROUTER_API_KEY; others go through litellm.
    model: str = field(default_factory=lambda: _env("CLEW_MODEL", "openrouter/anthropic/claude-haiku-5.5"))
    extract_model: str = field(default_factory=lambda: _env("CLEW_EXTRACT_MODEL", "openrouter/anthropic/claude-haiku-5.5"))
    verify_model: str = field(default_factory=lambda: _env("CLEW_VERIFY_MODEL", "openrouter/anthropic/claude-haiku-5.5"))
    llm_cache: bool = field(default_factory=lambda: _env("CLEW_LLM_CACHE", "1") == "1")

    cors_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            o.strip() for o in _env("CLEW_CORS_ORIGINS", "http://localhost:3000,https://clew.vercel.app").split(",") if o.strip()
        )
    )
    default_workspace: str = field(default_factory=lambda: _env("CLEW_DEFAULT_WORKSPACE", "default"))
    max_planner_steps: int = field(default_factory=lambda: int(_env("CLEW_MAX_PLANNER_STEPS", "8")))

    # Public-deployment guards. All off by default, so local use and `make eval` are unaffected.
    ingest_enabled: bool = field(default_factory=lambda: _env("CLEW_INGEST", "1") == "1")
    ask_per_minute: int = field(default_factory=lambda: int(_env("CLEW_ASK_PER_MINUTE", "0")))  # per client IP; 0 = no limit
    daily_budget_usd: float = field(default_factory=lambda: float(_env("CLEW_DAILY_BUDGET_USD", "0")))  # LLM spend per UTC day; 0 = no cap


_settings: Settings | None = None


def settings() -> Settings:
    global _settings
    if _settings is None:
        _settings = Settings()
        _settings.data_dir.mkdir(parents=True, exist_ok=True)
    return _settings


def override(**kw) -> Settings:
    """Replace settings (tests)."""
    global _settings
    if "data_dir" in kw:
        kw["data_dir"] = Path(kw["data_dir"]).resolve()
    base = Settings()
    _settings = Settings(**{**base.__dict__, **kw})
    _settings.data_dir.mkdir(parents=True, exist_ok=True)
    return _settings
