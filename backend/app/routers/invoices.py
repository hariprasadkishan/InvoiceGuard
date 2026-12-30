"""Invoice read endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas import InvoiceDetailResponse, InvoiceListResponse
from ..services import invoice_service

router = APIRouter(prefix="/api/invoices", tags=["invoices"])


@router.get("", response_model=InvoiceListResponse)
def list_invoices(
    verification_status: str | None = Query(
        default=None,
        description="Filter by verification status (pending, verified, needs_review, duplicate).",
    ),
    review_status: str | None = Query(
        default=None,
        description="Filter by review status (pending_review, approved, held, auto_verified, rejected).",
    ),
    search: str | None = Query(
        default=None,
        description="Search filename, invoice number, vendor name, or PO number.",
    ),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> InvoiceListResponse:
    """Return persisted invoices with optional filtering and pagination."""
    items, total = invoice_service.list_invoices(
        db,
        verification_status=verification_status,
        review_status=review_status,
        search=search,
        skip=skip,
        limit=limit,
    )
    return InvoiceListResponse(items=items, total=total, skip=skip, limit=limit)


@router.get("/{invoice_id}", response_model=InvoiceDetailResponse)
def get_invoice(invoice_id: int, db: Session = Depends(get_db)) -> InvoiceDetailResponse:
    """Return full details for a single invoice including line items and verification history."""
    invoice = invoice_service.get_invoice_by_id(db, invoice_id)
    if invoice is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Invoice {invoice_id} not found.",
        )
    return invoice
