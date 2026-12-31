"""Regression tests for file metadata, extraction reliability, concurrency, and statuses."""
from __future__ import annotations

import io
import json
import shutil
import tempfile
from pathlib import Path

import pymupdf
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from tests.test_extraction import FakeGeminiRunner, _make_clean_payload


def _make_pdf_bytes(text: str = "Acme Supplies Ltd.\nINV-BUGFIX-001\nTotal: $100.00") -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    data = doc.tobytes()
    doc.close()
    return data


def _make_image_bytes(fmt: str = "PNG", size: tuple[int, int] = (240, 120), color=(220, 225, 230)) -> bytes:
    img = Image.new("RGB", size, color=color)
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


class _CodedApiError(RuntimeError):
    def __init__(self, message: str, *, status_code: int) -> None:
        super().__init__(message)
        self.status_code = status_code


@pytest.fixture()
def isolated_app(monkeypatch):
    tmp_dir = Path(tempfile.mkdtemp(prefix="ig_bugfix_test_"))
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
            gemini_api_key="super-secret-regression-key",
            gemini_model="gemini-2.5-flash",
            gemini_max_retries=3,
            gemini_timeout_s=15,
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
        yield main.app, invoices_router, test_session, invoice_service
    finally:
        main.app.dependency_overrides.clear()
        test_engine.dispose()
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _upload(client: TestClient, filename: str, data: bytes, mime_type: str) -> dict:
    r = client.post("/api/invoices/upload", files={"file": (filename, data, mime_type)})
    assert r.status_code == 201, r.text
    return r.json()


def test_list_invoices_serializes_real_file_metadata_for_pdf_png_jpg(isolated_app):
    app, _, _, _ = isolated_app
    pdf_bytes = _make_pdf_bytes()
    png_bytes = _make_image_bytes("PNG", size=(300, 180))
    jpg_bytes = _make_image_bytes("JPEG", size=(320, 190))

    with TestClient(app) as client:
        up_pdf = _upload(client, "sample.pdf", pdf_bytes, "application/pdf")
        up_png = _upload(client, "scan.png", png_bytes, "image/png")
        up_jpg = _upload(client, "photo.jpg", jpg_bytes, "image/jpeg")

        assert up_pdf["file_size_bytes"] == len(pdf_bytes)
        assert up_png["file_size_bytes"] == len(png_bytes)
        assert up_jpg["file_size_bytes"] == len(jpg_bytes)

        listed = client.get("/api/invoices")
        assert listed.status_code == 200, listed.text
        body = listed.json()
        assert body["total"] == 3

        by_name = {item["original_filename"]: item for item in body["items"]}
        assert by_name["sample.pdf"]["file_size_bytes"] == len(pdf_bytes)
        assert by_name["sample.pdf"]["mime_type"] == "application/pdf"
        assert by_name["sample.pdf"]["page_count"] == 1
        assert by_name["sample.pdf"]["has_embedded_text"] is True
        assert by_name["sample.pdf"]["error_message"] is None

        assert by_name["scan.png"]["file_size_bytes"] == len(png_bytes)
        assert by_name["scan.png"]["mime_type"] == "image/png"
        assert by_name["scan.png"]["page_count"] == 1

        assert by_name["photo.jpg"]["file_size_bytes"] == len(jpg_bytes)
        assert by_name["photo.jpg"]["mime_type"] == "image/jpeg"
        assert by_name["photo.jpg"]["page_count"] == 1


def test_model_not_found_404_fast_fails_without_retrying(isolated_app):
    app, router, _, _ = isolated_app
    fake = FakeGeminiRunner(
        _CodedApiError("404 NOT_FOUND: models/gemini-2.5-flash is no longer available", status_code=404)
    )
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload(client, "inv.pdf", _make_pdf_bytes(), "application/pdf")["invoice_id"]
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 502, r.text
        detail = r.json()["detail"]
        assert "GEMINI_MODEL" in detail
        assert "404" in detail
        assert len(fake.calls) == 1  # Fast-failed on first attempt despite max_retries=3

        listed = client.get("/api/invoices").json()["items"]
        row = next(item for item in listed if item["id"] == inv_id)
        assert row["processing_status"] == "failed"
        assert "GEMINI_MODEL" in (row["error_message"] or "")


def test_bad_request_400_fast_fails_without_retrying(isolated_app):
    app, router, _, _ = isolated_app
    fake = FakeGeminiRunner(_CodedApiError("400 INVALID_ARGUMENT: Unsupported parameter", status_code=400))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload(client, "bad.png", _make_image_bytes("PNG"), "image/png")["invoice_id"]
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 502, r.text
        assert "400" in r.json()["detail"]
        assert len(fake.calls) == 1

        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["processing_status"] == "failed"
        assert "400" in (detail["error_message"] or "")


def test_timeout_returns_504_and_marks_failed(isolated_app):
    app, router, _, _ = isolated_app
    fake = FakeGeminiRunner(TimeoutError("Read timed out"))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload(client, "slow.pdf", _make_pdf_bytes(), "application/pdf")["invoice_id"]
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 504, r.text
        assert "timed out" in r.json()["detail"].lower()
        assert len(fake.calls) == 1

        row = client.get(f"/api/invoices/{inv_id}").json()
        assert row["processing_status"] == "failed"
        assert "timed out" in (row["error_message"] or "").lower()
        assert len(row["extraction_runs"]) == 1
        assert row["extraction_runs"][0]["status"] == "failed"


def test_unexpected_extractor_exception_marks_failed_and_scrubs_secret(isolated_app, monkeypatch):
    app, _, _, invoice_service = isolated_app

    def _boom(**_kwargs):
        raise RuntimeError("socket crashed with super-secret-regression-key")

    monkeypatch.setattr(invoice_service, "extract_invoice_with_gemini", _boom)

    with TestClient(app) as client:
        inv_id = _upload(client, "crash.pdf", _make_pdf_bytes(), "application/pdf")["invoice_id"]
        r = client.post(f"/api/invoices/{inv_id}/extract")
        assert r.status_code == 502, r.text
        assert "super-secret-regression-key" not in r.json()["detail"]
        assert "[REDACTED]" in r.json()["detail"]

        row = client.get(f"/api/invoices/{inv_id}").json()
        assert row["processing_status"] == "failed"
        assert "super-secret-regression-key" not in (row["error_message"] or "")
        assert len(row["extraction_runs"]) == 1


def test_concurrent_extraction_guard_returns_409_conflict(isolated_app):
    app, router, _, invoice_service = isolated_app
    fake = FakeGeminiRunner(json.dumps(_make_clean_payload()))
    app.dependency_overrides[router.get_gemini_runner] = lambda: fake

    with TestClient(app) as client:
        inv_id = _upload(client, "dup_run.pdf", _make_pdf_bytes(), "application/pdf")["invoice_id"]

        with invoice_service._IN_FLIGHT_LOCK:
            invoice_service._IN_FLIGHT_EXTRACTIONS.add(inv_id)
        try:
            r = client.post(f"/api/invoices/{inv_id}/extract")
            assert r.status_code == 409, r.text
            assert "already running" in r.json()["detail"].lower()
            assert len(fake.calls) == 0
        finally:
            with invoice_service._IN_FLIGHT_LOCK:
                invoice_service._IN_FLIGHT_EXTRACTIONS.discard(inv_id)


def test_retry_after_failure_clears_error_and_completes(isolated_app):
    app, router, _, _ = isolated_app

    with TestClient(app) as client:
        inv_id = _upload(client, "retry.pdf", _make_pdf_bytes(), "application/pdf")["invoice_id"]

        app.dependency_overrides[router.get_gemini_runner] = lambda: FakeGeminiRunner(
            TimeoutError("temporary timeout")
        )
        fail_res = client.post(f"/api/invoices/{inv_id}/extract")
        assert fail_res.status_code == 504
        assert client.get(f"/api/invoices/{inv_id}").json()["processing_status"] == "failed"

        app.dependency_overrides[router.get_gemini_runner] = lambda: FakeGeminiRunner(
            json.dumps(_make_clean_payload())
        )
        ok_res = client.post(f"/api/invoices/{inv_id}/extract")
        assert ok_res.status_code == 200, ok_res.text
        assert ok_res.json()["processing_status"] == "completed"

        row = client.get(f"/api/invoices/{inv_id}").json()
        assert row["processing_status"] == "completed"
        assert row["error_message"] is None
        assert len(row["extraction_runs"]) == 2
        assert row["extraction_runs"][-1]["status"] == "succeeded"


def test_mixed_statuses_are_persisted_and_serialized_for_dashboard_counts(isolated_app):
    app, router, session_factory, _ = isolated_app
    from app.models import Invoice

    with TestClient(app) as client:
        uploaded_id = _upload(client, "u1.pdf", _make_pdf_bytes("U1"), "application/pdf")["invoice_id"]
        failed_id = _upload(client, "f1.pdf", _make_pdf_bytes("F1"), "application/pdf")["invoice_id"]
        ok_id = _upload(client, "v1.pdf", _make_pdf_bytes("V1"), "application/pdf")["invoice_id"]

        app.dependency_overrides[router.get_gemini_runner] = lambda: FakeGeminiRunner(
            _CodedApiError("404 NOT_FOUND", status_code=404)
        )
        assert client.post(f"/api/invoices/{failed_id}/extract").status_code == 502

        app.dependency_overrides[router.get_gemini_runner] = lambda: FakeGeminiRunner(
            json.dumps(_make_clean_payload())
        )
        assert client.post(f"/api/invoices/{ok_id}/extract").status_code == 200

        with session_factory() as db:
            inv = db.get(Invoice, ok_id)
            inv.verification_status = "verified"
            db.commit()

        listed = client.get("/api/invoices").json()
        assert listed["total"] == 3
        by_id = {item["id"]: item for item in listed["items"]}
        assert by_id[uploaded_id]["processing_status"] == "uploaded"
        assert by_id[failed_id]["processing_status"] == "failed"
        assert by_id[ok_id]["processing_status"] == "completed"
        assert by_id[ok_id]["verification_status"] == "verified"
