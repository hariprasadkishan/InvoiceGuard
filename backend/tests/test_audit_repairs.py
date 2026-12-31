"""Comprehensive regression tests for application-wide bug hunt and repairs."""
from __future__ import annotations

import io
import json
import shutil
import tempfile
from decimal import Decimal
from pathlib import Path

import pymupdf
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.services.normalization import detect_currency_code, parse_decimal_amount
from tests.test_extraction import FakeGeminiRunner, _make_clean_payload, _num_field, _text_field


def _make_multipage_pdf(pages: int = 2) -> bytes:
    doc = pymupdf.open()
    for i in range(1, pages + 1):
        page = doc.new_page()
        page.insert_text((72, 72), f"Invoice Page {i}\nAcme Supplies Ltd.\nTotal: $100.00")
    raw = doc.tobytes()
    doc.close()
    return raw


def _make_rotated_jpeg_bytes() -> bytes:
    """Create a JPEG (100x200) tagged with EXIF Orientation=6 (90° CW)."""
    img = Image.new("RGB", (100, 200), color=(230, 230, 240))
    exif = Image.Exif()
    exif[274] = 6  # Rotate 90 CW -> upright dimensions should become 200x100
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


@pytest.fixture()
def isolated_app(monkeypatch):
    tmp_dir = Path(tempfile.mkdtemp(prefix="ig_audit_test_"))
    db_url = f"sqlite:///{(tmp_dir / 'audit.db').as_posix()}"

    from app import config, database, main, models  # noqa: F401
    from app.routers import invoices as invoices_router
    from app.services import invoice_service

    new_settings = config.Settings(
        database_url=db_url,
        upload_dir=tmp_dir / "uploads",
        rendered_pages_dir=tmp_dir / "rendered_pages",
        max_upload_mb=1,
        max_pdf_pages=5,
        gemini_api_key="audit-secret-key",
        gemini_model="gemini-2.5-flash",
        gemini_max_retries=1,
        gemini_timeout_s=15,
    )
    monkeypatch.setattr(config, "settings", new_settings)
    monkeypatch.setattr(invoice_service, "settings", new_settings)
    monkeypatch.setattr(invoices_router, "settings", new_settings)

    eng = database._create_engine(db_url)
    SessionLocal = database.sessionmaker(
        bind=eng, autoflush=False, autocommit=False, expire_on_commit=False
    )
    database.Base.metadata.create_all(bind=eng)
    database._ensure_invoice_processing_columns(eng)

    def _override_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[database.get_db] = _override_db
    try:
        yield main.app, invoices_router, SessionLocal, new_settings
    finally:
        main.app.dependency_overrides.clear()
        eng.dispose()
        shutil.rmtree(tmp_dir, ignore_errors=True)


def test_corrupt_pdf_rejected_without_leaving_orphan_row_or_file(isolated_app):
    app, _, _, cfg = isolated_app
    corrupt = b"%PDF-1.7\nnot-a-valid-pdf-stream-at-all"

    with TestClient(app) as client:
        r = client.post(
            "/api/invoices/upload",
            files={"file": ("corrupt.pdf", corrupt, "application/pdf")},
        )
        assert r.status_code == 422, r.text
        assert client.get("/api/invoices").json()["total"] == 0
        assert list(cfg.upload_dir.glob("*")) == []


def test_empty_oversized_and_path_traversal_uploads(isolated_app):
    app, _, _, _ = isolated_app

    with TestClient(app) as client:
        # Empty file -> 400
        r_empty = client.post(
            "/api/invoices/upload",
            files={"file": ("empty.pdf", b"", "application/pdf")},
        )
        assert r_empty.status_code == 400

        # Oversized (> 1 MB test cap) -> 413
        big = b"%PDF-1.4\n" + (b"A" * (1024 * 1024 + 64))
        r_big = client.post(
            "/api/invoices/upload",
            files={"file": ("huge.pdf", big, "application/pdf")},
        )
        assert r_big.status_code == 413

        # Unsupported extension -> 400
        r_exe = client.post(
            "/api/invoices/upload",
            files={"file": ("malware.exe", b"MZ\x90\x00", "application/octet-stream")},
        )
        assert r_exe.status_code == 400

        # Path traversal filename sanitized safely for display only
        r_trav = client.post(
            "/api/invoices/upload",
            files={"file": ("../../etc/passwd.pdf", _make_multipage_pdf(1), "application/pdf")},
        )
        assert r_trav.status_code == 201, r_trav.text
        assert "/" not in r_trav.json()["filename"]
        assert "\\" not in r_trav.json()["filename"]
        assert ".." not in r_trav.json()["filename"]


def test_multipage_pdf_and_exif_rotated_jpeg_processing(isolated_app):
    app, router, _, _ = isolated_app
    fake = FakeGeminiRunner(json.dumps(_make_clean_payload()))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        # 2-page PDF
        r_pdf = client.post(
            "/api/invoices/upload",
            files={"file": ("two_pages.pdf", _make_multipage_pdf(2), "application/pdf")},
        )
        assert r_pdf.status_code == 201, r_pdf.text
        pdf_id = r_pdf.json()["invoice_id"]
        assert r_pdf.json()["page_count"] == 2
        assert r_pdf.json()["rendered_pages_count"] == 2
        assert client.get(f"/api/invoices/{pdf_id}/pages/2").status_code == 200
        assert client.get(f"/api/invoices/{pdf_id}/pages/3").status_code == 404

        assert client.post(f"/api/invoices/{pdf_id}/extract").status_code == 200
        assert fake.calls[-1]["media_count"] == 2

        # EXIF-rotated JPEG gets upright rendered preview PNG & sends upright PNG to Gemini
        r_jpg = client.post(
            "/api/invoices/upload",
            files={"file": ("phone_photo.jpg", _make_rotated_jpeg_bytes(), "image/jpeg")},
        )
        assert r_jpg.status_code == 201, r_jpg.text
        jpg_id = r_jpg.json()["invoice_id"]
        assert r_jpg.json()["rendered_pages_count"] == 1
        upright_resp = client.get(f"/api/invoices/{jpg_id}/pages/1")
        assert upright_resp.status_code == 200
        with Image.open(io.BytesIO(upright_resp.content)) as im:
            assert im.size == (200, 100)  # Transposed upright from 100x200!

        assert client.post(f"/api/invoices/{jpg_id}/extract").status_code == 200
        assert fake.calls[-1]["media_mimes"] == ["image/png"]


def test_gemini_rejects_non_finite_json_constants(isolated_app):
    app, router, _, _ = isolated_app
    bad_json = '{"vendor_name": {"value": "Acme"}, "grand_total": {"value": NaN}}'
    app.dependency_overrides[router.get_gemini_runner] = lambda: FakeGeminiRunner(bad_json)

    with TestClient(app) as client:
        inv_id = client.post(
            "/api/invoices/upload",
            files={"file": ("nan.pdf", _make_multipage_pdf(1), "application/pdf")},
        ).json()["invoice_id"]
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 502
        assert client.get(f"/api/invoices/{inv_id}").json()["processing_status"] == "failed"


def test_corrections_reject_nan_and_inf(isolated_app):
    app, _, _, _ = isolated_app
    with TestClient(app) as client:
        inv_id = client.post(
            "/api/invoices/upload",
            files={"file": ("inv.pdf", _make_multipage_pdf(1), "application/pdf")},
        ).json()["invoice_id"]

        r = client.patch(
            f"/api/invoices/{inv_id}",
            content='{"total": NaN}',
            headers={"Content-Type": "application/json"},
        )
        assert r.status_code == 422


def test_normalization_edge_cases():
    assert parse_decimal_amount(float("nan")) is None
    assert parse_decimal_amount(float("inf")) is None
    assert parse_decimal_amount(Decimal("NaN")) is None
    assert detect_currency_code("AED 100") == "AED"
    assert detect_currency_code("Rs. 500") == "INR"
    assert detect_currency_code("SGD") == "SGD"


def test_verification_negative_amounts_missing_tax_and_line_confidence(isolated_app):
    app, _, SessionLocal, _ = isolated_app
    from app.models import Invoice, InvoiceLineItem

    with SessionLocal() as db:
        inv = Invoice(
            file_hash="n" * 64,
            original_filename="neg.pdf",
            mime_type="application/pdf",
            file_size_bytes=500,
            page_count=1,
            processing_status="completed",
            verification_status="pending",
            review_status="pending_review",
            extracted_vendor_name="Acme Supplies",
            extracted_invoice_number="INV-NEG-1",
            extracted_invoice_date="24 Dec 2026",
            extracted_currency="USD",
            extracted_subtotal=100.0,
            extracted_tax=None,  # Missing tax, but subtotal 100 != total 120!
            extracted_tax_breakdown=[{"label": "VAT", "amount": None}],
            extracted_total=120.0,
            field_statuses={
                "vendor_name": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": "Acme"}},
                "invoice_number": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": "INV-NEG-1"}},
                "invoice_date": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": "24 Dec 2026"}},
                "currency": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": "$"}},
                "subtotal": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": "$100.00"}},
                "grand_total": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": "$120.00"}},
                "_document": {"document_type": "invoice", "unreadable_document": False},
            },
        )
        db.add(inv)
        db.flush()
        db.add(
            InvoiceLineItem(
                invoice_id=inv.id,
                line_order=0,
                extracted_description="Refunded line",
                extracted_quantity=-2,
                extracted_unit_price=50.0,
                extracted_amount=-100.0,
                field_status="uncertain",
                confidence=0.45,
            )
        )
        db.commit()
        inv_id = inv.id

    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        all_checks = {
            c["check_name"]: c
            for c in (
                report["arithmetic_checks"]
                + report["required_field_checks"]
                + report["date_currency_checks"]
                + report["extraction_quality_checks"]
            )
        }
        assert all_checks["negative_amounts_check"]["status"] == "FAIL"
        assert all_checks["subtotal_plus_tax_eq_grand_total"]["status"] == "FAIL"
        assert all_checks["low_confidence_fields"]["status"] == "FAIL"
        assert all_checks["uncertain_or_unreadable_fields"]["status"] == "FAIL"


def test_tier3_duplicate_does_not_false_positive_across_currencies(isolated_app):
    app, _, SessionLocal, _ = isolated_app
    from app.models import Invoice

    def _mk(file_hash, inv_no, cur, sym):
        return Invoice(
            file_hash=file_hash,
            original_filename=f"{inv_no}.pdf",
            processing_status="completed",
            extracted_vendor_name="Global Corp",
            extracted_invoice_number=inv_no,
            extracted_invoice_date="24 Dec 2026",
            extracted_currency=cur,
            extracted_subtotal=100.0,
            extracted_tax=0.0,
            extracted_total=100.0,
            field_statuses={
                "vendor_name": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": "Global Corp"}},
                "invoice_number": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": inv_no}},
                "invoice_date": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": "24 Dec 2026"}},
                "currency": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": sym}},
                "subtotal": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": f"{sym}100"}},
                "tax_total": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": f"{sym}0"}},
                "grand_total": {"status": "extracted", "confidence": 0.99, "evidence": {"page": 1, "excerpt": f"{sym}100"}},
                "_document": {"document_type": "invoice", "unreadable_document": False},
            },
        )

    with SessionLocal() as db:
        db.add(_mk("x" * 64, "INV-USD-1", "USD", "$"))
        inr = _mk("y" * 64, "INV-INR-1", "INR", "₹")
        db.add(inr)
        db.commit()
        inr_id = inr.id

    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inr_id}/verify").json()
        assert report["duplicate_findings"] == []
        assert report["overall_status"] == "verified"


def test_re_extraction_preserves_corrected_badges_and_avoids_duplicate_lines(isolated_app):
    app, router, _, _ = isolated_app
    app.dependency_overrides[router.get_gemini_runner] = lambda: FakeGeminiRunner(
        json.dumps(_make_clean_payload())
    )

    with TestClient(app) as client:
        inv_id = client.post(
            "/api/invoices/upload",
            files={"file": ("reex.pdf", _make_multipage_pdf(1), "application/pdf")},
        ).json()["invoice_id"]
        assert client.post(f"/api/invoices/{inv_id}/extract").status_code == 200

        detail1 = client.get(f"/api/invoices/{inv_id}").json()
        line_id = detail1["line_items"][0]["id"]

        # Human edits vendor_name and line item 0
        patch = client.patch(
            f"/api/invoices/{inv_id}",
            json={
                "vendor_name": "Acme Verified Corp",
                "line_items": [{"id": line_id, "quantity": 12}],
                "reviewer": "clerk",
                "re_verify": False,
            },
        )
        assert patch.status_code == 200, patch.text

        # Re-run extraction
        assert client.post(f"/api/invoices/{inv_id}/extract").status_code == 200
        detail2 = client.get(f"/api/invoices/{inv_id}").json()
        assert detail2["corrected_vendor_name"] == "Acme Verified Corp"
        assert detail2["field_statuses"]["vendor_name"]["status"] == "corrected"
        assert len(detail2["line_items"]) == 1  # No duplicated line item!
        assert detail2["verification_status"] == "needs_review" or detail2["verification_status"] == "pending"


def test_repeated_decisions_and_events_endpoint_and_processing_filter(isolated_app):
    app, router, SessionLocal, _ = isolated_app
    payload = _make_clean_payload(
        invoice_number=_text_field("INV-DEC-1", excerpt="INV-DEC-1"),
    )
    payload["po_number"] = _text_field("PO-1", conf=0.98, status="extracted", excerpt="PO-1")
    app.dependency_overrides[router.get_gemini_runner] = lambda: FakeGeminiRunner(json.dumps(payload))

    with TestClient(app) as client:
        inv_id = client.post(
            "/api/invoices/upload",
            files={"file": ("dec.pdf", _make_multipage_pdf(1), "application/pdf")},
        ).json()["invoice_id"]
        assert client.post(f"/api/invoices/{inv_id}/extract").status_code == 200
        v = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert v["overall_status"] == "verified"

        # First approve succeeds
        a1 = client.post(
            f"/api/invoices/{inv_id}/decision",
            json={"decision": "approve", "reviewer": "alice"},
        )
        assert a1.status_code == 200

        # Repeated approve blocked (409)
        a2 = client.post(
            f"/api/invoices/{inv_id}/decision",
            json={"decision": "approve", "reviewer": "alice"},
        )
        assert a2.status_code == 409

        # Processing status filter works on GET /api/invoices
        comp = client.get("/api/invoices?processing_status=completed").json()
        assert comp["total"] == 1
        fail = client.get("/api/invoices?processing_status=failed").json()
        assert fail["total"] == 0

        # GET /api/invoices/events returns global audit events (not captured by /{invoice_id})
        events = client.get("/api/invoices/events").json()
        assert events["total"] >= 4
        assert events["items"][0]["invoice_id"] == inv_id
        assert events["items"][0]["event_type"] == "approved"
        assert events["items"][0]["invoice_label"] == "INV-DEC-1"

        # Cannot approve while processing_status='processing'
        from app.models import Invoice

        with SessionLocal() as db:
            inv = db.get(Invoice, inv_id)
            inv.review_status = "pending_review"
            inv.processing_status = "processing"
            db.commit()

        blocked_proc = client.post(
            f"/api/invoices/{inv_id}/decision",
            json={"decision": "approve", "reviewer": "alice"},
        )
        assert blocked_proc.status_code == 409
        assert "still running" in blocked_proc.json()["detail"].lower()


def test_missing_vendor_flagged_for_review(isolated_app):
    app, router, _, _ = isolated_app
    payload = _make_clean_payload()
    payload["vendor_name"] = _text_field(None, conf=0.0, status="missing", reason="Header cut off")
    app.dependency_overrides[router.get_gemini_runner] = lambda: FakeGeminiRunner(json.dumps(payload))

    with TestClient(app) as client:
        inv_id = client.post(
            "/api/invoices/upload",
            files={"file": ("novendor.pdf", _make_multipage_pdf(1), "application/pdf")},
        ).json()["invoice_id"]
        assert client.post(f"/api/invoices/{inv_id}/extract").status_code == 200
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        req = {c["check_name"]: c for c in report["required_field_checks"]}
        assert req["required_vendor_name"]["status"] == "FAIL"
