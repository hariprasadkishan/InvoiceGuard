"""Automated tests for Milestone 5 deterministic verification & multi-tier duplicate detection."""
from __future__ import annotations

import shutil
import tempfile
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.services.normalization import (
    currency_minor_unit,
    parse_date_interpretations,
    parse_decimal_amount,
    rounding_tolerance,
)


def _ev(page: int = 1, excerpt: str = "$100.00") -> dict:
    return {"page": page, "excerpt": excerpt}


def _meta(status="extracted", conf=0.96, excerpt="$100.00", reason=None) -> dict:
    return {
        "status": status,
        "confidence": conf,
        "uncertainty_reason": reason,
        "evidence": _ev(1, excerpt) if excerpt else None,
    }


def _clean_field_statuses(currency_symbol: str = "$") -> dict:
    return {
        "vendor_name": _meta(excerpt="Acme Supplies Ltd."),
        "vendor_address": _meta(excerpt="480 Civic Way"),
        "vendor_tax_id": _meta(excerpt="93-4829104"),
        "invoice_number": _meta(excerpt="INV-2026-1001"),
        "invoice_date": _meta(excerpt="24 Dec 2026"),
        "due_date": _meta(excerpt="24 Jan 2027"),
        "po_number": _meta(excerpt="PO-8841"),
        "currency": _meta(excerpt=currency_symbol),
        "subtotal": _meta(excerpt=f"{currency_symbol}1,580.00"),
        "tax_total": _meta(excerpt=f"{currency_symbol}142.20"),
        "grand_total": _meta(excerpt=f"{currency_symbol}1,722.20"),
        "_document": {"document_type": "invoice", "unreadable_document": False, "notes": []},
    }


@pytest.fixture()
def isolated_verify_app():
    tmp_dir = Path(tempfile.mkdtemp(prefix="ig_m5_test_"))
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


def _insert_invoice(SessionLocal, **overrides) -> int:
    from app.models import Invoice, InvoiceLineItem

    lines = overrides.pop("lines", [
        ("Thermal Receipt Rolls", 12, 48.50, 582.00),
        ("Archival Ledger Paper", 8, 64.00, 512.00),
        ("Tamper-Evident Envelopes", 15, 32.40, 486.00),
    ])
    defaults = dict(
        file_hash=f"hash_{id(overrides)}_{overrides.get('extracted_invoice_number', 'x')}",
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
        extracted_invoice_number="INV-2026-1001",
        extracted_invoice_date="24 Dec 2026",
        extracted_due_date="24 Jan 2027",
        extracted_po_number="PO-8841",
        extracted_currency="USD",
        extracted_subtotal=1580.00,
        extracted_tax=142.20,
        extracted_tax_breakdown=[{"label": "Municipal Tax", "rate_percent": 9.0, "amount": 142.20}],
        extracted_total=1722.20,
        field_statuses=_clean_field_statuses("$"),
    )
    defaults.update(overrides)

    with SessionLocal() as db:
        inv = Invoice(**defaults)
        db.add(inv)
        db.flush()
        for idx, (desc, qty, unit, amt) in enumerate(lines):
            db.add(
                InvoiceLineItem(
                    invoice_id=inv.id,
                    line_order=idx,
                    extracted_description=desc,
                    extracted_quantity=qty,
                    extracted_unit_price=unit,
                    extracted_amount=amt,
                    field_status="extracted",
                    confidence=0.96,
                )
            )
        db.commit()
        return inv.id


def _check_by_name(report: dict, name: str) -> dict:
    all_checks = (
        report["arithmetic_checks"]
        + report["required_field_checks"]
        + report["date_currency_checks"]
        + report["extraction_quality_checks"]
    )
    for chk in all_checks:
        if chk["check_name"] == name:
            return chk
    raise AssertionError(f"Check '{name}' not found in report.")


def test_correct_invoice_arithmetic_verifies(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    inv_id = _insert_invoice(SessionLocal, file_hash="a" * 64)

    with TestClient(app) as client:
        r = client.post(f"/api/invoices/{inv_id}/verify")
        assert r.status_code == 200, r.text
        report = r.json()
        assert report["overall_status"] == "verified"
        assert report["checks_failed"] == 0
        assert report["duplicate_findings"] == []
        assert _check_by_name(report, "line_items_math")["status"] == "PASS"
        assert _check_by_name(report, "line_items_sum_eq_subtotal")["status"] == "PASS"
        assert _check_by_name(report, "tax_breakdown_sum_eq_tax_total")["status"] == "PASS"
        assert _check_by_name(report, "subtotal_plus_tax_eq_grand_total")["status"] == "PASS"

        # Persisted in verification_checks
        detail = client.get(f"/api/invoices/{inv_id}").json()
        assert detail["verification_status"] == "verified"
        assert len(detail["verification_checks"]) == report["checks_total"]


def test_incorrect_line_item_calculation_fails(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    inv_id = _insert_invoice(
        SessionLocal,
        file_hash="b" * 64,
        lines=[("Widget", 10, 50.00, 600.00)],  # should be 500.00
        extracted_subtotal=600.00,
        extracted_tax=0.0,
        extracted_tax_breakdown=[],
        extracted_total=600.00,
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        assert _check_by_name(report, "line_items_math")["status"] == "FAIL"


def test_subtotal_mismatch_fails(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    inv_id = _insert_invoice(
        SessionLocal,
        file_hash="c" * 64,
        extracted_subtotal=1400.00,  # lines sum to 1580.00
        extracted_total=1542.20,
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        assert _check_by_name(report, "line_items_sum_eq_subtotal")["status"] == "FAIL"


def test_tax_mismatch_fails(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    inv_id = _insert_invoice(
        SessionLocal,
        file_hash="d" * 64,
        extracted_tax=200.00,  # breakdown sums to 142.20
        extracted_tax_breakdown=[{"label": "State Tax", "rate_percent": 9.0, "amount": 142.20}],
        extracted_total=1780.00,
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        assert _check_by_name(report, "tax_breakdown_sum_eq_tax_total")["status"] == "FAIL"


def test_grand_total_mismatch_fails(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    inv_id = _insert_invoice(
        SessionLocal,
        file_hash="e" * 64,
        extracted_total=1999.00,  # 1580 + 142.20 = 1722.20
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        assert _check_by_name(report, "subtotal_plus_tax_eq_grand_total")["status"] == "FAIL"


def test_missing_invoice_number_flagged_needs_review(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    statuses = _clean_field_statuses()
    statuses["invoice_number"] = _meta(status="missing", conf=0.0, excerpt=None, reason="Not printed")
    inv_id = _insert_invoice(
        SessionLocal,
        file_hash="f" * 64,
        extracted_invoice_number=None,
        field_statuses=statuses,
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        assert _check_by_name(report, "required_invoice_number")["status"] == "FAIL"


def test_ambiguous_dates_not_rejected_but_flagged_for_review(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    statuses = _clean_field_statuses()
    statuses["invoice_date"] = _meta(excerpt="03/04/2026")
    inv_id = _insert_invoice(
        SessionLocal,
        file_hash="1" * 64,
        extracted_invoice_date="03/04/2026",
        extracted_due_date="30/05/2026",
        field_statuses=statuses,
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        chk = _check_by_name(report, "invoice_date_valid")
        assert chk["status"] == "PASS"
        assert chk["details"]["ambiguous"] is True
        assert report["overall_status"] == "needs_review"
        assert any("ambiguous" in msg.lower() for msg in report["explanations"])


def test_number_and_currency_formats_including_jpy():
    assert parse_decimal_amount("$1,234.56") == Decimal("1234.56")
    assert parse_decimal_amount("₹1,23,456.78") == Decimal("123456.78")
    assert parse_decimal_amount("1.234,56") == Decimal("1234.56")
    assert parse_decimal_amount("1,50") == Decimal("1.50")
    assert parse_decimal_amount("(42.00)") == Decimal("-42.00")
    assert currency_minor_unit("JPY") == Decimal("1")
    assert rounding_tolerance("JPY") == Decimal("2")
    assert rounding_tolerance("USD") == Decimal("0.02")
    assert len(parse_date_interpretations("03/04/2026")) == 2
    assert parse_date_interpretations("99/99/2026") == set()


def test_currency_mismatch_fails(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    inv_id = _insert_invoice(
        SessionLocal,
        file_hash="2" * 64,
        extracted_currency="USD",
        field_statuses=_clean_field_statuses("€"),
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        assert _check_by_name(report, "currency_consistency")["status"] == "FAIL"


def test_exact_file_hash_duplicate_confirmed(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    from app.services.verification_engine import run_deterministic_verification
    from app.models import Invoice

    _insert_invoice(SessionLocal, file_hash="9" * 64, extracted_invoice_number="INV-2026-0001")
    with SessionLocal() as db:
        other = db.query(Invoice).all()
        candidate = Invoice(
            id=999,
            file_hash="9" * 64,
            original_filename="copy.pdf",
            processing_status="completed",
            extracted_vendor_name="Acme Supplies Ltd.",
            extracted_invoice_number="INV-2026-9999",
            extracted_invoice_date="24 Dec 2026",
            extracted_currency="USD",
            extracted_subtotal=1580.00,
            extracted_tax=142.20,
            extracted_total=1722.20,
            field_statuses=_clean_field_statuses("$"),
        )
        res = run_deterministic_verification(candidate, other)
        assert res.overall_status == "needs_review"
        assert len(res.duplicate_findings) == 1
        assert res.duplicate_findings[0].tier == 1
        assert res.duplicate_findings[0].match_strength == "confirmed"


def test_vendor_and_invoice_number_duplicate_confirmed(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    first_id = _insert_invoice(
        SessionLocal,
        file_hash="3" * 64,
        extracted_vendor_name="Acme Supplies Ltd.",
        extracted_invoice_number="INV-2026-5000",
    )
    second_id = _insert_invoice(
        SessionLocal,
        file_hash="4" * 64,
        extracted_vendor_name="ACME SUPPLIES LIMITED",
        extracted_invoice_number="INV 2026 5000",
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{second_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        assert report["duplicate_of_id"] == first_id
        assert report["duplicate_findings"][0]["tier"] == 2
        assert report["duplicate_findings"][0]["match_strength"] == "confirmed"


def test_possible_duplicate_amount_and_close_date(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    first_id = _insert_invoice(
        SessionLocal,
        file_hash="5" * 64,
        extracted_invoice_number="INV-2026-0984",
        extracted_invoice_date="20 Dec 2026",
        extracted_total=1722.20,
    )
    second_id = _insert_invoice(
        SessionLocal,
        file_hash="6" * 64,
        extracted_invoice_number="INV-2026-1048",
        extracted_invoice_date="24 Dec 2026",
        extracted_total=1722.20,
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{second_id}/verify").json()
        # Possible match flags needs_review (never auto-reject / failed)
        assert report["overall_status"] == "needs_review"
        assert report["duplicate_of_id"] == first_id
        assert report["duplicate_findings"][0]["tier"] == 3
        assert report["duplicate_findings"][0]["match_strength"] == "possible"


def test_no_duplicate_when_distinct(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    _insert_invoice(
        SessionLocal,
        file_hash="7" * 64,
        extracted_vendor_name="Vendor Alpha",
        extracted_invoice_number="INV-ALPHA-1",
        extracted_total=1722.20,
    )
    second_id = _insert_invoice(
        SessionLocal,
        file_hash="8" * 64,
        extracted_vendor_name="Vendor Beta",
        extracted_invoice_number="INV-BETA-1",
        extracted_total=1722.20,
    )
    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{second_id}/verify").json()
        assert report["overall_status"] == "verified"
        assert report["duplicate_findings"] == []


def test_low_confidence_extraction_flags_review(isolated_verify_app):
    app, SessionLocal = isolated_verify_app
    statuses = _clean_field_statuses()
    statuses["po_number"] = _meta(status="uncertain", conf=0.62, excerpt="PO-8841", reason="Faint stamp")
    inv_id = _insert_invoice(SessionLocal, file_hash="0" * 64, field_statuses=statuses)

    with TestClient(app) as client:
        report = client.post(f"/api/invoices/{inv_id}/verify").json()
        assert report["overall_status"] == "needs_review"
        assert _check_by_name(report, "low_confidence_fields")["status"] == "FAIL"
        assert _check_by_name(report, "uncertain_or_unreadable_fields")["status"] == "FAIL"
