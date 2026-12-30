"""Pydantic v2 schemas for deterministic verification reports."""
from __future__ import annotations

import datetime as dt
from typing import Any, Literal

from pydantic import BaseModel, Field

CheckStatus = Literal["PASS", "FAIL", "NOT_APPLICABLE"]
OverallVerificationStatus = Literal["verified", "needs_review", "failed"]


class VerificationCheckItem(BaseModel):
    category: str  # arithmetic | required_fields | date_currency | duplicate | extraction_quality
    check_name: str
    status: CheckStatus
    summary: str
    expected_value: str | None = None
    actual_value: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)


class DuplicateFinding(BaseModel):
    tier: int  # 1 = SHA-256, 2 = vendor + invoice no, 3 = vendor + amount + close date
    match_strength: Literal["confirmed", "possible"]
    matched_invoice_id: int
    matched_invoice_number: str | None = None
    matched_vendor_name: str | None = None
    matched_total: float | None = None
    matched_invoice_date: str | None = None
    reason: str
    evidence: dict[str, Any] = Field(default_factory=dict)


class VerificationReportResponse(BaseModel):
    invoice_id: int
    overall_status: OverallVerificationStatus
    duplicate_of_id: int | None = None
    checks_total: int
    checks_passed: int
    checks_failed: int
    checks_not_applicable: int
    arithmetic_checks: list[VerificationCheckItem] = Field(default_factory=list)
    required_field_checks: list[VerificationCheckItem] = Field(default_factory=list)
    date_currency_checks: list[VerificationCheckItem] = Field(default_factory=list)
    duplicate_findings: list[DuplicateFinding] = Field(default_factory=list)
    extraction_quality_checks: list[VerificationCheckItem] = Field(default_factory=list)
    explanations: list[str] = Field(default_factory=list)
    verified_at: dt.datetime
