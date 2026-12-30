"""Automated tests for Milestone 6 human review, corrections, decisions, and audit history."""
from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


def _meta(status="extracted", conf=0.96, excerpt="$100.00", reason=None) -> dict:
    return {
        "status": status,
        "confidence": conf,
        "uncertainty_reason": reason,
        "evidence": {"page": 1, "excerpt": excerpt} if excerpt else None,
    }


def _clean_statuses() -> dict:
    return {
        "vendor_name": _meta(excerpt="Acme Supplies Ltd."),
        "vendor_address": _meta(excerpt="480 Civic Way"),
        "vendor_tax_id": _meta(excerpt="93-4829104"),
        "invoice_number": _meta(excerpt="INV-2026-1048"),
        "invoice_date": _meta(excerpt="24 Dec 2026"),
        "due_date": _meta(excerpt="24 Jan 2027"),
        "po_number": _meta(excerpt="PO-2026-8841"),
        "currency": _meta(excerpt="$"),
        "subtotal": _meta(excerpt="$1,580.00"),
        "tax_total": _meta(excerpt="$142.20"),
        "grand_total": _meta(excerpt="$1,722.20"),
        "_document": {"document_type": "invoice", "unreadable_document": False, "notes": []},
    }


@pytest.fixture()
def isolated_review_app():
    tmp_dir = Path(tempfile.mkdtemp(prefix="ig_m6_test_"))
    db_url = f"sqlite:///{(tmp_dir / 'test.db').as_posix()}"

    from app import database, main, models  # noqa: F401

    engine = database._create_engine(db_url)
    SessionLocal = database.sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )
    database.Base.metadata.create_all(bind=engine)

    def _override_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[database.get_db] = _override_db
    try:
        yield main.app, SessionLocal
    finally:
        main.app.dependency_overrides.clear()
        engine.dispose()
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _seed_invoice(SessionLocal, **overrides) -> tuple[int, list[int]]:
    from app.models import Invoice, InvoiceLineItem

    lines = overrides.pop(
        "lines",
        [
            ("Thermal Receipt Rolls", 12, 48.50, 582.00),
            ("Archival Ledger Paper", 8, 64.00, 512.00),
            ("Tamper-Evident Envelopes", 15, 32.40, 486.00),
        ],
    )
    defaults = dict(
        file_hash=f"rev_{id(overrides)}_{overrides.get('extracted_invoice_number', 'a')}",
        original_filename="inv.pdf",
        mime_type="application/pdf",
        file_size_bytes=1234,
        page_count=1,
        processing_status="completed",
        verification_status="pending",
        review_status="pending_review",
        extracted_vendor_name="Acme Supplies Ltd.",
        extracted_vendor_address="480 Civic Way",
        extracted_vendor_tax_id="93-4829104",
        extracted_invoice_number="INV-2026-1048",
        extracted_invoice_date="24 Dec 2026",
        extracted_due_date="24 Jan 2027",
        extracted_po_number="PO-2026-8841",
        extracted_currency="USD",
        extracted_subtotal=1580.00,
        extracted_tax=142.20,
        extracted_tax_breakdown=[{"label": "Municipal Tax", "rate_percent": 9.0, "amount": 142.20}],
        extracted_total=1722.20,
        field_statuses=_clean_statuses(),
    )
    defaults.update(overrides)

    with SessionLocal() as db:
        inv = Invoice(**defaults)
        db.add(inv)
        db.flush()
        line_ids = []
        for idx, (desc, qty, unit, amt) in enumerate(lines):
            li = InvoiceLineItem(
                invoice_id=inv.id,
                line_order=idx,
                extracted_description=desc,
                extracted_quantity=qty,
                extracted_unit_price=unit,
                extracted_amount=amt,
                field_status="extracted",
                confidence=0.96,
            )
            db.add(li)
            db.flush()
            line_ids.append(li.id)
        db.commit()
        return inv.id, line_ids


def test_correct_extracted_fields_preserves_originals_and_reverifies(isolated_review_app):
    app, SessionLocal = isolated_review_app
    # Seed invoice with an arithmetic error on line 2 and wrong total + uncertain PO
    statuses = _clean_statuses()
    statuses["po_number"] = _meta(status="uncertain", conf=0.62, excerpt="PO-8841", reason="Faint stamp")
    inv_id, line_ids = _seed_invoice(
        SessionLocal,
        file_hash="a" * 64,
        lines=[
            ("Thermal Receipt Rolls", 12, 48.50, 582.00),
            ("Archival Ledger Paper", 7, 64.00, 512.00),  # wrong qty (should be 8)
            ("Tamper-Evident Envelopes", 15, 32.40, 486.00),
        ],
        extracted_total=1999.00,  # wrong total (should be 1722.20)
        field_statuses=statuses,
    )

    with TestClient(app) as client:
        # Initial verification fails
        v1 = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert v1["overall_status"] == "needs_review"

        # Clerk corrects PO, total, and line item 2 quantity
        r = client.patch(
            f"/api/invoices/{inv_id}",
            json={
                "po_number": "PO-2026-8841",
                "total": 1722.20,
                "line_items": [{"id": line_ids[1], "quantity": 8}],
                "reviewer": "c.henderson",
                "note": "Verified against stamped paper copy",
                "re_verify": True,
            },
        )
        assert r.status_code == 200, r.text
        detail = r.json()

        # Original extracted_* values remain untouched
        assert detail["extracted_total"] == 1999.00
        assert detail["corrected_total"] == 1722.20
        assert detail["total"] == 1722.20
        assert detail["was_edited"] is True
        assert detail["field_statuses"]["po_number"]["status"] == "corrected"
        assert detail["field_statuses"]["grand_total"]["status"] == "corrected"

        line2 = next(li for li in detail["line_items"] if li["id"] == line_ids[1])
        assert line2["extracted_quantity"] == 7
        assert line2["corrected_quantity"] == 8
        assert line2["quantity"] == 8
        assert line2["field_status"] == "corrected"
        assert line2["was_edited"] is True

        # Re-verification used corrected values and now passes cleanly
        assert detail["verification_status"] == "verified"

        # Audit trail contains edited + verification events
        event_types = [ev["event_type"] for ev in detail["verification_events"]]
        assert "edited" in event_types
        assert event_types.count("arithmetic") == 2


def test_approval_blocked_on_critical_failures(isolated_review_app):
    app, SessionLocal = isolated_review_app
    inv_id, _ = _seed_invoice(
        SessionLocal,
        file_hash="b" * 64,
        extracted_total=2500.00,  # mismatch with 1580 + 142.20 = 1722.20
    )

    with TestClient(app) as client:
        client.post(f"/api/invoices/{inv_id}/verify")
        r = client.post(
            f"/api/invoices/{inv_id}/decision",
            json={"decision": "approve", "reviewer": "c.henderson", "reason": "Looks fine"},
        )
        assert r.status_code == 409, r.text
        assert "subtotal_plus_tax_eq_grand_total" in r.json()["detail"]

        # Review status must NOT have changed to approved
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["review_status"] == "pending_review"


def test_possible_duplicate_requires_human_attention(isolated_review_app):
    app, SessionLocal = isolated_review_app
    _seed_invoice(
        SessionLocal,
        file_hash="c" * 64,
        extracted_invoice_number="INV-2026-0984",
        extracted_invoice_date="20 Dec 2026",
    )
    second_id, _ = _seed_invoice(
        SessionLocal,
        file_hash="d" * 64,
        extracted_invoice_number="INV-2026-1048",
        extracted_invoice_date="24 Dec 2026",
    )

    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{second_id}/verify").json()
        assert report["duplicate_findings"][0]["match_strength"] == "possible"

        # Approve without explicit confirmation reason -> blocked (409)
        r_blocked = client.post(
            f"/api/invoices/{second_id}/decision",
            json={"decision": "approve", "reviewer": "c.henderson"},
        )
        assert r_blocked.status_code == 409, r_blocked.text
        assert "Possible duplicate" in r_blocked.json()["detail"]

        # Approve WITH explicit confirmation reason -> allowed & audited
        r_ok = client.post(
            f"/api/invoices/{second_id}/decision",
            json={
                "decision": "approve",
                "reviewer": "c.henderson",
                "reason": "Confirmed separate recurring delivery via PO-2026-8841.",
            },
        )
        assert r_ok.status_code == 200, r_ok.text
        detail = r_ok.json()
        assert detail["review_status"] == "approved"
        assert detail["verification_events"][-1]["event_type"] == "approved"
        assert detail["verification_events"][-1]["event_metadata"]["payment_initiated"] is False


def test_confirmed_duplicate_blocks_approval_and_allows_flagging(isolated_review_app):
    app, SessionLocal = isolated_review_app
    first_id, _ = _seed_invoice(
        SessionLocal,
        file_hash="e" * 64,
        extracted_invoice_number="INV-2026-5000",
    )
    second_id, _ = _seed_invoice(
        SessionLocal,
        file_hash="f" * 64,
        extracted_vendor_name="ACME SUPPLIES LIMITED",
        extracted_invoice_number="INV 2026 5000",
    )

    with TestClient(app) as client:
        client.post(f"/api/invoices/{second_id}/verify")
        r_approve = client.post(
            f"/api/invoices/{second_id}/decision",
            json={"decision": "approve", "reviewer": "clerk", "reason": "Try override"},
        )
        assert r_approve.status_code == 409, r_approve.text

        r_flag = client.post(
            f"/api/invoices/{second_id}/decision",
            json={
                "decision": "flag_duplicate",
                "reviewer": "c.henderson",
                "duplicate_of_id": first_id,
                "reason": "Confirmed duplicate submission.",
            },
        )
        assert r_flag.status_code == 200, r_flag.text
        detail = r_flag.json()
        assert detail["review_status"] == "held"
        assert detail["verification_status"] == "duplicate"
        assert detail["duplicate_of_id"] == first_id
        assert detail["verification_events"][-1]["event_type"] == "flagged_duplicate"


def test_reject_and_needs_review_decisions_audited(isolated_review_app):
    app, SessionLocal = isolated_review_app
    inv_id, _ = _seed_invoice(SessionLocal, file_hash="1" * 64)

    with TestClient(app) as client:
        r1 = client.post(
            f"/api/invoices/{inv_id}/decision",
            json={"decision": "needs_review", "reviewer": "alice", "reason": "Awaiting PO confirmation"},
        )
        assert r1.status_code == 200
        assert r1.json()["review_status"] == "pending_review"
        assert r1.json()["verification_status"] == "needs_review"

        r2 = client.post(
            f"/api/invoices/{inv_id}/decision",
            json={"decision": "reject", "reviewer": "bob", "reason": "Invalid vendor contract"},
        )
        assert r2.status_code == 200
        detail = r2.json()
        assert detail["review_status"] == "rejected"
        assert [e["event_type"] for e in detail["verification_events"]] == [
            "needs_review",
            "rejected",
        ]
        assert detail["verification_events"][1]["actor"] == "bob"
        assert detail["verification_events"][1]["event_metadata"]["previous_review_status"] == "pending_review"
        assert detail["verification_events"][1]["event_metadata"]["new_review_status"] == "rejected"


def test_invalid_line_item_id_rejected(isolated_review_app):
    app, SessionLocal = isolated_review_app
    inv_id, _ = _seed_invoice(SessionLocal, file_hash="2" * 64)

    with TestClient(app) as client:
        r = client.patch(
            f"/api/invoices/{inv_id}",
            json={"line_items": [{"id": 999999, "quantity": 5}]},
        )
        assert r.status_code == 400, r.text
