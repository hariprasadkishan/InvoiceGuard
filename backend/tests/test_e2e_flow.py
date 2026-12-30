"""End-to-end lifecycle test: upload -> serve file/pages -> extract -> verify -> correct -> approve."""
from __future__ import annotations

import json
import shutil
import tempfile
from pathlib import Path

import pymupdf
from fastapi.testclient import TestClient


class _MockXAI:
    def __init__(self, payload: dict) -> None:
        self._payload = payload

    def generate(self, **kwargs):
        return json.dumps(self._payload), {"prompt_tokens": 50, "completion_tokens": 40, "total_tokens": 90}


def _tf(val, conf=0.98, status="extracted", reason=None, excerpt=None):
    return {
        "value": val,
        "confidence": conf,
        "status": status,
        "uncertainty_reason": reason,
        "evidence": {"page": 1, "excerpt": excerpt} if excerpt else None,
    }


def _nf(val, conf=0.98, status="extracted", reason=None, excerpt=None):
    return {
        "value": val,
        "confidence": conf,
        "status": status,
        "uncertainty_reason": reason,
        "evidence": {"page": 1, "excerpt": excerpt} if excerpt else None,
    }


def _pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Acme Supplies Ltd.\nINV-2026-7777\nSubtotal $1000.00\nTax $90.00\nTotal $1090.00")
    raw = doc.tobytes()
    doc.close()
    return raw


def test_full_lifecycle_upload_extract_verify_correct_approve(monkeypatch):
    tmp_dir = Path(tempfile.mkdtemp(prefix="ig_e2e_"))
    db_url = f"sqlite:///{(tmp_dir / 'e2e.db').as_posix()}"

    from app import config, database, main, models  # noqa: F401
    from app.routers import invoices as router
    from app.services import invoice_service

    new_settings = config.Settings(
        database_url=db_url,
        upload_dir=tmp_dir / "uploads",
        rendered_pages_dir=tmp_dir / "rendered_pages",
        xai_api_key="fake-key",
        xai_base_url="https://api.x.ai/v1",
        xai_model="grok-4.7",
        xai_max_retries=1,
    )
    monkeypatch.setattr(config, "settings", new_settings)
    monkeypatch.setattr(invoice_service, "settings", new_settings)
    monkeypatch.setattr(router, "settings", new_settings)

    engine = database._create_engine(db_url)
    SessionLocal = database.sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    database.Base.metadata.create_all(bind=engine)

    def _override_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    # Deliberately extract wrong total (1190 instead of 1090) so verification catches it
    payload = {
        "vendor_name": _tf("Acme Supplies Ltd.", excerpt="Acme Supplies Ltd."),
        "vendor_address": _tf("480 Civic Way", excerpt="480 Civic Way"),
        "vendor_tax_id": _tf("93-4829104", excerpt="93-4829104"),
        "invoice_number": _tf("INV-2026-7777", excerpt="INV-2026-7777"),
        "invoice_date": _tf("24 Dec 2026", excerpt="24 Dec 2026"),
        "due_date": _tf("24 Jan 2027", excerpt="24 Jan 2027"),
        "po_number": _tf("PO-7777", conf=0.70, status="uncertain", reason="Faint print", excerpt="PO-7777"),
        "currency": _tf("USD", excerpt="$"),
        "line_items": [
            {
                "description": _tf("Consulting Services", excerpt="Consulting Services"),
                "quantity": _nf(10, excerpt="10"),
                "unit_price": _nf(100.0, excerpt="$100.00"),
                "line_total": _nf(1000.0, excerpt="$1000.00"),
            }
        ],
        "subtotal": _nf(1000.0, excerpt="$1000.00"),
        "tax_breakdown": [
            {
                "label": "Tax",
                "rate_percent": 9.0,
                "amount": 90.0,
                "confidence": 0.98,
                "status": "extracted",
                "uncertainty_reason": None,
                "evidence": {"page": 1, "excerpt": "$90.00"},
            }
        ],
        "tax_total": _nf(90.0, excerpt="$90.00"),
        "grand_total": _nf(1190.0, excerpt="$1090.00"),  # Wrong extracted total
        "document_type": "invoice",
        "unreadable_document": False,
        "notes": [],
    }

    main.app.dependency_overrides[database.get_db] = _override_db
    main.app.dependency_overrides[router.get_xai_runner] = lambda: _MockXAI(payload)

    try:
        with TestClient(main.app) as client:
            # 1. Upload PDF
            up = client.post(
                "/api/invoices/upload",
                files={"file": ("e2e_invoice.pdf", _pdf_bytes(), "application/pdf")},
            )
            assert up.status_code == 201, up.text
            inv_id = up.json()["invoice_id"]

            # 2. Fetch served original file & rendered page PNG
            f_res = client.get(f"/api/invoices/{inv_id}/file")
            assert f_res.status_code == 200 and f_res.headers["content-type"].startswith("application/pdf")
            p_res = client.get(f"/api/invoices/{inv_id}/pages/1")
            assert p_res.status_code == 200 and p_res.headers["content-type"].startswith("image/png")
            assert client.get(f"/api/invoices/{inv_id}/pages/9").status_code == 404

            # 3. Extract (mocked xAI Grok)
            ex = client.post(f"/api/invoices/{inv_id}/extract")
            assert ex.status_code == 200, ex.text
            assert ex.json()["provider"] == "xai"
            assert ex.json()["model_name"] == "grok-4.7"

            # 4. Verify -> catches grand total mismatch & uncertain PO
            v1 = client.post(f"/api/invoices/{inv_id}/verify")
            assert v1.status_code == 200, v1.text
            assert v1.json()["overall_status"] == "needs_review"

            # 5. Approval blocked while arithmetic fails
            blocked = client.post(
                f"/api/invoices/{inv_id}/decision",
                json={"decision": "approve", "reviewer": "clerk"},
            )
            assert blocked.status_code == 409

            # 6. Human correction fixes total & confirms PO -> auto re-verifies -> verified!
            corr = client.patch(
                f"/api/invoices/{inv_id}",
                json={
                    "total": 1090.0,
                    "po_number": "PO-7777",
                    "reviewer": "c.henderson",
                    "note": "Corrected misread total against source scan.",
                    "re_verify": True,
                },
            )
            assert corr.status_code == 200, corr.text
            detail = corr.json()
            assert detail["extracted_total"] == 1190.0
            assert detail["corrected_total"] == 1090.0
            assert detail["verification_status"] == "verified"

            # 7. Approve now succeeds
            ok = client.post(
                f"/api/invoices/{inv_id}/decision",
                json={"decision": "approve", "reviewer": "c.henderson", "reason": "Verified all lines."},
            )
            assert ok.status_code == 200, ok.text
            final_detail = ok.json()
            assert final_detail["review_status"] == "approved"
            types = [e["event_type"] for e in final_detail["verification_events"]]
            assert types == ["received", "extracted", "arithmetic", "edited", "arithmetic", "approved"]
    finally:
        main.app.dependency_overrides.clear()
        engine.dispose()
        shutil.rmtree(tmp_dir, ignore_errors=True)
