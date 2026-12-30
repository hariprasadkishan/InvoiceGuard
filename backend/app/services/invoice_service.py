"""Database query service for invoices."""
from __future__ import annotations

from pathlib import Path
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
from ..schemas.verification import VerificationReportResponse
from .document_processor import DocumentProcessingError, process_image, process_pdf
from .file_validation import save_hashed_file, validate_upload_bytes
from .gemini_extractor import (
    PROMPT_VERSION,
    ExtractionError,
    GeminiRunner,
    extract_invoice_with_gemini,
)
from .verification_engine import run_deterministic_verification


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
            )
    except DocumentProcessingError as exc:
        invoice.processing_status = "failed"
        invoice.error_message = str(exc)
        db.add(
            VerificationEvent(
                invoice_id=invoice.id,
                event_type="failed",
                actor="system",
                status_label="Failed",
                message=str(exc),
            )
        )
        db.commit()
        db.refresh(invoice)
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

    - Stores every attempt (including failures & raw AI responses) in extraction_runs.
    - Preserves human-corrected values (corrected_*) completely untouched.
    - Does NOT perform or trust arithmetic verification (handled in a separate milestone).
    """
    invoice = get_invoice_by_id(db, invoice_id)
    if invoice is None:
        raise LookupError(f"Invoice {invoice_id} not found.")

    prev_attempts = [r.attempt_number for r in invoice.extraction_runs]
    next_attempt = max(prev_attempts, default=0) + 1

    invoice.processing_status = "processing"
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
    invoice.field_statuses = field_statuses
    invoice.extracted_at = utcnow()
    invoice.error_message = None

    if parsed.unreadable_document:
        invoice.processing_status = "completed"
        invoice.verification_status = "needs_review"
    else:
        invoice.processing_status = "completed"
        if invoice.verification_status == "pending":
            has_uncertain = any(
                getattr(parsed, key).status in ("missing", "uncertain", "unreadable")
                for key in ("vendor_name", "invoice_number", "invoice_date", "grand_total")
            )
            invoice.verification_status = "needs_review" if has_uncertain else "pending"

    # Replace only non-edited extracted line items to preserve human corrections
    db.execute(
        delete(InvoiceLineItem).where(
            InvoiceLineItem.invoice_id == invoice.id,
            InvoiceLineItem.was_edited.is_(False),
        )
    )
    for idx, item in enumerate(parsed.line_items):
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


def list_invoices(
    db: Session,
    *,
    verification_status: str | None = None,
    review_status: str | None = None,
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
    )
    return db.scalar(stmt)
