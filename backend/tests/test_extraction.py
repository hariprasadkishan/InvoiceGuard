"""Automated tests for xAI Grok invoice extraction (all xAI API calls mocked)."""
from __future__ import annotations

import io
import json
import shutil
import tempfile
from pathlib import Path

import httpx
import pymupdf
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.schemas.extraction import GeminiInvoiceExtraction
from app.services.xai_extractor import XAIChatCompletionsRunner


class FakeXAIRunner:
    """Mock XAIRunner returning pre-configured responses or raising errors."""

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
        "po_number": _text_field(
            "PO-2026-8841",
            conf=0.74,
            status="uncertain",
            reason="Faint stamp",
            excerpt="PO-2026-8841",
        ),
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
    tmp_dir = Path(tempfile.mkdtemp(prefix="ig_xai_test_"))
    db_url = f"sqlite:///{(tmp_dir / 'test.db').as_posix()}"

    from app import config, database, main
    from app.routers import invoices as invoices_router
    from app.services import invoice_service

    monkeypatch.setattr(
        config,
        "settings",
        config.Settings(
            database_url=db_url,
            upload_dir=tmp_dir / "uploads",
            rendered_pages_dir=tmp_dir / "rendered_pages",
            xai_api_key="xai-test-fake-key-do-not-expose",
            xai_base_url="https://api.x.ai/v1",
            xai_model="grok-4.7",
            xai_max_retries=1,
        ),
    )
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
    fake = FakeXAIRunner(json.dumps(_make_clean_payload()))
    app.dependency_overrides[router.get_xai_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "clean.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["provider"] == "xai"
        assert body["model_name"] == "grok-4.7"
        assert body["processing_status"] == "completed"
        assert body["unreadable_document"] is False
        assert body["line_items_count"] == 1
        assert len(body["tax_breakdown"]) == 1
        assert body["field_statuses"]["po_number"]["status"] == "uncertain"
        assert body["field_statuses"]["invoice_number"]["evidence"]["page"] == 1

        assert len(fake.calls) == 1
        assert fake.calls[0]["model"] == "grok-4.7"
        assert "UNTRUSTED DATA" in fake.calls[0]["system_prompt"]
        assert fake.calls[0]["media_count"] == 1
        assert fake.calls[0]["media_mimes"] == ["image/png"]

        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["extracted_vendor_name"] == "Acme Supplies Ltd."
        assert detail["extracted_total"] == 634.38
        assert len(detail["line_items"]) == 1
        assert len(detail["extraction_runs"]) == 1
        assert detail["extraction_runs"][0]["provider"] == "xai"
        assert detail["extraction_runs"][0]["model_name"] == "grok-4.7"
        assert detail["extraction_runs"][0]["status"] == "succeeded"
        assert detail["extraction_runs"][0]["is_active"] is True


def test_scanned_invoice_uses_rendered_pages(isolated_app):
    app, router, _ = isolated_app
    fake = FakeXAIRunner(json.dumps(_make_clean_payload()))
    app.dependency_overrides[router.get_xai_runner] = lambda: fake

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
    fake = FakeXAIRunner(json.dumps(payload))
    app.dependency_overrides[router.get_xai_runner] = lambda: fake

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
    fake = FakeXAIRunner(json.dumps(_make_clean_payload(line_items=items)))
    app.dependency_overrides[router.get_xai_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "multi.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 200, r.text
        assert r.json()["line_items_count"] == 3
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert len(detail["line_items"]) == 3


def test_unreadable_invoice_flagged_for_review(isolated_app):
    app, router, _ = isolated_app
    payload = _make_clean_payload(unreadable=True)
    payload["vendor_name"] = _text_field(None, conf=0.0, status="unreadable", reason="Severe blur")
    payload["invoice_number"] = _text_field(None, conf=0.0, status="unreadable", reason="Severe blur")
    payload["grand_total"] = _num_field(None, conf=0.0, status="unreadable", reason="Severe blur")
    fake = FakeXAIRunner(json.dumps(payload))
    app.dependency_overrides[router.get_xai_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "blurry.pdf", _make_scanned_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 200, r.text
        assert r.json()["unreadable_document"] is True
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["verification_status"] == "needs_review"
        assert detail["extracted_total"] is None


def test_invalid_xai_response_preserves_raw_audit(isolated_app):
    app, router, _ = isolated_app
    fake = FakeXAIRunner("NOT VALID JSON {{{")
    app.dependency_overrides[router.get_xai_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "bad_json.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 502, r.text
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["processing_status"] == "failed"
        assert len(detail["extraction_runs"]) == 1
        assert detail["extraction_runs"][0]["status"] == "parse_failed"


def test_missing_xai_api_key_fails_safely(isolated_app, monkeypatch):
    app, router, _ = isolated_app
    from app import config
    from app.services import invoice_service

    monkeypatch.setattr(
        config,
        "settings",
        config.Settings(
            database_url=config.settings.database_url,
            upload_dir=config.settings.upload_dir,
            rendered_pages_dir=config.settings.rendered_pages_dir,
            xai_api_key="",
            xai_base_url="https://api.x.ai/v1",
            xai_model="grok-4.7",
        ),
    )
    monkeypatch.setattr(invoice_service, "settings", config.settings)
    app.dependency_overrides.pop(router.get_xai_runner, None)

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "no_key.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 503, r.text
        assert "XAI_API_KEY" in r.json()["detail"]
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["processing_status"] == "failed"
        assert detail["extraction_runs"][0]["provider"] == "xai"
        assert detail["extraction_runs"][0]["status"] == "failed"


def test_re_extraction_preserves_human_corrections(isolated_app):
    app, router, SessionLocal = isolated_app
    from app.models import Invoice

    fake = FakeXAIRunner(json.dumps(_make_clean_payload()))
    app.dependency_overrides[router.get_xai_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "preserve.pdf", _make_text_pdf(), "application/pdf")
        assert client.post(f"/api/invoices/{inv_id}/extract").status_code == 200

        with SessionLocal() as db:
            inv = db.get(Invoice, inv_id)
            inv.corrected_vendor_name = "Acme Supplies (Corrected)"
            inv.was_edited = True
            db.commit()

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

    fake = FakeXAIRunner(RateLimitError("429 quota hit with key xai-test-fake-key-do-not-expose"))
    app.dependency_overrides[router.get_xai_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload_sample(client, "rate_limit.pdf", _make_text_pdf(), "application/pdf")
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 429, r.text
        assert "xai-test-fake-key-do-not-expose" not in r.text
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["processing_status"] == "failed"
        assert "xai-test-fake-key-do-not-expose" not in (detail["error_message"] or "")


def test_xai_http_request_shape_and_json_fallback(monkeypatch):
    """Verify XAIChatCompletionsRunner sends OpenAI-compatible multimodal requests to api.x.ai."""
    captured: list[httpx.Request] = []
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        captured.append(request)
        if call_count == 1:
            return httpx.Response(
                400,
                text='{"error":"response_format json_schema unsupported for model"}',
            )
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": json.dumps(_make_clean_payload())}}],
                "usage": {"prompt_tokens": 111, "completion_tokens": 77, "total_tokens": 188},
            },
        )

    real_client = httpx.Client

    def mock_client(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", mock_client)

    runner = XAIChatCompletionsRunner(api_key="xai-secret-123", base_url="https://api.x.ai/v1")
    raw, usage = runner.generate(
        model="grok-4.7",
        system_prompt="Extract strictly as JSON.",
        user_text="Extract invoice.",
        media_parts=[(b"\x89PNG\r\n\x1a\nfake", "image/png")],
        response_schema=GeminiInvoiceExtraction.model_json_schema(),
        timeout_s=30,
    )

    assert len(captured) == 2
    assert str(captured[0].url) == "https://api.x.ai/v1/chat/completions"
    assert captured[0].headers["authorization"] == "Bearer xai-secret-123"

    first_body = json.loads(captured[0].content)
    assert first_body["model"] == "grok-4.7"
    assert first_body["response_format"]["type"] == "json_schema"
    assert first_body["response_format"]["json_schema"]["strict"] is True
    assert "$defs" not in first_body["response_format"]["json_schema"]["schema"]
    assert first_body["messages"][1]["content"][1]["type"] == "image_url"
    assert first_body["messages"][1]["content"][1]["image_url"]["url"].startswith("data:image/png;base64,")

    second_body = json.loads(captured[1].content)
    assert second_body["response_format"]["type"] == "json_object"
    assert json.loads(raw)["vendor_name"]["value"] == "Acme Supplies Ltd."
    assert usage == {"prompt_tokens": 111, "completion_tokens": 77, "total_tokens": 188}
