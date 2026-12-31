"""Pydantic v2 schemas for human review, field corrections, and decisions."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ReviewDecisionType = Literal["approve", "needs_review", "flag_duplicate", "reject"]


class LineItemCorrection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: int = Field(..., description="Existing invoice_line_items.id belonging to this invoice.")
    description: str | None = None
    quantity: float | None = Field(default=None, allow_inf_nan=False)
    unit_price: float | None = Field(default=None, allow_inf_nan=False)
    amount: float | None = Field(default=None, allow_inf_nan=False)


class InvoiceCorrectionRequest(BaseModel):
    """Human corrections applied strictly to corrected_* columns (never mutating extracted_*)."""

    model_config = ConfigDict(extra="forbid")

    vendor_name: str | None = None
    vendor_address: str | None = None
    vendor_tax_id: str | None = None
    invoice_number: str | None = None
    invoice_date: str | None = None
    due_date: str | None = None
    po_number: str | None = None
    currency: str | None = None
    subtotal: float | None = Field(default=None, allow_inf_nan=False)
    tax: float | None = Field(default=None, allow_inf_nan=False)
    total: float | None = Field(default=None, allow_inf_nan=False)
    line_items: list[LineItemCorrection] | None = None
    reviewer: str = Field(default="clerk", min_length=1, max_length=120)
    note: str | None = Field(default=None, max_length=1000)
    re_verify: bool = Field(
        default=True,
        description="Re-run deterministic verification automatically after applying corrections.",
    )


class ReviewDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: ReviewDecisionType
    reason: str | None = Field(default=None, max_length=1000)
    reviewer: str = Field(default="clerk", min_length=1, max_length=120)
    duplicate_of_id: int | None = Field(
        default=None,
        description="Optional invoice ID when flagging a duplicate manually.",
    )
