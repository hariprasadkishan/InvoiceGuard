"""Automated tests for Milestone 4 Gemini AI extraction (all Gemini calls mocked)."""
from __future__ import annotations

import io
import json
import os
import shutil
import tempfile
from pathlib import Path

import pymupdf
import pytest
from fastapi.testclient import TestClient
from PIL import Image


class FakeGeminiRunner:
    """Mock GeminiRunner returning pre-configured responses or raising errors."""

    def __init__(self, response_text: str | Exception) -> None:
        self.response_text = response_text
        self.calls: list[dict] = []

    def generate(
        self,
        *,
        model: str,
        system_prompt: str,
        user_text: str,
        media_parts: list[tuple[bytes, str]],
        response_schema: dict,
        timeout_s: int,
    ) -> tuple[str, dict]:
        self.calls.append(
            {
                "model": model,
                "system_prompt": system_prompt,
                "user_text": user_text,
                "media_count": len(media_parts),
                "media_mimes": [m for _, m in media_parts],
                "has_schema": bool(response_schema),
                "timeout_s": timeout_s,
            }
        )
        if isinstance(self.response_text, Exception):
            raise self.response_text
        return self.response_text, {"prompt_tokens": 120, "completion_tokens": 80, "total_tokens": 200}


def _text_field(val, conf=0.98, status="extracted", reason=None, page=1, excerpt=None):
    return {
        "value": val,
        "confidence": conf,
        "status": status,
        "uncertainty_reason": reason,
        "evidence": {"page": page, "excerpt": excerpt} if excerpt else None,
    }


def _num_field(val, conf=0.97, status="extracted", reason=None, page=1, excerpt=None):
    return {
        "value": val,
        "confidence": conf,
        "status": status,
        "uncertainty_reason": reason,
        "evidence": {"page": page, "excerpt": excerpt} if excerpt else None,
    }


def _make_clean_payload(*, line_items=None, invoice_number=None, unreadable=False) -> dict:
    return {
        "vendor_name": _text_field("Acme Supplies Ltd.", excerpt="Acme Supplies Ltd."),
        "vendor_address": _text_field("480 Civic Way, Portland, OR", excerpt="480 Civic Way"),
        "vendor_tax_id": _text_field("93-4829104", excerpt="TIN: 93-4829104"),
        "invoice_number": invoice_number or _text_field("INV-2026-1048", excerpt="INV-2026-1048"),
        "invoice_date": _text_field("24 Dec 2026", excerpt="Invoice date: 24 Dec 2026"),
        "due_date": _text_field("24 Jan 2027", excerpt="Due date: 24 Jan 2027"),
        "po_number": _text_field("PO-2026-8841", conf=0.74, status="uncertain", reason="Faint stamp", excerpt="PO-2026-8841"),
        "currency": _text_field("USD", excerpt="$"),
        "line_items": line_items
        if line_items is not None
        else [
            {
                "description": _text_field("Thermal Receipt Rolls", excerpt="Thermal Receipt Rolls"),
                "quantity": _num_field(12, excerpt="12"),
                "unit_price": _num_field(48.5, excerpt="$48.50"),
                "line_total": _num_field(582.0, excerpt="$582.00"),
            }
        ],
        "subtotal": _num_field(582.0, excerpt="Subtotal $582.00"),
        "tax_breakdown": [
            {
                "label": "Municipal Tax",
                "rate_percent": 9.0,
                "amount": 52.38,
                "confidence": 0.96,
                "status": "extracted",
                "uncertainty_reason": None,
                "evidence": {"page": 1, "excerpt": "Tax (9.0%) $52.38"},
            }
        ],
        "tax_total": _num_field(52.38, excerpt="Tax $52.38"),
        "grand_total": _num_field(634.38, excerpt="Total due $634.38"),
        "document_type": "unreadable" if unreadable else "invoice",
        "unreadable_document": unreadable,
        "notes": [],
    }


def _make_text_pdf() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Acme Supplies Ltd.\nINV-2026-1048\nTotal: $634.38")
    data = doc.tobytes()
    doc.close()
    return data


def _make_scanned_pdf() -> bytes:
    img = Image.new("RGB", (400, 200), color=(240, 240, 240))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    doc = pymupdf.open()
    page = doc.new_page(width=400, height=200)
    page.insert_image(pymupdf.Rect(0, 0, 400, 200), stream=buf.getvalue())
    data = doc.tobytes()
    doc.close()
    return data


@pytest.fixture()
def isolated_app(monkeypatch):
    tmp_dir = Path(tempfile.mkdtemp(prefix="ig_m4_test_"))
    db_url = f"sqlite:///{(tmp_dir / 'test.db').as_posix()}"

    from app import config, database, main
    from app.routers import invoices as invoices_router
    from app.services import invoice_service

    # Point settings and database engine to an isolated temp directory
    monkeypatch.setattr(config, "settings", config.Settings(
        database_url=db_url,
        upload_dir=tmp_dir / "uploads",
        rendered_pages_dir=tmp_dir / "rendered_pages",
        gemini_api_key="test-fake-key-do-not-expose",
        gemini_model="gemini-2.5-flash",
        gemini_max_retries=1,
    ))
    monkeypatch.setattr(invoice_service, "settings", config.settings)
    monkeypatch.setattr(invoices_router, "settings", config.settings)

    test_engine = database._create_engine(db_url)
    test_session = database.sessionmaker(
        bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    def _override_db():
        db = test_session()
        try:
            yield db
        finally:
            db.close()

    from app import models  # noqa: F401
    database.Base.metadata.create_all(bind=test_engine)

    main.app.dependency_overrides[database.get_db] = _override_db
    try:
        yield main.app, invoices_router, test_session
    finally:
        main.app.dependency_overrides.clear()
        test_engine.dispose()
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _upload_sample(client: TestClient, name: str, data: bytes, mime: str) -> int:
    r = client.post("/api/invoices/upload", files={"file": (name, data, mime)})
    assert r.status_code == 201, r.text
    return r.json()["invoice_id"]


def test_clean_digital_invoice_extraction(isolated_app):
    app, router, _ = isolated_app
    fake = FakeGeminiRunner(json.dumps(_make_clean_payload()))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "clean.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["processing_status"] == "completed"
        assert body["unreadable_document"] is False
        assert body["line_items_count"] == 1
        assert len(body["tax_breakdown"]) == 1
        assert body["field_statuses"]["po_number"]["status"] == "uncertain"
        assert body["field_statuses"]["invoice_number"]["evidence"]["page"] == 1

        # Verify prompt-injection defense instructions & multimodal input were sent
        assert len(fake.calls) == 1
        assert "UNTRUSTED DATA" in fake.calls[0]["system_prompt"]
        assert fake.calls[0]["media_count"] == 1
        assert fake.calls[0]["media_mimes"] == ["image/png"]

        # Verify persisted detail includes raw run audit & line items
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["extracted_vendor_name"] == "Acme Supplies Ltd."
        assert detail["extracted_total"] == 634.38
        assert len(detail["line_items"]) == 1
        assert len(detail["extraction_runs"]) == 1
        assert detail["extraction_runs"][0]["status"] == "succeeded"
        assert detail["extraction_runs"][0]["is_active"] is True


def test_scanned_invoice_uses_rendered_pages(isolated_app):
    app, router, _ = isolated_app
    fake = FakeGeminiRunner(json.dumps(_make_clean_payload()))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "scanned.pdf", _make_scanned_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 200, r.text
        assert fake.calls[0]["media_count"] == 1
        assert fake.calls[0]["media_mimes"] == ["image/png"]
        assert "No embedded text layer" in fake.calls[0]["user_text"]


def test_missing_invoice_number_is_null_and_flagged(isolated_app):
    app, router, _ = isolated_app
    payload = _make_clean_payload(
        invoice_number=_text_field(
            None, conf=0.0, status="missing", reason="No invoice number printed."
        )
    )
    fake = FakeGeminiRunner(json.dumps(payload))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "no_number.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 200, r.text
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["extracted_invoice_number"] is None
        assert detail["verification_status"] == "needs_review"
        assert detail["field_statuses"]["invoice_number"]["status"] == "missing"


def test_multiple_line_items_extracted(isolated_app):
    app, router, _ = isolated_app
    items = [
        {
            "description": _text_field("Thermal Receipt Rolls"),
            "quantity": _num_field(12),
            "unit_price": _num_field(48.5),
            "line_total": _num_field(582.0),
        },
        {
            "description": _text_field("Archival Ledger Paper A4"),
            "quantity": _num_field(8),
            "unit_price": _num_field(64.0),
            "line_total": _num_field(512.0),
        },
        {
            "description": _text_field("Tamper-Evident Envelopes"),
            "quantity": _num_field(15),
            "unit_price": _num_field(32.4),
            "line_total": _num_field(486.0),
        },
    ]
    fake = FakeGeminiRunner(json.dumps(_make_clean_payload(line_items=items)))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "multi.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 200, r.text
        assert r.json()["line_items_count"] == 3
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert len(detail["line_items"]) == 3
        assert [li["extracted_description"] for li in detail["line_items"]] == [
            "Thermal Receipt Rolls",
            "Archival Ledger Paper A4",
            "Tamper-Evident Envelopes",
        ]


def test_unreadable_invoice_flagged_for_review(isolated_app):
    app, router, _ = isolated_app
    payload = _make_clean_payload(unreadable=True)
    payload["vendor_name"] = _text_field(None, conf=0.0, status="unreadable", reason="Severe blur")
    payload["invoice_number"] = _text_field(None, conf=0.0, status="unreadable", reason="Severe blur")
    payload["grand_total"] = _num_field(None, conf=0.0, status="unreadable", reason="Severe blur")
    fake = FakeGeminiRunner(json.dumps(payload))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "blurry.pdf", _make_scanned_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["unreadable_document"] is True
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["verification_status"] == "needs_review"
        assert detail["extracted_total"] is None


def test_invalid_gemini_response_preserves_raw_audit(isolated_app):
    app, router, _ = isolated_app
    fake = FakeGeminiRunner("NOT VALID JSON {{{")
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "bad_json.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 502, r.text
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["processing_status"] == "failed"
        assert len(detail["extraction_runs"]) == 1
        assert detail["extraction_runs"][0]["status"] == "parse_failed"


def test_missing_api_key_fails_safely_without_leaking(isolated_app, monkeypatch):
    app, router, _ = isolated_app
    from app import config
    from app.services import invoice_service

    monkeypatch.setattr(config, "settings", config.Settings(
        database_url=config.settings.database_url,
        upload_dir=config.settings.upload_dir,
        rendered_pages_dir=config.settings.rendered_pages_dir,
        gemini_api_key="",
        gemini_model="gemini-2.5-flash",
    ))
    monkeypatch.setattr(invoice_service, "settings", config.settings)
    app.dependency_overrides.pop(router.get_gemini_runner, None)

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "no_key.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 503, r.text
        assert "GEMINI_API_KEY" in r.json()["detail"]
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["processing_status"] == "failed"
        assert detail["extraction_runs"][0]["status"] == "failed"


def test_re_extraction_preserves_human_corrections(isolated_app):
    app, router, SessionLocal = isolated_app
    from app.models import Invoice

    fake = FakeGeminiRunner(json.dumps(_make_clean_payload()))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "preserve.pdf", _make_text_pdf(), "application/pdf")
        assert client.post(f"/api/invoices/{inv_id}/extract").status_code == 200

        # Simulate a human clerk correction stored in corrected_*
        with SessionLocal() as db:
            inv = db.get(Invoice, inv_id)
            inv.corrected_vendor_name = "Acme Supplies (Corrected)"
            inv.was_edited = True
            db.commit()

        # Re-run extraction
        assert client.post(f"/api/invoices/{inv_id}/extract").status_code == 200
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["extracted_vendor_name"] == "Acme Supplies Ltd."
        assert detail["corrected_vendor_name"] == "Acme Supplies (Corrected)"
        assert detail["vendor_name"] == "Acme Supplies (Corrected)"
        assert len(detail["extraction_runs"]) == 2
        assert [r["is_active"] for r in detail["extraction_runs"]] == [False, True]


def test_rate_limit_and_secret_scrubbing(isolated_app):
    app, router, _ = isolated_app

    class RateLimitError(RuntimeError):
        status_code = 429

    fake = FakeGeminiRunner(RateLimitError("429 quota hit with key test-fake-key-do-not-expose"))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "rate_limit.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 429, r.text
        assert "test-fake-key-do-not-expose" not in r.text
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["processing_status"] == "failed"
        assert "test-fake-key-do-not-expose" not in (detail["error_message"] or "")
