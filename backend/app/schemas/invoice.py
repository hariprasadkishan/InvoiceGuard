"""Pydantic v2 response schemas for InvoiceGuard."""
from __future__ import annotations

import datetime as dt
from typing import Any

from pydantic import BaseModel, ConfigDict, computed_field


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    environment: str
    database: str
    tables_count: int


class InvoiceLineItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    invoice_id: int
    line_order: int

    extracted_description: str | None = None
    extracted_quantity: float | None = None
    extracted_unit_price: float | None = None
    extracted_amount: float | None = None

    corrected_description: str | None = None
    corrected_quantity: float | None = None
    corrected_unit_price: float | None = None
    corrected_amount: float | None = None

    field_status: str
    confidence: float | None = None
    evidence: dict[str, Any] | None = None
    was_edited: bool
    created_at: dt.datetime
    updated_at: dt.datetime

    @computed_field
    @property
    def description(self) -> str | None:
        return self.corrected_description if self.corrected_description is not None else self.extracted_description

    @computed_field
    @property
    def quantity(self) -> float | None:
        return self.corrected_quantity if self.corrected_quantity is not None else self.extracted_quantity

    @computed_field
    @property
    def unit_price(self) -> float | None:
        return self.corrected_unit_price if self.corrected_unit_price is not None else self.extracted_unit_price

    @computed_field
    @property
    def amount(self) -> float | None:
        return self.corrected_amount if self.corrected_amount is not None else self.extracted_amount


class VerificationCheckRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    invoice_id: int
    extraction_run_id: int | None = None
    category: str
    check_name: str
    status: str
    summary: str
    expected_value: str | None = None
    actual_value: str | None = None
    details: dict[str, Any] | None = None
    created_at: dt.datetime


class VerificationEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    invoice_id: int
    event_type: str
    actor: str
    status_label: str
    message: str
    event_metadata: dict[str, Any] | None = None
    created_at: dt.datetime


class AuditEventItem(VerificationEventRead):
    invoice_label: str
    original_filename: str


class AuditEventListResponse(BaseModel):
    items: list[AuditEventItem]
    total: int
    skip: int
    limit: int


class ExtractionRunRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    invoice_id: int
    attempt_number: int
    provider: str
    model_name: str
    status: str
    prompt_version: str | None = None
    confidence_summary: dict[str, Any] | None = None
    latency_ms: int | None = None
    token_usage: dict[str, Any] | None = None
    error_message: str | None = None
    is_active: bool
    created_at: dt.datetime


class InvoiceSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    original_filename: str
    file_hash: str
    mime_type: str | None = None
    file_size_bytes: int = 0
    page_count: int = 0
    has_embedded_text: bool = False
    processing_status: str
    verification_status: str
    review_status: str
    duplicate_of_id: int | None = None
    error_message: str | None = None
    department: str | None = None
    cost_centre: str | None = None

    extracted_invoice_number: str | None = None
    extracted_vendor_name: str | None = None
    extracted_po_number: str | None = None
    extracted_invoice_date: str | None = None
    extracted_currency: str | None = None
    extracted_total: float | None = None

    corrected_invoice_number: str | None = None
    corrected_vendor_name: str | None = None
    corrected_po_number: str | None = None
    corrected_invoice_date: str | None = None
    corrected_currency: str | None = None
    corrected_total: float | None = None

    was_edited: bool
    created_at: dt.datetime
    updated_at: dt.datetime

    @computed_field
    @property
    def invoice_number(self) -> str | None:
        return (
            self.corrected_invoice_number
            if self.corrected_invoice_number is not None
            else self.extracted_invoice_number
        )

    @computed_field
    @property
    def vendor_name(self) -> str | None:
        return (
            self.corrected_vendor_name
            if self.corrected_vendor_name is not None
            else self.extracted_vendor_name
        )

    @computed_field
    @property
    def total(self) -> float | None:
        return self.corrected_total if self.corrected_total is not None else self.extracted_total


class InvoiceDetailResponse(InvoiceSummaryResponse):
    stored_path: str | None = None
    embedded_text: str | None = None
    rendered_pages: list[str] = []

    extracted_vendor_address: str | None = None
    extracted_vendor_tax_id: str | None = None
    extracted_due_date: str | None = None
    extracted_subtotal: float | None = None
    extracted_tax: float | None = None
    extracted_tax_breakdown: list[dict[str, Any]] | None = None

    corrected_vendor_address: str | None = None
    corrected_vendor_tax_id: str | None = None
    corrected_due_date: str | None = None
    corrected_subtotal: float | None = None
    corrected_tax: float | None = None

    field_statuses: dict[str, Any]
    extracted_at: dt.datetime | None = None
    verified_at: dt.datetime | None = None

    line_items: list[InvoiceLineItemRead] = []
    verification_checks: list[VerificationCheckRead] = []
    verification_events: list[VerificationEventRead] = []
    extraction_runs: list[ExtractionRunRead] = []


class InvoiceListResponse(BaseModel):
    items: list[InvoiceSummaryResponse]
    total: int
    skip: int
    limit: int


class InvoiceUploadResponse(BaseModel):
    invoice_id: int
    filename: str
    file_type: str
    file_size_bytes: int
    sha256_hash: str
    upload_status: str  # uploaded | duplicate | failed
    processing_status: str  # uploaded | processing | failed | completed
    page_count: int
    has_embedded_text: bool
    rendered_pages_count: int
    duplicate: bool = False
    duplicate_of_invoice_id: int | None = None
    message: str
