"""Database query service for invoices."""
from __future__ import annotations

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..config import BACKEND_ROOT, settings
from ..models import Invoice, VerificationEvent
from .document_processor import DocumentProcessingError, process_image, process_pdf
from .file_validation import save_hashed_file, validate_upload_bytes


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
