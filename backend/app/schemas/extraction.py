"""Strict Pydantic v2 schemas for Gemini structured invoice extraction."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

FieldExtractionStatus = Literal["extracted", "uncertain", "missing", "unreadable"]


class FieldEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page: int | None = Field(default=None, ge=1, description="1-indexed page number where found.")
    excerpt: str | None = Field(default=None, description="Exact supporting text excerpt from document.")


class ExtractedTextField(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: str | None = Field(default=None, description="Extracted value as printed, or null if missing/unreadable.")
    confidence: float | None = Field(default=None, ge=0.0, le=1.0, description="Model confidence between 0 and 1.")
    status: FieldExtractionStatus = Field(default="missing")
    uncertainty_reason: str | None = Field(default=None, description="Reason if uncertain, missing, or unreadable.")
    evidence: FieldEvidence | None = Field(default=None)


class ExtractedNumberField(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: float | None = Field(default=None, description="Numeric value as printed, never calculated.")
    confidence: float | None = Field(default=None, ge=0.0, le=1.0, description="Model confidence between 0 and 1.")
    status: FieldExtractionStatus = Field(default="missing")
    uncertainty_reason: str | None = Field(default=None, description="Reason if uncertain, missing, or unreadable.")
    evidence: FieldEvidence | None = Field(default=None)


class ExtractedTaxItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str | None = Field(default=None, description="Tax label as printed (e.g., Sales Tax, VAT, GST).")
    rate_percent: float | None = Field(default=None, description="Tax rate percentage as printed, if shown.")
    amount: float | None = Field(default=None, description="Tax amount as printed, never calculated.")
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    status: FieldExtractionStatus = Field(default="missing")
    uncertainty_reason: str | None = Field(default=None)
    evidence: FieldEvidence | None = Field(default=None)


class ExtractedLineItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: ExtractedTextField = Field(default_factory=ExtractedTextField)
    quantity: ExtractedNumberField = Field(default_factory=ExtractedNumberField)
    unit_price: ExtractedNumberField = Field(default_factory=ExtractedNumberField)
    line_total: ExtractedNumberField = Field(default_factory=ExtractedNumberField)


class GeminiInvoiceExtraction(BaseModel):
    """Strict structured schema returned by Gemini for every invoice extraction run."""

    model_config = ConfigDict(extra="forbid")

    # Invoice information
    vendor_name: ExtractedTextField = Field(default_factory=ExtractedTextField)
    vendor_address: ExtractedTextField = Field(default_factory=ExtractedTextField)
    vendor_tax_id: ExtractedTextField = Field(default_factory=ExtractedTextField)
    invoice_number: ExtractedTextField = Field(default_factory=ExtractedTextField)
    invoice_date: ExtractedTextField = Field(default_factory=ExtractedTextField)
    due_date: ExtractedTextField = Field(default_factory=ExtractedTextField)
    po_number: ExtractedTextField = Field(default_factory=ExtractedTextField)
    currency: ExtractedTextField = Field(default_factory=ExtractedTextField)

    # Line items
    line_items: list[ExtractedLineItem] = Field(default_factory=list)

    # Financial summary (printed values only — never calculated by the model)
    subtotal: ExtractedNumberField = Field(default_factory=ExtractedNumberField)
    tax_breakdown: list[ExtractedTaxItem] = Field(default_factory=list)
    tax_total: ExtractedNumberField = Field(default_factory=ExtractedNumberField)
    grand_total: ExtractedNumberField = Field(default_factory=ExtractedNumberField)

    # Document quality metadata
    document_type: str | None = Field(
        default=None,
        description="Observed document type (e.g., invoice, receipt, credit_note, purchase_order, unreadable).",
    )
    unreadable_document: bool = Field(
        default=False,
        description="True if document is too blurry, blank, or corrupted to extract reliably.",
    )
    notes: list[str] = Field(default_factory=list)


class InvoiceExtractionResponse(BaseModel):
    invoice_id: int
    extraction_run_id: int
    provider: str
    model_name: str
    processing_status: str
    unreadable_document: bool
    document_type: str | None = None
    line_items_count: int
    tax_breakdown: list[dict[str, Any]] = Field(default_factory=list)
    field_statuses: dict[str, Any] = Field(default_factory=dict)
    extracted_fields: dict[str, Any] = Field(default_factory=dict)
    latency_ms: int | None = None
    message: str
