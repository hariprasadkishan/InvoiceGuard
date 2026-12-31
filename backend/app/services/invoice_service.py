"""Database query service for invoices."""
from __future__ import annotations

from pathlib import Path
from threading import Lock
from typing import Any

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..config import BACKEND_ROOT, settings
from ..models import (
    ExtractionRun,
    Invoice,
    InvoiceLineItem,
    VerificationCheck,
    VerificationEvent,
    utcnow,
)
from ..schemas.review import InvoiceCorrectionRequest, ReviewDecisionRequest
from ..schemas.verification import VerificationReportResponse
from .document_processor import DocumentProcessingError, process_image, process_pdf
from .file_validation import save_hashed_file, validate_upload_bytes
from .gemini_extractor import (
    PROMPT_VERSION,
    ExtractionError,
    GeminiRunner,
    extract_invoice_with_gemini,
    scrub_secret,
)
from .verification_engine import run_deterministic_verification

_IN_FLIGHT_EXTRACTIONS: set[int] = set()
_IN_FLIGHT_LOCK = Lock()


def get_invoice_by_hash(db: Session, file_hash: str) -> Invoice | None:
    """Return an existing invoice matching an exact SHA-256 binary hash."""
    return db.scalar(select(Invoice).where(Invoice.file_hash == file_hash))


def _relative_posix(path) -> str:
    try:
        return path.resolve().relative_to(BACKEND_ROOT.resolve()).as_posix()
    except ValueError:
        return path.resolve().as_posix()


def ingest_uploaded_invoice(
    db: Session,
    *,
    raw_filename: str | None,
    data: bytes,
) -> tuple[Invoice, bool, str]:
    """Validate, hash, deduplicate, persist, and preprocess an uploaded invoice file.

    Returns (invoice, is_duplicate, message).
    """
    validated = validate_upload_bytes(
        raw_filename=raw_filename,
        data=data,
        max_upload_bytes=settings.max_upload_bytes,
    )

    existing = get_invoice_by_hash(db, validated.sha256_hash)
    if existing is not None:
        return (
            existing,
            True,
            f"Exact binary duplicate of invoice #{existing.id} ('{existing.original_filename}').",
        )

    stored_path = save_hashed_file(
        data=data,
        sha256_hash=validated.sha256_hash,
        canonical_ext=validated.canonical_ext,
        upload_dir=settings.upload_dir,
    )

    invoice = Invoice(
        file_hash=validated.sha256_hash,
        original_filename=validated.original_filename,
        stored_path=_relative_posix(stored_path),
        mime_type=validated.mime_type,
        file_size_bytes=validated.file_size_bytes,
        processing_status="processing",
        verification_status="pending",
        review_status="pending_review",
    )
    db.add(invoice)
    db.flush()

    db.add(
        VerificationEvent(
            invoice_id=invoice.id,
            event_type="received",
            actor="system",
            status_label="Received",
            message=f"Uploaded '{validated.original_filename}' ({validated.mime_type}, {validated.file_size_bytes} bytes).",
            event_metadata={"sha256_hash": validated.sha256_hash},
        )
    )
    db.commit()
    db.refresh(invoice)

    try:
        if validated.mime_type == "application/pdf":
            processed = process_pdf(
                pdf_path=stored_path,
                file_hash=validated.sha256_hash,
                rendered_pages_dir=settings.rendered_pages_dir,
                max_pages=settings.max_pdf_pages,
                render_dpi=settings.pdf_render_dpi,
                backend_root=BACKEND_ROOT,
            )
        else:
            processed = process_image(
                image_bytes=data,
                expected_mime=validated.mime_type,
                file_hash=validated.sha256_hash,
                rendered_pages_dir=settings.rendered_pages_dir,
                backend_root=BACKEND_ROOT,
            )
    except DocumentProcessingError:
        # Remove the provisional invoice record and unverified file on disk so
        # corrupt/password-protected uploads do not block future retries.
        db.delete(invoice)
        db.commit()
        try:
            stored_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise

    invoice.page_count = processed.page_count
    invoice.has_embedded_text = processed.has_embedded_text
    invoice.embedded_text = processed.embedded_text
    invoice.rendered_pages = processed.rendered_pages
    invoice.processing_status = "uploaded"
    invoice.error_message = None
    db.commit()
    db.refresh(invoice)

    if validated.mime_type == "application/pdf" and not processed.has_embedded_text:
        msg = (
            f"Scanned PDF uploaded and rendered ({processed.page_count} page"
            f"{'s' if processed.page_count != 1 else ''}; no embedded text detected)."
        )
    elif validated.mime_type == "application/pdf":
        msg = (
            f"PDF uploaded and processed ({processed.page_count} page"
            f"{'s' if processed.page_count != 1 else ''}; embedded text extracted)."
        )
    else:
        msg = "Image uploaded and verified successfully."

    return invoice, False, msg


def _resolve_backend_path(raw_path: str | None) -> Path | None:
    if not raw_path:
        return None
    p = Path(raw_path)
    return p if p.is_absolute() else (BACKEND_ROOT / p).resolve()


def _field_meta(field_obj) -> dict[str, Any]:
    return {
        "status": field_obj.status,
        "confidence": field_obj.confidence,
        "uncertainty_reason": field_obj.uncertainty_reason,
        "evidence": field_obj.evidence.model_dump() if field_obj.evidence else None,
    }


def run_invoice_extraction(
    db: Session,
    invoice_id: int,
    *,
    runner: GeminiRunner | None = None,
) -> tuple[Invoice, ExtractionRun, dict[str, Any]]:
    """Run Gemini AI extraction for an uploaded invoice and persist audit + extracted fields.

    - Guards against duplicate simultaneous extraction calls for the same invoice (HTTP 409).
    - Stores every attempt (including failures & raw AI responses) in extraction_runs.
    - Guarantees an invoice never remains stuck in 'processing' if an error occurs.
    - Preserves human-corrected values (corrected_*) completely untouched.
    - Does NOT perform or trust arithmetic verification (handled in a separate milestone).
    """
    with _IN_FLIGHT_LOCK:
        if invoice_id in _IN_FLIGHT_EXTRACTIONS:
            raise ReviewConflictError(
                f"Extraction is already running for invoice #{invoice_id}. Please wait for it to finish."
            )
        _IN_FLIGHT_EXTRACTIONS.add(invoice_id)

    try:
        invoice = get_invoice_by_id(db, invoice_id)
        if invoice is None:
            raise LookupError(f"Invoice {invoice_id} not found.")

        prev_attempts = [r.attempt_number for r in invoice.extraction_runs]
        next_attempt = max(prev_attempts, default=0) + 1

        invoice.processing_status = "processing"
        invoice.error_message = None
        invoice.updated_at = utcnow()
        db.commit()

        stored_path = _resolve_backend_path(invoice.stored_path)
        rendered_paths = [
            resolved
            for p in (invoice.rendered_pages or [])
            if (resolved := _resolve_backend_path(p)) is not None
        ]

        try:
            result = extract_invoice_with_gemini(
                settings=settings,
                stored_path=stored_path,
                mime_type=invoice.mime_type,
                has_embedded_text=invoice.has_embedded_text,
                embedded_text=invoice.embedded_text,
                rendered_pages=rendered_paths,
                runner=runner,
            )
        except ExtractionError as exc:
            failed_run = ExtractionRun(
                invoice_id=invoice.id,
                attempt_number=next_attempt,
                provider="gemini",
                model_name=settings.gemini_model,
                status=exc.run_status,
                prompt_version=PROMPT_VERSION,
                raw_response=exc.raw_response,
                latency_ms=exc.latency_ms,
                token_usage=exc.token_usage,
                error_message=str(exc),
                is_active=False,
            )
            db.add(failed_run)
            invoice.processing_status = "failed"
            invoice.error_message = str(exc)
            invoice.updated_at = utcnow()
            db.add(
                VerificationEvent(
                    invoice_id=invoice.id,
                    event_type="failed",
                    actor="system",
                    status_label="Extraction failed",
                    message=str(exc),
                    event_metadata={"attempt_number": next_attempt, "run_status": exc.run_status},
                )
            )
            db.commit()
            raise
        except Exception as exc:
            safe_msg = scrub_secret(
                f"Unexpected extraction failure ({type(exc).__name__}): {str(exc)[:300]}",
                settings.gemini_api_key,
            )
            db.rollback()
            invoice = get_invoice_by_id(db, invoice_id)
            if invoice is not None:
                db.add(
                    ExtractionRun(
                        invoice_id=invoice.id,
                        attempt_number=next_attempt,
                        provider="gemini",
                        model_name=settings.gemini_model,
                        status="failed",
                        prompt_version=PROMPT_VERSION,
                        error_message=safe_msg,
                        is_active=False,
                    )
                )
                invoice.processing_status = "failed"
                invoice.error_message = safe_msg
                invoice.updated_at = utcnow()
                db.add(
                    VerificationEvent(
                        invoice_id=invoice.id,
                        event_type="failed",
                        actor="system",
                        status_label="Extraction failed",
                        message=safe_msg,
                        event_metadata={"attempt_number": next_attempt, "run_status": "failed"},
                    )
                )
                db.commit()
            raise ExtractionError(safe_msg, status_code=502, run_status="failed") from exc

        # Mark previous extraction runs inactive while keeping them for full audit history
        for old_run in invoice.extraction_runs:
            old_run.is_active = False

        parsed = result.parsed
        run = ExtractionRun(
            invoice_id=invoice.id,
            attempt_number=next_attempt,
            provider=result.provider,
            model_name=result.model_name,
            status="succeeded",
            prompt_version=result.prompt_version,
            raw_response=result.raw_response,
            parsed_payload=parsed.model_dump(),
            confidence_summary=result.confidence_summary,
            latency_ms=result.latency_ms,
            token_usage=result.token_usage,
            error_message=None,
            is_active=True,
        )
        db.add(run)
        db.flush()

        # Store original AI-extracted values ONLY (never overwrite corrected_* columns)
        invoice.extracted_vendor_name = parsed.vendor_name.value
        invoice.extracted_vendor_address = parsed.vendor_address.value
        invoice.extracted_vendor_tax_id = parsed.vendor_tax_id.value
        invoice.extracted_invoice_number = parsed.invoice_number.value
        invoice.extracted_invoice_date = parsed.invoice_date.value
        invoice.extracted_due_date = parsed.due_date.value
        invoice.extracted_po_number = parsed.po_number.value
        invoice.extracted_currency = parsed.currency.value
        invoice.extracted_subtotal = parsed.subtotal.value
        invoice.extracted_tax = parsed.tax_total.value
        invoice.extracted_tax_breakdown = [t.model_dump() for t in parsed.tax_breakdown]
        invoice.extracted_total = parsed.grand_total.value

        previous_field_statuses = dict(invoice.field_statuses or {})
        field_statuses = {
            "vendor_name": _field_meta(parsed.vendor_name),
            "vendor_address": _field_meta(parsed.vendor_address),
            "vendor_tax_id": _field_meta(parsed.vendor_tax_id),
            "invoice_number": _field_meta(parsed.invoice_number),
            "invoice_date": _field_meta(parsed.invoice_date),
            "due_date": _field_meta(parsed.due_date),
            "po_number": _field_meta(parsed.po_number),
            "currency": _field_meta(parsed.currency),
            "subtotal": _field_meta(parsed.subtotal),
            "tax_total": _field_meta(parsed.tax_total),
            "grand_total": _field_meta(parsed.grand_total),
            "_document": {
                "document_type": parsed.document_type,
                "unreadable_document": parsed.unreadable_document,
                "notes": parsed.notes,
            },
        }
        # Preserve human-corrected field badges & audit metadata across re-extraction
        for key, prev_meta in previous_field_statuses.items():
            if (
                key != "_document"
                and isinstance(prev_meta, dict)
                and prev_meta.get("status") == "corrected"
            ):
                field_statuses[key] = prev_meta
        invoice.field_statuses = field_statuses
        invoice.extracted_at = utcnow()
        invoice.updated_at = utcnow()
        invoice.error_message = None

        if parsed.unreadable_document:
            invoice.processing_status = "completed"
            invoice.verification_status = "needs_review"
        else:
            invoice.processing_status = "completed"
            has_uncertain = any(
                getattr(parsed, key).status in ("missing", "uncertain", "unreadable")
                for key in ("vendor_name", "invoice_number", "invoice_date", "currency", "grand_total")
            )
            # Re-extraction changes underlying extracted values, so prior verified/duplicate
            # status must be re-verified rather than left stale.
            invoice.verification_status = "needs_review" if has_uncertain else "pending"

        # Replace only non-edited extracted line items to preserve human corrections
        # and avoid duplicating line orders that already have a human-edited row.
        edited_orders = {
            item.line_order for item in invoice.line_items if item.was_edited
        }
        db.execute(
            delete(InvoiceLineItem).where(
                InvoiceLineItem.invoice_id == invoice.id,
                InvoiceLineItem.was_edited.is_(False),
            )
        )
        for idx, item in enumerate(parsed.line_items):
            if idx in edited_orders:
                continue
            statuses = {
                item.description.status,
                item.quantity.status,
                item.unit_price.status,
                item.line_total.status,
            }
            if "unreadable" in statuses:
                line_status = "unreadable"
            elif "uncertain" in statuses or "missing" in statuses:
                line_status = "uncertain"
            else:
                line_status = "extracted"

            confs = [
                c
                for c in (
                    item.description.confidence,
                    item.quantity.confidence,
                    item.unit_price.confidence,
                    item.line_total.confidence,
                )
                if c is not None
            ]
            avg_conf = round(sum(confs) / len(confs), 4) if confs else None

            evidence = {
                "description": item.description.evidence.model_dump() if item.description.evidence else None,
                "quantity": item.quantity.evidence.model_dump() if item.quantity.evidence else None,
                "unit_price": item.unit_price.evidence.model_dump() if item.unit_price.evidence else None,
                "line_total": item.line_total.evidence.model_dump() if item.line_total.evidence else None,
            }

            db.add(
                InvoiceLineItem(
                    invoice_id=invoice.id,
                    line_order=idx,
                    extracted_description=item.description.value,
                    extracted_quantity=item.quantity.value,
                    extracted_unit_price=item.unit_price.value,
                    extracted_amount=item.line_total.value,
                    field_status=line_status,
                    confidence=avg_conf,
                    evidence=evidence,
                    was_edited=False,
                )
            )

        event_message = (
            f"AI extraction completed (attempt #{next_attempt}), document flagged as unreadable."
            if parsed.unreadable_document
            else f"AI extraction completed (attempt #{next_attempt}, {len(parsed.line_items)} line item(s))."
        )
        db.add(
            VerificationEvent(
                invoice_id=invoice.id,
                event_type="extracted",
                actor="system",
                status_label="Needs review" if parsed.unreadable_document else "Extracted",
                message=event_message,
                event_metadata={
                    "extraction_run_id": run.id,
                    "model_name": result.model_name,
                    "unreadable_document": parsed.unreadable_document,
                },
            )
        )
        db.commit()
        db.refresh(invoice)
        db.refresh(run)

        extracted_summary = {
            "vendor_name": parsed.vendor_name.model_dump(),
            "vendor_address": parsed.vendor_address.model_dump(),
            "vendor_tax_id": parsed.vendor_tax_id.model_dump(),
            "invoice_number": parsed.invoice_number.model_dump(),
            "invoice_date": parsed.invoice_date.model_dump(),
            "due_date": parsed.due_date.model_dump(),
            "po_number": parsed.po_number.model_dump(),
            "currency": parsed.currency.model_dump(),
            "subtotal": parsed.subtotal.model_dump(),
            "tax_total": parsed.tax_total.model_dump(),
            "grand_total": parsed.grand_total.model_dump(),
            "line_items": [li.model_dump() for li in parsed.line_items],
        }
        return invoice, run, extracted_summary
    finally:
        with _IN_FLIGHT_LOCK:
            _IN_FLIGHT_EXTRACTIONS.discard(invoice_id)


def verify_invoice(db: Session, invoice_id: int) -> VerificationReportResponse:
    """Run deterministic verification & multi-tier duplicate detection and persist results."""
    invoice = get_invoice_by_id(db, invoice_id)
    if invoice is None:
        raise LookupError(f"Invoice {invoice_id} not found.")

    other_invoices = list(
        db.scalars(select(Invoice).where(Invoice.id != invoice.id))
    )
    result = run_deterministic_verification(invoice, other_invoices)

    # Link to the active extraction run if present
    active_run_id = next(
        (r.id for r in invoice.extraction_runs if r.is_active),
        None,
    )

    # Replace previous verification checks for this invoice with the fresh deterministic run
    db.execute(
        delete(VerificationCheck).where(VerificationCheck.invoice_id == invoice.id)
    )
    for chk in result.checks:
        db.add(
            VerificationCheck(
                invoice_id=invoice.id,
                extraction_run_id=active_run_id,
                category=chk.category,
                check_name=chk.check_name,
                status=chk.status,
                summary=chk.summary,
                expected_value=chk.expected_value,
                actual_value=chk.actual_value,
                details=chk.details,
            )
        )

    now = utcnow()
    invoice.verification_status = result.overall_status
    invoice.duplicate_of_id = result.duplicate_of_id
    invoice.verified_at = now

    passed_count = sum(1 for c in result.checks if c.status == "PASS")
    failed_count = sum(1 for c in result.checks if c.status == "FAIL")
    na_count = sum(1 for c in result.checks if c.status == "NOT_APPLICABLE")

    event_label = (
        "Verified"
        if result.overall_status == "verified"
        else "Failed"
        if result.overall_status == "failed"
        else "Needs review"
    )
    db.add(
        VerificationEvent(
            invoice_id=invoice.id,
            event_type="arithmetic",
            actor="system",
            status_label=event_label,
            message=(
                f"Deterministic verification completed: {result.overall_status} "
                f"({passed_count} passed, {failed_count} failed, {na_count} n/a)."
            ),
            event_metadata={
                "overall_status": result.overall_status,
                "duplicate_of_id": result.duplicate_of_id,
                "duplicate_count": len(result.duplicate_findings),
            },
        )
    )
    db.commit()

    return VerificationReportResponse(
        invoice_id=invoice.id,
        overall_status=result.overall_status,
        duplicate_of_id=result.duplicate_of_id,
        checks_total=len(result.checks),
        checks_passed=passed_count,
        checks_failed=failed_count,
        checks_not_applicable=na_count,
        arithmetic_checks=[c for c in result.checks if c.category == "arithmetic"],
        required_field_checks=[c for c in result.checks if c.category == "required_fields"],
        date_currency_checks=[c for c in result.checks if c.category == "date_currency"],
        duplicate_findings=result.duplicate_findings,
        extraction_quality_checks=[c for c in result.checks if c.category == "extraction_quality"],
        explanations=result.explanations,
        verified_at=now,
    )


class ReviewConflictError(ValueError):
    """Raised when a review action is blocked by validation rules (HTTP 409)."""


class ReviewBadRequestError(ValueError):
    """Raised when a correction payload references invalid items (HTTP 400)."""


_HEADER_CORRECTION_MAP: dict[str, tuple[str, str, str]] = {
    # payload_field: (extracted_col, corrected_col, field_statuses_key)
    "vendor_name": ("extracted_vendor_name", "corrected_vendor_name", "vendor_name"),
    "vendor_address": ("extracted_vendor_address", "corrected_vendor_address", "vendor_address"),
    "vendor_tax_id": ("extracted_vendor_tax_id", "corrected_vendor_tax_id", "vendor_tax_id"),
    "invoice_number": ("extracted_invoice_number", "corrected_invoice_number", "invoice_number"),
    "invoice_date": ("extracted_invoice_date", "corrected_invoice_date", "invoice_date"),
    "due_date": ("extracted_due_date", "corrected_due_date", "due_date"),
    "po_number": ("extracted_po_number", "corrected_po_number", "po_number"),
    "currency": ("extracted_currency", "corrected_currency", "currency"),
    "subtotal": ("extracted_subtotal", "corrected_subtotal", "subtotal"),
    "tax": ("extracted_tax", "corrected_tax", "tax_total"),
    "total": ("extracted_total", "corrected_total", "grand_total"),
}

_LINE_CORRECTION_MAP: dict[str, tuple[str, str]] = {
    # payload_field: (extracted_col, corrected_col)
    "description": ("extracted_description", "corrected_description"),
    "quantity": ("extracted_quantity", "corrected_quantity"),
    "unit_price": ("extracted_unit_price", "corrected_unit_price"),
    "amount": ("extracted_amount", "corrected_amount"),
}

_CRITICAL_CHECK_CATEGORIES = {"arithmetic", "required_fields", "date_currency"}


def apply_invoice_corrections(
    db: Session,
    invoice_id: int,
    payload: InvoiceCorrectionRequest,
) -> Invoice:
    """Apply human corrections to corrected_* columns without mutating extracted_*.

    Logs an audit event in verification_events and optionally re-runs deterministic
    verification against the corrected values.
    """
    invoice = get_invoice_by_id(db, invoice_id)
    if invoice is None:
        raise LookupError(f"Invoice {invoice_id} not found.")

    field_statuses = dict(invoice.field_statuses or {})
    header_changes: dict[str, dict[str, Any]] = {}
    line_changes: list[dict[str, Any]] = []

    for payload_field, (ext_col, corr_col, status_key) in _HEADER_CORRECTION_MAP.items():
        if payload_field not in payload.model_fields_set:
            continue
        raw_new = getattr(payload, payload_field)
        new_val = raw_new.strip() if isinstance(raw_new, str) else raw_new
        if new_val == "":
            new_val = None

        current_corr = getattr(invoice, corr_col)
        old_effective = current_corr if current_corr is not None else getattr(invoice, ext_col)
        current_meta_status = (
            field_statuses.get(status_key, {}).get("status")
            if isinstance(field_statuses.get(status_key), dict)
            else None
        )
        if new_val == old_effective and current_meta_status not in ("uncertain", "unreadable"):
            continue

        setattr(invoice, corr_col, new_val)

        existing_meta = (
            dict(field_statuses[status_key])
            if isinstance(field_statuses.get(status_key), dict)
            else {}
        )
        if existing_meta.get("status") != "corrected":
            existing_meta["original_status"] = existing_meta.get("status")
        existing_meta["status"] = "corrected"
        existing_meta["corrected_by"] = payload.reviewer
        existing_meta["corrected_at"] = utcnow().isoformat()
        field_statuses[status_key] = existing_meta

        header_changes[payload_field] = {
            "previous": old_effective,
            "new": new_val,
            "original_extracted": getattr(invoice, ext_col),
        }

    if payload.line_items:
        lines_by_id = {item.id: item for item in invoice.line_items}
        for line_patch in payload.line_items:
            target = lines_by_id.get(line_patch.id)
            if target is None:
                raise ReviewBadRequestError(
                    f"Line item {line_patch.id} does not belong to invoice {invoice_id}."
                )

            item_diff: dict[str, dict[str, Any]] = {}
            for lf, (ext_col, corr_col) in _LINE_CORRECTION_MAP.items():
                if lf not in line_patch.model_fields_set:
                    continue
                raw_new = getattr(line_patch, lf)
                new_val = raw_new.strip() if isinstance(raw_new, str) else raw_new
                if new_val == "":
                    new_val = None

                current_corr = getattr(target, corr_col)
                old_effective = current_corr if current_corr is not None else getattr(target, ext_col)
                if new_val == old_effective:
                    continue

                setattr(target, corr_col, new_val)
                item_diff[lf] = {
                    "previous": old_effective,
                    "new": new_val,
                    "original_extracted": getattr(target, ext_col),
                }

            if item_diff:
                target.field_status = "corrected"
                target.was_edited = True
                line_changes.append({"line_item_id": target.id, "changes": item_diff})

    if header_changes or line_changes:
        invoice.field_statuses = field_statuses
        invoice.was_edited = True
        summary_parts = []
        if header_changes:
            summary_parts.append(f"{len(header_changes)} header field(s)")
        if line_changes:
            summary_parts.append(f"{len(line_changes)} line item(s)")
        note_suffix = f" Note: {payload.note.strip()}" if payload.note and payload.note.strip() else ""

        db.add(
            VerificationEvent(
                invoice_id=invoice.id,
                event_type="edited",
                actor=payload.reviewer,
                status_label="Corrected",
                message=f"Reviewer corrected {', '.join(summary_parts)}.{note_suffix}",
                event_metadata={
                    "header_changes": header_changes,
                    "line_item_changes": line_changes,
                    "note": payload.note,
                },
            )
        )
        db.commit()

        if payload.re_verify:
            verify_invoice(db, invoice.id)

    refreshed = get_invoice_by_id(db, invoice_id)
    assert refreshed is not None
    return refreshed


def record_review_decision(
    db: Session,
    invoice_id: int,
    payload: ReviewDecisionRequest,
) -> Invoice:
    """Record a human reviewer decision with safety guardrails and full audit trail.

    Never initiates payment.
    """
    invoice = get_invoice_by_id(db, invoice_id)
    if invoice is None:
        raise LookupError(f"Invoice {invoice_id} not found.")

    prev_review_status = invoice.review_status
    prev_verification_status = invoice.verification_status
    reason = payload.reason.strip() if payload.reason and payload.reason.strip() else None

    if payload.decision == "approve":
        if invoice.review_status == "approved":
            raise ReviewConflictError(
                "This invoice has already been approved."
            )
        if invoice.processing_status == "failed":
            raise ReviewConflictError(
                "Cannot approve an invoice whose processing failed. Re-upload or fix processing first."
            )
        if invoice.processing_status == "processing":
            raise ReviewConflictError(
                "Cannot approve an invoice while extraction or processing is still running."
            )
        if invoice.verification_status == "duplicate":
            raise ReviewConflictError(
                "Cannot approve an invoice flagged as a confirmed duplicate. Move it back to needs review first if cleared."
            )

        # Ensure deterministic verification checks exist before allowing approval
        if not invoice.verification_checks:
            verify_invoice(db, invoice.id)
            invoice = get_invoice_by_id(db, invoice_id)
            assert invoice is not None

        blocking_failures: list[str] = []
        possible_duplicate_msg: str | None = None

        for chk in invoice.verification_checks:
            if chk.status != "FAIL":
                continue
            details = chk.details if isinstance(chk.details, dict) else {}

            if chk.category in _CRITICAL_CHECK_CATEGORIES:
                blocking_failures.append(f"{chk.check_name}: {chk.summary}")
            elif chk.check_name == "document_readability":
                blocking_failures.append(f"{chk.check_name}: {chk.summary}")
            elif chk.check_name == "multi_tier_duplicate_detection":
                strength = details.get("match_strength")
                if strength == "confirmed":
                    blocking_failures.append(f"{chk.check_name}: {chk.summary}")
                elif strength == "possible":
                    possible_duplicate_msg = chk.summary

        if blocking_failures:
            raise ReviewConflictError(
                "Approval blocked due to critical verification failure(s): "
                + "; ".join(blocking_failures)
            )

        if possible_duplicate_msg and not reason:
            raise ReviewConflictError(
                "Possible duplicate requires explicit reviewer confirmation reason before approval. "
                f"Detail: {possible_duplicate_msg}"
            )

        invoice.review_status = "approved"
        invoice.verified_at = utcnow()
        event_type = "approved"
        status_label = "Approved"
        msg = (
            f"Invoice approved by {payload.reviewer}."
            + (f" Reason: {reason}" if reason else "")
            + (" (Possible duplicate acknowledged.)" if possible_duplicate_msg else "")
        )

    elif payload.decision == "needs_review":
        invoice.review_status = "pending_review"
        invoice.verification_status = "needs_review"
        event_type = "needs_review"
        status_label = "Needs review"
        msg = f"Invoice marked for further review by {payload.reviewer}." + (
            f" Reason: {reason}" if reason else ""
        )

    elif payload.decision == "flag_duplicate":
        if payload.duplicate_of_id is not None:
            matched = db.get(Invoice, payload.duplicate_of_id)
            if matched is None:
                raise ReviewBadRequestError(
                    f"Referenced duplicate invoice {payload.duplicate_of_id} does not exist."
                )
            if matched.id == invoice.id:
                raise ReviewBadRequestError("An invoice cannot be flagged as a duplicate of itself.")
            invoice.duplicate_of_id = matched.id

        invoice.review_status = "held"
        invoice.verification_status = "duplicate"
        event_type = "flagged_duplicate"
        status_label = "Duplicate flagged"
        dup_note = f" (linked to invoice #{invoice.duplicate_of_id})" if invoice.duplicate_of_id else ""
        msg = f"Invoice flagged as duplicate and held by {payload.reviewer}{dup_note}." + (
            f" Reason: {reason}" if reason else ""
        )

    elif payload.decision == "reject":
        if invoice.review_status == "rejected":
            raise ReviewConflictError(
                "This invoice has already been rejected."
            )
        invoice.review_status = "rejected"
        event_type = "rejected"
        status_label = "Rejected"
        msg = f"Invoice rejected by {payload.reviewer}." + (
            f" Reason: {reason}" if reason else ""
        )
    else:
        raise ReviewBadRequestError(f"Unsupported decision '{payload.decision}'.")

    db.add(
        VerificationEvent(
            invoice_id=invoice.id,
            event_type=event_type,
            actor=payload.reviewer,
            status_label=status_label,
            message=msg,
            event_metadata={
                "decision": payload.decision,
                "reason": reason,
                "reviewer": payload.reviewer,
                "previous_review_status": prev_review_status,
                "new_review_status": invoice.review_status,
                "previous_verification_status": prev_verification_status,
                "new_verification_status": invoice.verification_status,
                "duplicate_of_id": invoice.duplicate_of_id,
                "payment_initiated": False,
            },
        )
    )
    db.commit()

    refreshed = get_invoice_by_id(db, invoice_id)
    assert refreshed is not None
    return refreshed


def list_invoices(
    db: Session,
    *,
    verification_status: str | None = None,
    review_status: str | None = None,
    processing_status: str | None = None,
    search: str | None = None,
    skip: int = 0,
    limit: int = 50,
) -> tuple[list[Invoice], int]:
    """Return a paginated slice of invoices along with the total matching count."""
    filters = []

    if verification_status:
        filters.append(Invoice.verification_status == verification_status)
    if review_status:
        filters.append(Invoice.review_status == review_status)
    if processing_status:
        filters.append(Invoice.processing_status == processing_status)
    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        filters.append(
            or_(
                func.lower(Invoice.original_filename).like(term),
                func.lower(Invoice.extracted_invoice_number).like(term),
                func.lower(Invoice.corrected_invoice_number).like(term),
                func.lower(Invoice.extracted_vendor_name).like(term),
                func.lower(Invoice.corrected_vendor_name).like(term),
                func.lower(Invoice.extracted_po_number).like(term),
                func.lower(Invoice.corrected_po_number).like(term),
            )
        )

    count_stmt = select(func.count(Invoice.id))
    items_stmt = select(Invoice).order_by(Invoice.created_at.desc(), Invoice.id.desc())

    if filters:
        count_stmt = count_stmt.where(*filters)
        items_stmt = items_stmt.where(*filters)

    total = db.scalar(count_stmt) or 0
    items = list(db.scalars(items_stmt.offset(skip).limit(limit)))
    return items, total


def list_audit_events(
    db: Session,
    *,
    skip: int = 0,
    limit: int = 100,
) -> tuple[list[dict[str, Any]], int]:
    """Return paginated audit events across all invoices, newest first."""
    total = db.scalar(select(func.count(VerificationEvent.id))) or 0
    rows = db.execute(
        select(VerificationEvent, Invoice)
        .join(Invoice, VerificationEvent.invoice_id == Invoice.id)
        .order_by(VerificationEvent.created_at.desc(), VerificationEvent.id.desc())
        .offset(skip)
        .limit(limit)
    ).all()

    items: list[dict[str, Any]] = []
    for ev, inv in rows:
        label = (
            inv.corrected_invoice_number
            or inv.extracted_invoice_number
            or inv.original_filename
        )
        items.append(
            {
                "id": ev.id,
                "invoice_id": ev.invoice_id,
                "event_type": ev.event_type,
                "actor": ev.actor,
                "status_label": ev.status_label,
                "message": ev.message,
                "event_metadata": ev.event_metadata,
                "created_at": ev.created_at,
                "invoice_label": label,
                "original_filename": inv.original_filename,
            }
        )
    return items, total


def get_invoice_by_id(db: Session, invoice_id: int) -> Invoice | None:
    """Return a single invoice with all related records eagerly loaded."""
    stmt = (
        select(Invoice)
        .where(Invoice.id == invoice_id)
        .options(
            selectinload(Invoice.line_items),
            selectinload(Invoice.verification_checks),
            selectinload(Invoice.verification_events),
            selectinload(Invoice.extraction_runs),
        )
        .execution_options(populate_existing=True)
    )
    return db.scalar(stmt)
