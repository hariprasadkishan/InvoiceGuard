"""Environment-driven application configuration (no hardcoded secrets)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_ROOT / ".env")


def _parse_origins(raw: str) -> list[str]:
    origins = [item.strip() for item in raw.split(",") if item.strip()]
    return origins or ["http://localhost:5173"]


def _resolve_dir(raw: str) -> Path:
    path = Path(raw.strip())
    resolved = (BACKEND_ROOT / path).resolve() if not path.is_absolute() else path.resolve()
    resolved.mkdir(parents=True, exist_ok=True)
    return resolved


def _resolve_database_url(raw: str) -> str:
    url = raw.strip()
    if url.startswith("sqlite:///./"):
        rel_path = url.removeprefix("sqlite:///./")
        db_file = (BACKEND_ROOT / rel_path).resolve()
        db_file.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{db_file.as_posix()}"
    return url


@dataclass(frozen=True)
class Settings:
    app_name: str = field(default_factory=lambda: os.getenv("APP_NAME", "InvoiceGuard API"))
    app_version: str = field(default_factory=lambda: os.getenv("APP_VERSION", "0.6.0"))
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    database_url: str = field(
        default_factory=lambda: _resolve_database_url(
            os.getenv("DATABASE_URL", "sqlite:///./data/invoiceguard.db")
        )
    )
    cors_origins: list[str] = field(
        default_factory=lambda: _parse_origins(
            os.getenv("CORS_ORIGINS", "http://localhost:5173")
        )
    )
    upload_dir: Path = field(
        default_factory=lambda: _resolve_dir(os.getenv("UPLOAD_DIR", "./data/uploads"))
    )
    rendered_pages_dir: Path = field(
        default_factory=lambda: _resolve_dir(
            os.getenv("RENDERED_PAGES_DIR", "./data/rendered_pages")
        )
    )
    max_upload_mb: int = field(default_factory=lambda: int(os.getenv("MAX_UPLOAD_MB", "20")))
    max_pdf_pages: int = field(default_factory=lambda: int(os.getenv("MAX_PDF_PAGES", "15")))
    pdf_render_dpi: int = field(default_factory=lambda: int(os.getenv("PDF_RENDER_DPI", "150")))
    # xAI Grok API configuration (never exposed in responses or logs)
    xai_api_key: str = field(
        default_factory=lambda: os.getenv("XAI_API_KEY", "").strip(),
        repr=False,
    )
    xai_base_url: str = field(
        default_factory=lambda: os.getenv("XAI_BASE_URL", "https://api.x.ai/v1").strip().rstrip("/")
    )
    xai_model: str = field(
        default_factory=lambda: os.getenv("XAI_MODEL", "grok-4.7").strip()
    )
    xai_timeout_s: int = field(
        default_factory=lambda: int(os.getenv("XAI_TIMEOUT_S", "90"))
    )
    xai_max_retries: int = field(
        default_factory=lambda: int(os.getenv("XAI_MAX_RETRIES", "3"))
    )

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


settings = Settings()
