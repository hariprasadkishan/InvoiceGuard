"""Database query service for invoices."""
from __future__ import annotations

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..models import Invoice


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
