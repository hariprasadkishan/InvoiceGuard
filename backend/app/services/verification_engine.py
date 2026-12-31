"""Pure deterministic verification and multi-tier duplicate detection engine.

Independent of Gemini: performs exact Decimal arithmetic, required-field checks,
ambiguous-date and currency-format validation, extraction-quality inspection,
and 3-tier duplicate detection.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from ..models import Invoice
from ..schemas.verification import DuplicateFinding, OverallVerificationStatus, VerificationCheckItem
from .normalization import (
    dates_are_close,
    detect_currency_code,
    detect_currency_symbols_in_text,
    format_amount,
    normalize_invoice_number,
    normalize_vendor_name,
    parse_date_interpretations,
    parse_decimal_amount,
    rounding_tolerance,
)

LOW_CONFIDENCE_THRESHOLD = 0.80
CLOSE_DATE_WINDOW_DAYS = 7


@dataclass
class VerificationResult:
    overall_status: OverallVerificationStatus
    duplicate_of_id: int | None = None
    checks: list[VerificationCheckItem] = field(default_factory=list)
    duplicate_findings: list[DuplicateFinding] = field(default_factory=list)
    explanations: list[str] = field(default_factory=list)


def _effective(invoice: Invoice, name: str):
    """Return human-corrected value when present, otherwise original extracted value."""
    corrected = getattr(invoice, f"corrected_{name}", None)
    if corrected is not None:
        return corrected
    return getattr(invoice, f"extracted_{name}", None)


def _effective_line(item, name: str):
    corrected = getattr(item, f"corrected_{name}", None)
    if corrected is not None:
        return corrected
    mapping = {
        "description": "extracted_description",
        "quantity": "extracted_quantity",
        "unit_price": "extracted_unit_price",
        "amount": "extracted_amount",
    }
    return getattr(item, mapping[name], None)


def _field_meta(invoice: Invoice, key: str) -> dict[str, Any]:
    statuses = invoice.field_statuses or {}
    val = statuses.get(key)
    return val if isinstance(val, dict) else {}


def _check_arithmetic(invoice: Invoice, currency: str | None) -> list[VerificationCheckItem]:
    checks: list[VerificationCheckItem] = []
    tol = rounding_tolerance(currency)

    # 1. Per-line-item check: quantity * unit_price == line_total
    if not invoice.line_items:
        checks.append(
            VerificationCheckItem(
                category="arithmetic",
                check_name="line_items_math",
                status="NOT_APPLICABLE",
                summary="No extracted line items available for quantity × unit price check.",
            )
        )
    else:
        line_failures: list[dict[str, Any]] = []
        applicable_lines = 0
        line_totals_for_sum: list[Decimal] = []
        all_lines_have_total = True

        for idx, item in enumerate(invoice.line_items, start=1):
            qty = parse_decimal_amount(_effective_line(item, "quantity"))
            unit = parse_decimal_amount(_effective_line(item, "unit_price"))
            amt = parse_decimal_amount(_effective_line(item, "amount"))

            if amt is not None:
                line_totals_for_sum.append(amt)
            else:
                all_lines_have_total = False

            if qty is None or unit is None or amt is None:
                continue

            applicable_lines += 1
            expected = qty * unit
            diff = abs(expected - amt)
            if diff > tol:
                line_failures.append(
                    {
                        "line": idx,
                        "description": _effective_line(item, "description"),
                        "expected": format_amount(expected, currency),
                        "actual": format_amount(amt, currency),
                        "difference": format_amount(diff, currency),
                    }
                )

        if applicable_lines == 0:
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="line_items_math",
                    status="NOT_APPLICABLE",
                    summary="Line items lack complete quantity, unit price, and amount values.",
                )
            )
        elif line_failures:
            first = line_failures[0]
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="line_items_math",
                    status="FAIL",
                    summary=f"{len(line_failures)} line item calculation(s) do not match quantity × unit price (e.g., line {first['line']}: expected {first['expected']}, got {first['actual']}).",
                    expected_value=first["expected"],
                    actual_value=first["actual"],
                    details={"failures": line_failures, "tolerance": str(tol)},
                )
            )
        else:
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="line_items_math",
                    status="PASS",
                    summary=f"All {applicable_lines} line item(s) match quantity × unit price within tolerance ({tol}).",
                    details={"checked_lines": applicable_lines, "tolerance": str(tol)},
                )
            )

        # 2. Sum of line-item amounts == subtotal
        subtotal = parse_decimal_amount(_effective(invoice, "subtotal"))
        if subtotal is not None and all_lines_have_total and line_totals_for_sum:
            line_sum = sum(line_totals_for_sum, Decimal("0"))
            diff = abs(line_sum - subtotal)
            ok = diff <= tol
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="line_items_sum_eq_subtotal",
                    status="PASS" if ok else "FAIL",
                    summary=(
                        f"Sum of {len(line_totals_for_sum)} line items ({format_amount(line_sum, currency)}) matches subtotal ({format_amount(subtotal, currency)})."
                        if ok
                        else f"Sum of line items ({format_amount(line_sum, currency)}) differs from subtotal ({format_amount(subtotal, currency)}) by {format_amount(diff, currency)}."
                    ),
                    expected_value=format_amount(line_sum, currency),
                    actual_value=format_amount(subtotal, currency),
                    details={"tolerance": str(tol), "difference": format_amount(diff, currency)},
                )
            )
        else:
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="line_items_sum_eq_subtotal",
                    status="NOT_APPLICABLE",
                    summary="Requires subtotal and complete line-item totals to compare.",
                )
            )

    if not invoice.line_items:
        checks.append(
            VerificationCheckItem(
                category="arithmetic",
                check_name="line_items_sum_eq_subtotal",
                status="NOT_APPLICABLE",
                summary="Requires extracted line items and subtotal.",
            )
        )

    # 3. Tax breakdown sum == tax total
    tax_total = parse_decimal_amount(_effective(invoice, "tax"))
    tax_breakdown = invoice.extracted_tax_breakdown or []
    breakdown_entries = [entry for entry in tax_breakdown if isinstance(entry, dict)]
    breakdown_amounts = [parse_decimal_amount(entry.get("amount")) for entry in breakdown_entries]
    if tax_total is not None and breakdown_entries:
        if all(a is not None for a in breakdown_amounts):
            breakdown_sum = sum((a for a in breakdown_amounts if a is not None), Decimal("0"))
            diff = abs(breakdown_sum - tax_total)
            ok = diff <= tol
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="tax_breakdown_sum_eq_tax_total",
                    status="PASS" if ok else "FAIL",
                    summary=(
                        f"Tax breakdown sum ({format_amount(breakdown_sum, currency)}) matches tax total ({format_amount(tax_total, currency)})."
                        if ok
                        else f"Tax breakdown sum ({format_amount(breakdown_sum, currency)}) differs from tax total ({format_amount(tax_total, currency)}) by {format_amount(diff, currency)}."
                    ),
                    expected_value=format_amount(breakdown_sum, currency),
                    actual_value=format_amount(tax_total, currency),
                    details={"components": len(breakdown_amounts), "tolerance": str(tol)},
                )
            )
        else:
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="tax_breakdown_sum_eq_tax_total",
                    status="FAIL",
                    summary="One or more tax breakdown entries are missing numeric amounts and require human review.",
                    actual_value=format_amount(tax_total, currency),
                    details={"components": len(breakdown_entries)},
                )
            )
    else:
        checks.append(
            VerificationCheckItem(
                category="arithmetic",
                check_name="tax_breakdown_sum_eq_tax_total",
                status="NOT_APPLICABLE",
                summary="Requires tax breakdown items and tax total.",
            )
        )

    # 4. Subtotal + tax == grand total
    subtotal = parse_decimal_amount(_effective(invoice, "subtotal"))
    grand_total = parse_decimal_amount(_effective(invoice, "total"))
    if subtotal is not None and tax_total is not None and grand_total is not None:
        expected_total = subtotal + tax_total
        diff = abs(expected_total - grand_total)
        ok = diff <= tol
        checks.append(
            VerificationCheckItem(
                category="arithmetic",
                check_name="subtotal_plus_tax_eq_grand_total",
                status="PASS" if ok else "FAIL",
                summary=(
                    f"Subtotal ({format_amount(subtotal, currency)}) + tax ({format_amount(tax_total, currency)}) equals grand total ({format_amount(grand_total, currency)})."
                    if ok
                    else f"Subtotal + tax ({format_amount(expected_total, currency)}) differs from grand total ({format_amount(grand_total, currency)}) by {format_amount(diff, currency)}."
                ),
                expected_value=format_amount(expected_total, currency),
                actual_value=format_amount(grand_total, currency),
                details={"tolerance": str(tol), "difference": format_amount(diff, currency)},
            )
        )
    elif subtotal is not None and tax_total is None and grand_total is not None:
        diff = abs(subtotal - grand_total)
        ok = diff <= tol
        checks.append(
            VerificationCheckItem(
                category="arithmetic",
                check_name="subtotal_plus_tax_eq_grand_total",
                status="PASS" if ok else "FAIL",
                summary=(
                    f"Subtotal ({format_amount(subtotal, currency)}) matches grand total ({format_amount(grand_total, currency)}) with no tax printed."
                    if ok
                    else f"Tax total is missing, and subtotal ({format_amount(subtotal, currency)}) differs from grand total ({format_amount(grand_total, currency)}) by {format_amount(diff, currency)}."
                ),
                expected_value=format_amount(subtotal, currency),
                actual_value=format_amount(grand_total, currency),
                details={"tolerance": str(tol), "difference": format_amount(diff, currency), "tax_missing": True},
            )
        )
    else:
        checks.append(
            VerificationCheckItem(
                category="arithmetic",
                check_name="subtotal_plus_tax_eq_grand_total",
                status="NOT_APPLICABLE",
                summary="Requires subtotal, tax total, and grand total.",
            )
        )

    # 5. Amount due vs grand total (when amount_due is recorded in document metadata)
    doc_meta = _field_meta(invoice, "_document")
    raw_amount_due = doc_meta.get("amount_due")
    amount_due = parse_decimal_amount(raw_amount_due)
    if amount_due is not None and grand_total is not None:
        ok = amount_due <= grand_total + tol and (
            doc_meta.get("document_type") == "credit_note" or amount_due >= Decimal("0")
        )
        checks.append(
            VerificationCheckItem(
                category="arithmetic",
                check_name="amount_due_vs_total",
                status="PASS" if ok else "FAIL",
                summary=(
                    f"Amount due ({format_amount(amount_due, currency)}) is valid relative to grand total ({format_amount(grand_total, currency)})."
                    if ok
                    else f"Amount due ({format_amount(amount_due, currency)}) is invalid relative to grand total ({format_amount(grand_total, currency)})."
                ),
                expected_value=f"0 <= due <= {format_amount(grand_total, currency)}",
                actual_value=format_amount(amount_due, currency),
            )
        )
    else:
        checks.append(
            VerificationCheckItem(
                category="arithmetic",
                check_name="amount_due_vs_total",
                status="NOT_APPLICABLE",
                summary="No separate amount_due field present to compare with grand total.",
            )
        )

    # 6. Negative-value guard (credit notes are exempt)
    if doc_meta.get("document_type") != "credit_note":
        neg_fields: list[str] = []
        for label, dec in (
            ("subtotal", subtotal),
            ("tax_total", tax_total),
            ("grand_total", grand_total),
        ):
            if dec is not None and dec < Decimal("0"):
                neg_fields.append(label)
        for idx, item in enumerate(invoice.line_items, start=1):
            for lf in ("quantity", "unit_price", "amount"):
                dec = parse_decimal_amount(_effective_line(item, lf))
                if dec is not None and dec < Decimal("0"):
                    neg_fields.append(f"line_{idx}.{lf}")
        if neg_fields:
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="negative_amounts_check",
                    status="FAIL",
                    summary=f"Unexpected negative value(s) detected on non-credit-note invoice: {', '.join(neg_fields)}.",
                    details={"fields": neg_fields},
                )
            )
        else:
            checks.append(
                VerificationCheckItem(
                    category="arithmetic",
                    check_name="negative_amounts_check",
                    status="PASS",
                    summary="No unexpected negative quantities, prices, or totals detected.",
                )
            )

    return checks


def _check_required_fields(invoice: Invoice) -> list[VerificationCheckItem]:
    required = [
        ("vendor_name", "Vendor name", _effective(invoice, "vendor_name")),
        ("invoice_number", "Invoice number", _effective(invoice, "invoice_number")),
        ("invoice_date", "Invoice date", _effective(invoice, "invoice_date")),
        ("currency", "Currency", _effective(invoice, "currency")),
        ("grand_total", "Grand total", _effective(invoice, "total")),
    ]
    checks: list[VerificationCheckItem] = []

    for meta_key, label, value in required:
        meta = _field_meta(invoice, meta_key)
        status_flag = meta.get("status")
        is_missing = value is None or (isinstance(value, str) and not value.strip())
        is_unreadable = status_flag == "unreadable"

        if is_missing or is_unreadable:
            reason = meta.get("uncertainty_reason") or (
                "Field marked unreadable during extraction." if is_unreadable else "Field is missing."
            )
            checks.append(
                VerificationCheckItem(
                    category="required_fields",
                    check_name=f"required_{meta_key}",
                    status="FAIL",
                    summary=f"{label} is missing or unreadable and requires human review. ({reason})",
                    actual_value=None if is_missing else str(value),
                    details={"field": meta_key, "extraction_status": status_flag},
                )
            )
        else:
            checks.append(
                VerificationCheckItem(
                    category="required_fields",
                    check_name=f"required_{meta_key}",
                    status="PASS",
                    summary=f"{label} is present.",
                    actual_value=str(value),
                    details={"field": meta_key},
                )
            )

    return checks


def _check_dates_and_currency(invoice: Invoice) -> tuple[list[VerificationCheckItem], bool]:
    """Return (checks, has_ambiguous_date_warning)."""
    checks: list[VerificationCheckItem] = []
    has_ambiguity = False

    inv_date_raw = _effective(invoice, "invoice_date")
    due_date_raw = _effective(invoice, "due_date")
    inv_dates = parse_date_interpretations(inv_date_raw)
    due_dates = parse_date_interpretations(due_date_raw)

    if not inv_date_raw:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="invoice_date_valid",
                status="NOT_APPLICABLE",
                summary="Invoice date is missing.",
            )
        )
    elif not inv_dates:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="invoice_date_valid",
                status="FAIL",
                summary=f"Invoice date '{inv_date_raw}' is not a valid calendar date.",
                actual_value=inv_date_raw,
            )
        )
    elif len(inv_dates) > 1:
        has_ambiguity = True
        readings = sorted(d.isoformat() for d in inv_dates)
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="invoice_date_valid",
                status="PASS",
                summary=f"Invoice date '{inv_date_raw}' is ambiguous across locales ({', '.join(readings)}); kept for clerk confirmation.",
                actual_value=inv_date_raw,
                details={"ambiguous": True, "interpretations": readings},
            )
        )
    else:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="invoice_date_valid",
                status="PASS",
                summary=f"Invoice date '{inv_date_raw}' is valid ({next(iter(inv_dates)).isoformat()}).",
                actual_value=inv_date_raw,
                details={"ambiguous": False, "iso": next(iter(inv_dates)).isoformat()},
            )
        )

    if not due_date_raw:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="due_date_valid",
                status="NOT_APPLICABLE",
                summary="Due date not present.",
            )
        )
    elif not due_dates:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="due_date_valid",
                status="FAIL",
                summary=f"Due date '{due_date_raw}' is not a valid calendar date.",
                actual_value=due_date_raw,
            )
        )
    elif len(due_dates) > 1:
        has_ambiguity = True
        readings = sorted(d.isoformat() for d in due_dates)
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="due_date_valid",
                status="PASS",
                summary=f"Due date '{due_date_raw}' is ambiguous across locales ({', '.join(readings)}); kept for clerk confirmation.",
                actual_value=due_date_raw,
                details={"ambiguous": True, "interpretations": readings},
            )
        )
    else:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="due_date_valid",
                status="PASS",
                summary=f"Due date '{due_date_raw}' is valid ({next(iter(due_dates)).isoformat()}).",
                actual_value=due_date_raw,
                details={"ambiguous": False, "iso": next(iter(due_dates)).isoformat()},
            )
        )

    if inv_dates and due_dates:
        valid_order = any(d2 >= d1 for d1 in inv_dates for d2 in due_dates)
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="due_after_issue",
                status="PASS" if valid_order else "FAIL",
                summary=(
                    "Due date is on or after invoice date."
                    if valid_order
                    else f"Due date '{due_date_raw}' appears earlier than invoice date '{inv_date_raw}'."
                ),
                expected_value=f">= {inv_date_raw}",
                actual_value=due_date_raw,
            )
        )
    else:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="due_after_issue",
                status="NOT_APPLICABLE",
                summary="Requires valid invoice date and due date.",
            )
        )

    # Currency consistency against evidence excerpts
    declared_raw = _effective(invoice, "currency")
    declared_code = detect_currency_code(declared_raw)
    evidence_codes: set[str] = set()
    for field_key in ("subtotal", "tax_total", "grand_total"):
        ev = _field_meta(invoice, field_key).get("evidence") or {}
        if isinstance(ev, dict):
            evidence_codes |= detect_currency_symbols_in_text(ev.get("excerpt"))

    if not declared_code and not evidence_codes:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="currency_consistency",
                status="NOT_APPLICABLE",
                summary="No recognizable currency code or symbol available for consistency check.",
            )
        )
    elif declared_code and evidence_codes and any(code != declared_code for code in evidence_codes):
        mismatch = sorted(code for code in evidence_codes if code != declared_code)
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="currency_consistency",
                status="FAIL",
                summary=f"Currency mismatch: declared '{declared_code}' conflicts with evidence currency ({', '.join(mismatch)}).",
                expected_value=declared_code,
                actual_value=", ".join(sorted(evidence_codes)),
                details={"declared": declared_code, "found_in_evidence": sorted(evidence_codes)},
            )
        )
    else:
        checks.append(
            VerificationCheckItem(
                category="date_currency",
                check_name="currency_consistency",
                status="PASS",
                summary=f"Currency ({declared_code or ', '.join(sorted(evidence_codes))}) is consistent across extracted totals.",
                actual_value=declared_code or ", ".join(sorted(evidence_codes)),
            )
        )

    return checks, has_ambiguity


def _check_duplicates(
    invoice: Invoice,
    other_invoices: list[Invoice],
    currency: str | None,
) -> tuple[list[VerificationCheckItem], list[DuplicateFinding], int | None]:
    findings: list[DuplicateFinding] = []
    tol = rounding_tolerance(currency)

    norm_vendor = normalize_vendor_name(_effective(invoice, "vendor_name"))
    norm_inv_no = normalize_invoice_number(_effective(invoice, "invoice_number"))
    inv_total = parse_decimal_amount(_effective(invoice, "total"))
    inv_dates = parse_date_interpretations(_effective(invoice, "invoice_date"))

    for other in other_invoices:
        if other.id == invoice.id:
            continue

        other_vendor_raw = _effective(other, "vendor_name")
        other_inv_no_raw = _effective(other, "invoice_number")
        other_total = parse_decimal_amount(_effective(other, "total"))
        other_date_raw = _effective(other, "invoice_date")
        other_norm_vendor = normalize_vendor_name(other_vendor_raw)
        other_norm_inv_no = normalize_invoice_number(other_inv_no_raw)
        other_dates = parse_date_interpretations(other_date_raw)

        # Tier 1: Exact SHA-256 binary file hash match
        if invoice.file_hash and other.file_hash and invoice.file_hash == other.file_hash:
            findings.append(
                DuplicateFinding(
                    tier=1,
                    match_strength="confirmed",
                    matched_invoice_id=other.id,
                    matched_invoice_number=other_inv_no_raw,
                    matched_vendor_name=other_vendor_raw,
                    matched_total=float(other_total) if other_total is not None else None,
                    matched_invoice_date=other_date_raw,
                    reason=f"Exact SHA-256 file hash match with invoice #{other.id}.",
                    evidence={"sha256_hash": invoice.file_hash},
                )
            )
            continue

        # Tier 2: Normalized vendor name + normalized invoice number
        if norm_vendor and norm_inv_no and norm_vendor == other_norm_vendor and norm_inv_no == other_norm_inv_no:
            findings.append(
                DuplicateFinding(
                    tier=2,
                    match_strength="confirmed",
                    matched_invoice_id=other.id,
                    matched_invoice_number=other_inv_no_raw,
                    matched_vendor_name=other_vendor_raw,
                    matched_total=float(other_total) if other_total is not None else None,
                    matched_invoice_date=other_date_raw,
                    reason=f"Same normalized vendor ('{norm_vendor}') and invoice number ('{norm_inv_no}') as invoice #{other.id}.",
                    evidence={"normalized_vendor": norm_vendor, "normalized_invoice_number": norm_inv_no},
                )
            )
            continue

        # Tier 3: Same vendor + same grand total + compatible currency + close invoice date
        other_currency = detect_currency_code(_effective(other, "currency"))
        currency_compatible = (not currency or not other_currency or currency == other_currency)
        if (
            norm_vendor
            and norm_vendor == other_norm_vendor
            and currency_compatible
            and inv_total is not None
            and other_total is not None
            and abs(inv_total - other_total) <= tol
        ):
            close, day_diff = dates_are_close(inv_dates, other_dates, max_days=CLOSE_DATE_WINDOW_DAYS)
            if close:
                findings.append(
                    DuplicateFinding(
                        tier=3,
                        match_strength="possible",
                        matched_invoice_id=other.id,
                        matched_invoice_number=other_inv_no_raw,
                        matched_vendor_name=other_vendor_raw,
                        matched_total=float(other_total),
                        matched_invoice_date=other_date_raw,
                        reason=f"Possible duplicate: same vendor, matching amount ({format_amount(inv_total, currency)}), and invoice date within {day_diff} day(s) of invoice #{other.id}.",
                        evidence={
                            "normalized_vendor": norm_vendor,
                            "amount_diff": format_amount(abs(inv_total - other_total), currency),
                            "date_diff_days": day_diff,
                        },
                    )
                )

    findings.sort(key=lambda f: (f.tier, f.matched_invoice_id))
    primary_match_id = findings[0].matched_invoice_id if findings else None

    if not findings:
        check = VerificationCheckItem(
            category="duplicate",
            check_name="multi_tier_duplicate_detection",
            status="PASS",
            summary="No duplicate matches found across file hash, vendor + invoice number, or vendor + amount + close date.",
        )
    else:
        top = findings[0]
        check = VerificationCheckItem(
            category="duplicate",
            check_name="multi_tier_duplicate_detection",
            status="FAIL",
            summary=top.reason,
            expected_value="Unique invoice",
            actual_value=f"{top.match_strength} match (invoice #{top.matched_invoice_id})",
            details={
                "match_strength": top.match_strength,
                "tier": top.tier,
                "matched_invoice_ids": [f.matched_invoice_id for f in findings],
            },
        )

    return [check], findings, primary_match_id


def _check_extraction_quality(invoice: Invoice) -> list[VerificationCheckItem]:
    checks: list[VerificationCheckItem] = []
    statuses = invoice.field_statuses or {}
    doc_meta = statuses.get("_document") if isinstance(statuses.get("_document"), dict) else {}
    unreadable_doc = bool(doc_meta.get("unreadable_document", False))

    checks.append(
        VerificationCheckItem(
            category="extraction_quality",
            check_name="document_readability",
            status="FAIL" if unreadable_doc else "PASS",
            summary=(
                "Document was flagged as unreadable during extraction."
                if unreadable_doc
                else "Document is readable for structured extraction."
            ),
        )
    )

    low_conf: list[dict[str, Any]] = []
    uncertain: list[str] = []
    missing_evidence: list[str] = []

    header_keys = [
        "vendor_name",
        "vendor_address",
        "vendor_tax_id",
        "invoice_number",
        "invoice_date",
        "due_date",
        "po_number",
        "currency",
        "subtotal",
        "tax_total",
        "grand_total",
    ]
    for key in header_keys:
        meta = statuses.get(key)
        if not isinstance(meta, dict):
            continue
        conf = meta.get("confidence")
        st = meta.get("status")
        if st == "corrected":
            # Human reviewer explicitly reviewed/corrected this field.
            continue
        if conf is not None and conf < LOW_CONFIDENCE_THRESHOLD and st != "missing":
            low_conf.append({"field": key, "confidence": conf})
        if st in ("uncertain", "unreadable"):
            uncertain.append(key)
        if st == "extracted":
            ev = meta.get("evidence")
            if not isinstance(ev, dict) or not ev.get("page") or not ev.get("excerpt"):
                missing_evidence.append(key)

    # Also check line-item extraction confidence and status (skipping human-corrected lines)
    for idx, item in enumerate(invoice.line_items, start=1):
        if item.field_status == "corrected" or item.was_edited:
            continue
        if item.confidence is not None and item.confidence < LOW_CONFIDENCE_THRESHOLD:
            low_conf.append({"field": f"line_item_{idx}", "confidence": item.confidence})
        if item.field_status in ("uncertain", "unreadable"):
            uncertain.append(f"line_item_{idx}")

    checks.append(
        VerificationCheckItem(
            category="extraction_quality",
            check_name="low_confidence_fields",
            status="FAIL" if low_conf else "PASS",
            summary=(
                f"{len(low_conf)} field(s) fell below confidence threshold ({LOW_CONFIDENCE_THRESHOLD:.0%}): {', '.join(x['field'] for x in low_conf)}."
                if low_conf
                else f"All extracted fields meet confidence threshold ({LOW_CONFIDENCE_THRESHOLD:.0%})."
            ),
            details={"fields": low_conf, "threshold": LOW_CONFIDENCE_THRESHOLD},
        )
    )

    checks.append(
        VerificationCheckItem(
            category="extraction_quality",
            check_name="uncertain_or_unreadable_fields",
            status="FAIL" if uncertain else "PASS",
            summary=(
                f"Uncertain or unreadable field(s) require manual review: {', '.join(uncertain)}."
                if uncertain
                else "No fields flagged as uncertain or unreadable."
            ),
            details={"fields": uncertain},
        )
    )

    checks.append(
        VerificationCheckItem(
            category="extraction_quality",
            check_name="source_evidence_completeness",
            status="FAIL" if missing_evidence else "PASS",
            summary=(
                f"Missing page/excerpt source evidence for: {', '.join(missing_evidence)}."
                if missing_evidence
                else "Source evidence (page and excerpt) present for extracted fields."
            ),
            details={"fields": missing_evidence},
        )
    )

    return checks


def run_deterministic_verification(
    invoice: Invoice,
    other_invoices: list[Invoice],
) -> VerificationResult:
    """Execute all deterministic verification checks without any LLM calls."""
    currency = detect_currency_code(_effective(invoice, "currency"))

    arithmetic = _check_arithmetic(invoice, currency)
    required = _check_required_fields(invoice)
    date_currency, has_ambiguous_date = _check_dates_and_currency(invoice)
    dup_checks, dup_findings, primary_dup_id = _check_duplicates(invoice, other_invoices, currency)
    quality = _check_extraction_quality(invoice)

    all_checks = arithmetic + required + date_currency + dup_checks + quality

    explanations: list[str] = []
    for chk in all_checks:
        if chk.status == "FAIL":
            explanations.append(chk.summary)
    if has_ambiguous_date:
        explanations.append(
            "One or more dates are ambiguous across DD/MM and MM/DD formats; please confirm manually."
        )

    doc_meta = _field_meta(invoice, "_document")
    unreadable_doc = bool(doc_meta.get("unreadable_document", False))
    any_data = any(
        _effective(invoice, k) is not None
        for k in ("vendor_name", "invoice_number", "invoice_date", "total")
    )

    if invoice.processing_status == "failed" or unreadable_doc or not any_data:
        overall: OverallVerificationStatus = "failed"
    elif any(chk.status == "FAIL" for chk in all_checks) or has_ambiguous_date:
        overall = "needs_review"
    else:
        overall = "verified"

    return VerificationResult(
        overall_status=overall,
        duplicate_of_id=primary_dup_id,
        checks=all_checks,
        duplicate_findings=dup_findings,
        explanations=explanations,
    )
