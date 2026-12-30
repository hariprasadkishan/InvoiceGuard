"""InvoiceGuard SQLAlchemy 2 ORM models.

Original AI-extracted values are stored separately from human-corrected values
on both invoices and invoice_line_items to preserve full auditability.
"""
from __future__ import annotations

import datetime as dt
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..database import Base


def utcnow() -> dt.datetime:
    """Return current UTC timestamp (naive UTC for consistent SQLite storage)."""
    return dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)


class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Source file identity
    file_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    mime_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    file_size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    page_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    has_embedded_text: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    embedded_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    rendered_pages: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)

    # Workflow & verification statuses
    processing_status: Mapped[str] = mapped_column(
        String(32), default="uploaded", index=True, nullable=False
    )  # uploaded | processing | completed | failed
    verification_status: Mapped[str] = mapped_column(
        String(32), default="pending", index=True, nullable=False
    )  # pending | verified | needs_review | duplicate
    review_status: Mapped[str] = mapped_column(
        String(32), default="pending_review", index=True, nullable=False
    )  # pending_review | approved | held | auto_verified | rejected

    # Duplicate tracking
    duplicate_of_id: Mapped[int | None] = mapped_column(
        ForeignKey("invoices.id", ondelete="SET NULL"), nullable=True
    )

    # Organizational metadata
    department: Mapped[str | None] = mapped_column(String(120), nullable=True)
    cost_centre: Mapped[str | None] = mapped_column(String(120), index=True, nullable=True)

    # Original extracted values (immutable after extraction run)
    extracted_invoice_number: Mapped[str | None] = mapped_column(String(120), index=True, nullable=True)
    extracted_vendor_name: Mapped[str | None] = mapped_column(String(255), index=True, nullable=True)
    extracted_vendor_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    extracted_vendor_tax_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    extracted_po_number: Mapped[str | None] = mapped_column(String(120), nullable=True)
    extracted_invoice_date: Mapped[str | None] = mapped_column(String(64), nullable=True)
    extracted_due_date: Mapped[str | None] = mapped_column(String(64), nullable=True)
    extracted_currency: Mapped[str | None] = mapped_column(String(16), nullable=True)
    extracted_subtotal: Mapped[float | None] = mapped_column(Float, nullable=True)
    extracted_tax: Mapped[float | None] = mapped_column(Float, nullable=True)
    extracted_tax_breakdown: Mapped[list[dict[str, Any]] | None] = mapped_column(
        JSON, nullable=True
    )
    extracted_total: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Human-corrected values (written only when a clerk edits a field)
    corrected_invoice_number: Mapped[str | None] = mapped_column(String(120), nullable=True)
    corrected_vendor_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    corrected_vendor_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    corrected_vendor_tax_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    corrected_po_number: Mapped[str | None] = mapped_column(String(120), nullable=True)
    corrected_invoice_date: Mapped[str | None] = mapped_column(String(64), nullable=True)
    corrected_due_date: Mapped[str | None] = mapped_column(String(64), nullable=True)
    corrected_currency: Mapped[str | None] = mapped_column(String(16), nullable=True)
    corrected_subtotal: Mapped[float | None] = mapped_column(Float, nullable=True)
    corrected_tax: Mapped[float | None] = mapped_column(Float, nullable=True)
    corrected_total: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Per-field review state & diagnostics
    field_statuses: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    was_edited: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Timestamps
    extracted_at: Mapped[dt.datetime | None] = mapped_column(DateTime, nullable=True)
    verified_at: Mapped[dt.datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    # Relationships
    line_items: Mapped[list[InvoiceLineItem]] = relationship(
        back_populates="invoice",
        cascade="all, delete-orphan",
        order_by="InvoiceLineItem.line_order",
    )
    verification_checks: Mapped[list[VerificationCheck]] = relationship(
        back_populates="invoice",
        cascade="all, delete-orphan",
        order_by="VerificationCheck.id",
    )
    verification_events: Mapped[list[VerificationEvent]] = relationship(
        back_populates="invoice",
        cascade="all, delete-orphan",
        order_by="VerificationEvent.id",
    )
    extraction_runs: Mapped[list[ExtractionRun]] = relationship(
        back_populates="invoice",
        cascade="all, delete-orphan",
        order_by="ExtractionRun.attempt_number",
    )


class InvoiceLineItem(Base):
    __tablename__ = "invoice_line_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id", ondelete="CASCADE"), index=True, nullable=False
    )
    line_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # Original extracted values
    extracted_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    extracted_quantity: Mapped[float | None] = mapped_column(Float, nullable=True)
    extracted_unit_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    extracted_amount: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Human-corrected values
    corrected_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    corrected_quantity: Mapped[float | None] = mapped_column(Float, nullable=True)
    corrected_unit_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    corrected_amount: Mapped[float | None] = mapped_column(Float, nullable=True)

    field_status: Mapped[str] = mapped_column(
        String(32), default="uncertain", nullable=False
    )  # verified | uncertain | corrected | missing | unreadable
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    evidence: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    was_edited: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    invoice: Mapped[Invoice] = relationship(back_populates="line_items")


class ExtractionRun(Base):
    __tablename__ = "extraction_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id", ondelete="CASCADE"), index=True, nullable=False
    )
    attempt_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    provider: Mapped[str] = mapped_column(String(64), default="gemini", nullable=False)
    model_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), default="pending", nullable=False
    )  # pending | succeeded | failed | parse_failed
    prompt_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    raw_response: Mapped[str | None] = mapped_column(Text, nullable=True)
    parsed_payload: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    confidence_summary: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    token_usage: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    invoice: Mapped[Invoice] = relationship(back_populates="extraction_runs")


class VerificationCheck(Base):
    __tablename__ = "verification_checks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id", ondelete="CASCADE"), index=True, nullable=False
    )
    extraction_run_id: Mapped[int | None] = mapped_column(
        ForeignKey("extraction_runs.id", ondelete="SET NULL"), nullable=True
    )
    category: Mapped[str] = mapped_column(
        String(40), index=True, nullable=False
    )  # arithmetic | duplicate | required_fields | extraction_quality
    check_name: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False
    )  # pass | fail | warning | not_applicable
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    expected_value: Mapped[str | None] = mapped_column(String(120), nullable=True)
    actual_value: Mapped[str | None] = mapped_column(String(120), nullable=True)
    details: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    invoice: Mapped[Invoice] = relationship(back_populates="verification_checks")


class VerificationEvent(Base):
    __tablename__ = "verification_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id", ondelete="CASCADE"), index=True, nullable=False
    )
    event_type: Mapped[str] = mapped_column(
        String(40), index=True, nullable=False
    )  # received | extracted | arithmetic | duplicate_check | edited | approved | flagged_duplicate | needs_review | failed
    actor: Mapped[str] = mapped_column(String(32), default="system", nullable=False)
    status_label: Mapped[str] = mapped_column(String(64), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    event_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    invoice: Mapped[Invoice] = relationship(back_populates="verification_events")
