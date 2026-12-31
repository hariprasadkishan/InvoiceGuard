"""Invoice read endpoints."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import BACKEND_ROOT, settings
from ..database import get_db
from ..schemas import (
    AuditEventListResponse,
    InvoiceCorrectionRequest,
    InvoiceDetailResponse,
    InvoiceExtractionResponse,
    InvoiceListResponse,
    InvoiceUploadResponse,
    ReviewDecisionRequest,
    VerificationReportResponse,
)
from ..services import invoice_service
from ..services.document_processor import DocumentProcessingError
from ..services.file_validation import FileValidationError
from ..services.gemini_extractor import ExtractionError, GeminiRunner
from ..services.invoice_service import ReviewBadRequestError, ReviewConflictError

router = APIRouter(prefix="/api/invoices", tags=["invoices"])

_CHUNK_SIZE = 1024 * 1024  # 1 MB


def get_gemini_runner() -> GeminiRunner | None:
    """Dependency hook allowing tests to inject a mock Gemini runner."""
    return None


async def _read_upload_bounded(upload: UploadFile, max_bytes: int) -> bytes:
    """Read upload stream in chunks, aborting cleanly if it exceeds max_bytes."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise FileValidationError(
                f"File exceeds the maximum allowed size of {settings.max_upload_mb} MB.",
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            )
        chunks.append(chunk)
    return b"".join(chunks)


@router.post(
    "/upload",
    response_model=InvoiceUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_invoice(
    response: Response,
    file: UploadFile = File(..., description="Invoice file (PDF, PNG, JPG, JPEG; max 20 MB)."),
    db: Session = Depends(get_db),
) -> InvoiceUploadResponse:
    """Upload, validate, hash, deduplicate, and preprocess an invoice PDF or image."""
    try:
        data = await _read_upload_bounded(file, settings.max_upload_bytes)
        invoice, is_duplicate, message = invoice_service.ingest_uploaded_invoice(
            db,
            raw_filename=file.filename,
            data=data,
        )
    except FileValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except DocumentProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    finally:
        await file.close()

    if is_duplicate:
        response.status_code = status.HTTP_200_OK

    return InvoiceUploadResponse(
        invoice_id=invoice.id,
        filename=invoice.original_filename,
        file_type=invoice.mime_type or "application/octet-stream",
        file_size_bytes=invoice.file_size_bytes,
        sha256_hash=invoice.file_hash,
        upload_status="duplicate" if is_duplicate else "uploaded",
        processing_status=invoice.processing_status,
        page_count=invoice.page_count,
        has_embedded_text=invoice.has_embedded_text,
        rendered_pages_count=len(invoice.rendered_pages or []),
        duplicate=is_duplicate,
        duplicate_of_invoice_id=invoice.id if is_duplicate else None,
        message=message,
    )


@router.post("/{invoice_id}/extract", response_model=InvoiceExtractionResponse)
def extract_invoice(
    invoice_id: int,
    db: Session = Depends(get_db),
    runner: GeminiRunner | None = Depends(get_gemini_runner),
) -> InvoiceExtractionResponse:
    """Run Gemini AI structured extraction on an uploaded invoice."""
    try:
        invoice, run, extracted_summary = invoice_service.run_invoice_extraction(
            db,
            invoice_id,
            runner=runner,
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ReviewConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except ExtractionError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=str(exc),
        ) from exc

    doc_meta = (invoice.field_statuses or {}).get("_document", {})
    unreadable = bool(doc_meta.get("unreadable_document", False))
    message = (
        "Document appears unreadable; fields flagged for manual review."
        if unreadable
        else f"Extraction completed ({len(extracted_summary['line_items'])} line item(s))."
    )
    return InvoiceExtractionResponse(
        invoice_id=invoice.id,
        extraction_run_id=run.id,
        provider=run.provider,
        model_name=run.model_name,
        processing_status=invoice.processing_status,
        unreadable_document=unreadable,
        document_type=doc_meta.get("document_type"),
        line_items_count=len(extracted_summary["line_items"]),
        tax_breakdown=invoice.extracted_tax_breakdown or [],
        field_statuses=invoice.field_statuses or {},
        extracted_fields=extracted_summary,
        latency_ms=run.latency_ms,
        message=message,
    )


@router.post("/{invoice_id}/verify", response_model=VerificationReportResponse)
def verify_invoice(
    invoice_id: int,
    db: Session = Depends(get_db),
) -> VerificationReportResponse:
    """Run deterministic verification checks and multi-tier duplicate detection."""
    try:
        return invoice_service.verify_invoice(db, invoice_id)
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.patch("/{invoice_id}", response_model=InvoiceDetailResponse)
def correct_invoice(
    invoice_id: int,
    payload: InvoiceCorrectionRequest,
    db: Session = Depends(get_db),
) -> InvoiceDetailResponse:
    """Apply human corrections to invoice and line-item fields without overwriting extracted_*."""
    try:
        return invoice_service.apply_invoice_corrections(db, invoice_id, payload)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ReviewBadRequestError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/{invoice_id}/decision", response_model=InvoiceDetailResponse)
def submit_review_decision(
    invoice_id: int,
    payload: ReviewDecisionRequest,
    db: Session = Depends(get_db),
) -> InvoiceDetailResponse:
    """Record a human reviewer decision (approve, needs_review, flag_duplicate, reject)."""
    try:
        return invoice_service.record_review_decision(db, invoice_id, payload)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ReviewBadRequestError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except ReviewConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.get("/events", response_model=AuditEventListResponse)
def list_events(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_db),
) -> AuditEventListResponse:
    """Return paginated audit events across all invoices, newest first."""
    items, total = invoice_service.list_audit_events(db, skip=skip, limit=limit)
    return AuditEventListResponse(items=items, total=total, skip=skip, limit=limit)


@router.get("", response_model=InvoiceListResponse)
def list_invoices(
    verification_status: str | None = Query(
        default=None,
        description="Filter by verification status (pending, verified, needs_review, duplicate, failed).",
    ),
    review_status: str | None = Query(
        default=None,
        description="Filter by review status (pending_review, approved, held, auto_verified, rejected).",
    ),
    processing_status: str | None = Query(
        default=None,
        description="Filter by processing status (uploaded, processing, completed, failed).",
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
        processing_status=processing_status,
        search=search,
        skip=skip,
        limit=limit,
    )
    return InvoiceListResponse(items=items, total=total, skip=skip, limit=limit)


def _safe_resolve_under(base_dir: Path, raw_path: str | None) -> Path | None:
    if not raw_path:
        return None
    candidate = Path(raw_path)
    resolved = candidate.resolve() if candidate.is_absolute() else (BACKEND_ROOT / candidate).resolve()
    try:
        resolved.relative_to(base_dir.resolve())
    except ValueError:
        return None
    return resolved


@router.get("/{invoice_id}/file")
def get_invoice_file(invoice_id: int, db: Session = Depends(get_db)) -> FileResponse:
    """Serve the original uploaded invoice document inline."""
    invoice = invoice_service.get_invoice_by_id(db, invoice_id)
    if invoice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Invoice {invoice_id} not found.")
    file_path = _safe_resolve_under(settings.upload_dir, invoice.stored_path)
    if file_path is None or not file_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored invoice file not found.")
    return FileResponse(
        path=str(file_path),
        media_type=invoice.mime_type or "application/octet-stream",
        filename=invoice.original_filename,
        content_disposition_type="inline",
    )


@router.get("/{invoice_id}/pages/{page_num}")
def get_invoice_page(
    invoice_id: int,
    page_num: int,
    db: Session = Depends(get_db),
) -> FileResponse:
    """Serve a rendered PNG page (1-indexed) for a processed PDF invoice."""
    if page_num < 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Page number must be >= 1.")
    invoice = invoice_service.get_invoice_by_id(db, invoice_id)
    if invoice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Invoice {invoice_id} not found.")
    pages = invoice.rendered_pages or []
    if page_num > len(pages):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Rendered page {page_num} not found for invoice {invoice_id}.",
        )
    page_path = _safe_resolve_under(settings.rendered_pages_dir, pages[page_num - 1])
    if page_path is None or not page_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rendered page image missing.")
    return FileResponse(
        path=str(page_path),
        media_type="image/png",
        filename=f"{invoice.id}_page_{page_num}.png",
        content_disposition_type="inline",
    )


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
