"""Environment-driven application configuration (no hardcoded secrets)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_ROOT / ".env")


def _parse_origins(raw: str) -> list[str]:
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]


def _parse_int(name: str, default: int, *, minimum: int = 1) -> int:
    raw = os.getenv(name, str(default)).strip()
    try:
        val = int(raw)
    except ValueError:
        return default
    return max(minimum, val)


def _resolve_dir(raw: str) -> Path:
    path = Path(raw.strip())
    resolved = (BACKEND_ROOT / path).resolve() if not path.is_absolute() else path.resolve()
    resolved.mkdir(parents=True, exist_ok=True)
    return resolved


def _resolve_data_dir() -> Path:
    raw = os.getenv("DATA_DIR", "./data").strip() or "./data"
    return _resolve_dir(raw)


def _default_database_url() -> str:
    explicit = os.getenv("DATABASE_URL", "").strip()
    if explicit:
        return _resolve_database_url(explicit)
    db_file = _resolve_data_dir() / "invoiceguard.db"
    return f"sqlite:///{db_file.as_posix()}"


def _default_subdir(env_name: str, subdir_name: str) -> Path:
    explicit = os.getenv(env_name, "").strip()
    if explicit:
        return _resolve_dir(explicit)
    return _resolve_dir(str(_resolve_data_dir() / subdir_name))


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
    database_url: str = field(default_factory=_default_database_url)
    cors_origins: list[str] = field(
        default_factory=lambda: _parse_origins(
            os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
        )
    )
    upload_dir: Path = field(default_factory=lambda: _default_subdir("UPLOAD_DIR", "uploads"))
    rendered_pages_dir: Path = field(
        default_factory=lambda: _default_subdir("RENDERED_PAGES_DIR", "rendered_pages")
    )
    max_upload_mb: int = field(default_factory=lambda: _parse_int("MAX_UPLOAD_MB", 20, minimum=1))
    max_pdf_pages: int = field(default_factory=lambda: _parse_int("MAX_PDF_PAGES", 15, minimum=1))
    pdf_render_dpi: int = field(default_factory=lambda: _parse_int("PDF_RENDER_DPI", 150, minimum=72))
    # Google Gemini API configuration (never exposed in responses or logs)
    gemini_api_key: str = field(
        default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip(),
        repr=False,
    )
    gemini_model: str = field(
        default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
    )
    gemini_timeout_s: int = field(
        default_factory=lambda: _parse_int("GEMINI_TIMEOUT_S", 90, minimum=5)
    )
    gemini_max_retries: int = field(
        default_factory=lambda: _parse_int("GEMINI_MAX_RETRIES", 3, minimum=1)
    )

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


settings = Settings()
