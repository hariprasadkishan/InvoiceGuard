"""SQLAlchemy 2 database engine, session factory, and schema initialization."""
from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy ORM models."""


def _ensure_sqlite_parent_dir(database_url: str) -> None:
    if database_url.startswith("sqlite:///") and ":memory:" not in database_url:
        db_path = Path(database_url.removeprefix("sqlite:///"))
        db_path.parent.mkdir(parents=True, exist_ok=True)


def _create_engine(database_url: str) -> Engine:
    _ensure_sqlite_parent_dir(database_url)
    connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
    eng = create_engine(database_url, connect_args=connect_args, future=True)

    if database_url.startswith("sqlite"):

        @event.listens_for(eng, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return eng


engine: Engine = _create_engine(settings.database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def _ensure_invoice_processing_columns(target_engine: Engine | None = None) -> None:
    """Safely add Milestone 3 & 4 columns to existing SQLite tables."""
    eng = target_engine or engine
    if eng.url.get_backend_name() != "sqlite":
        return

    table_migrations = {
        "invoices": {
            "has_embedded_text": "BOOLEAN NOT NULL DEFAULT 0",
            "embedded_text": "TEXT",
            "rendered_pages": "JSON NOT NULL DEFAULT '[]'",
            "extracted_tax_breakdown": "JSON",
        },
        "invoice_line_items": {
            "confidence": "FLOAT",
            "evidence": "JSON",
        },
    }

    with eng.begin() as conn:
        for table_name, columns in table_migrations.items():
            existing = {
                row[1]
                for row in conn.exec_driver_sql(f"PRAGMA table_info({table_name})").fetchall()
            }
            for col_name, col_ddl in columns.items():
                if col_name not in existing:
                    conn.exec_driver_sql(
                        f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_ddl}"
                    )


def init_db() -> None:
    """Create all database tables if they do not already exist."""
    from . import models  # noqa: F401 - ensure all ORM models are registered on Base.metadata

    Base.metadata.create_all(bind=engine)
    _ensure_invoice_processing_columns()


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
