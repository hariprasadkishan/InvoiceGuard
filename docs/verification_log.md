# InvoiceGuard Verification Log

This document tracks **real manual verification test cases** executed against a running InvoiceGuard instance (Frontend + FastAPI + SQLite + live Gemini API) and clearly separates them from **automated pytest results** (which mock Gemini).

> **Honesty notice:** No live Gemini API extraction test cases have been recorded as passed in this template yet. Fill in each `[PENDING]` field after running the scenario with your configured `GEMINI_API_KEY` and `GEMINI_MODEL` in `backend/.env`. Do **not** commit real vendor secrets or confidential invoices.

---

## Deployment Verification (Live Demo Environment)

| Check | Target | Verified Result |
| --- | --- | --- |
| **Backend API** | `https://invoiceguard-ubw1.onrender.com` | Deployed on Render |
| **Health endpoint** | `https://invoiceguard-ubw1.onrender.com/api/health` | Returned status `ok` |
| **Database connection** | SQLite (via `/api/health`) | Reported `connected` |
| **Database tables** | SQLite schema init | `5` tables reported |
| **API documentation** | `https://invoiceguard-ubw1.onrender.com/docs` | Available |
| **Frontend deployment** | `https://invoice-guard-lime.vercel.app` | Deployed successfully on Vercel |
| **Frontend → Backend link** | Vercel → Render API (`VITE_API_BASE_URL` / `CORS_ORIGINS`) | Restored and confirmed working by the user |

> **Note:** This section records deployment connectivity checks only. It does **not** claim live Gemini invoice extraction test cases (`TC-01`–`TC-05`) have passed; those remain `PENDING` below until executed and logged. Render Free instances spin down when idle and use ephemeral storage.

---

## Run Environment (Fill In Before Testing)

| Field | Value |
| --- | --- |
| Date / Time | `[PENDING]` |
| Tester / Reviewer | `[PENDING]` |
| Backend URL | `http://127.0.0.1:8000` |
| Frontend URL | `http://localhost:5173` |
| `GEMINI_MODEL` (from `backend/.env`) | `[PENDING — e.g., gemini-3.5-flash-lite]` |
| Automated `pytest -v` baseline | `49 passed in 14.03s` *(mocked Gemini, isolated SQLite)* |
| Frontend `npm run lint` baseline | `Passed (exit code 0)` |
| Frontend `npm run build` baseline | `Passed (vite build, 1.25s)` |

---

## Summary Matrix

| Case ID | Scenario | Input File | Upload | Gemini Extraction | Deterministic Verification | Human Decision | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `TC-01` | Normal digital PDF invoice | `[sample_invoices/...]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `PENDING` |
| `TC-02` | Scanned / image-only PDF invoice | `[sample_invoices/...]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `PENDING` |
| `TC-03` | Image invoice (PNG / JPG, incl. phone photo) | `[sample_invoices/...]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `PENDING` |
| `TC-04` | Arithmetic mismatch (line item / tax / total) | `[sample_invoices/...]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `PENDING` |
| `TC-05` | Duplicate invoice (exact hash / vendor+inv# / amount+date) | `[sample_invoices/...]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `[PENDING]` | `PENDING` |

*(Optional additional cases recommended: `TC-06` missing invoice number/vendor, `TC-07` corrupt/oversized/unsupported file, `TC-08` multi-page PDF, `TC-09` non-USD / JPY or INR formatting, `TC-10` invalid Gemini key/quota failure handling.)*

---

## Detailed Test Case Records

### `TC-01` — Normal Digital PDF Invoice

- **Objective:** Verify end-to-end happy path for a clean text-embedded PDF invoice.
- **Test File:** `[filename, size, page count]`
- **Invoice DB ID:** `[ID]`
- **Steps Executed:**
  1. Upload PDF on `/upload`; confirm HTTP `201`, real file size (KB/MB), `page_count`, `has_embedded_text = true`.
  2. Click **Extract**; confirm extraction completes cleanly without staying stuck on `"Extracting…"`.
  3. Open `/invoices/:id/review`; verify rendered page preview, extracted vendor/invoice#/dates/PO/currency/line items/subtotal/tax/total, and source evidence tooltips.
  4. Click **Run verification**; inspect `/invoices/:id/report`.
  5. Submit **Approve & verify** decision with reviewer note; verify audit event on `/activity`.
- **Expected Result:** All arithmetic/required-field/date/currency checks return `PASS`; overall status is `verified`; manual approval changes `review_status` to `approved`; `"payment_initiated": false` in audit metadata.
- **Observed Result:** `[PENDING]`
- **Automated Coverage Note:** Covered with mocked Gemini in `backend/tests/test_extraction.py::test_clean_digital_invoice_extraction` and `backend/tests/test_e2e_flow.py`.
- **Status:** `PENDING`

---

### `TC-02` — Scanned PDF Invoice

- **Objective:** Verify image-only PDFs with no embedded text layer render cleanly to PNG and extract via Gemini vision.
- **Test File:** `[filename, size, page count]`
- **Invoice DB ID:** `[ID]`
- **Steps Executed:**
  1. Upload scanned PDF on `/upload`; confirm `has_embedded_text = false` and `"Scanned PDF rendered to PNG"` message.
  2. Trigger Gemini extraction; confirm it processes rendered page PNG(s) and finishes without timeout.
  3. Inspect `/invoices/:id/review` for readable preview and flagged uncertain/missing fields (if any).
  4. Run verification and review report.
- **Expected Result:** Page renders crisply; Gemini populates readable fields and leaves unreadable/absent fields `null` with uncertainty reasons; deterministic verification flags any low-confidence/missing values as `needs_review`.
- **Observed Result:** `[PENDING]`
- **Automated Coverage Note:** Covered with mocked Gemini in `backend/tests/test_extraction.py::test_scanned_invoice_uses_rendered_pages`.
- **Status:** `PENDING`

---

### `TC-03` — Image Invoice (PNG / JPG / EXIF-Rotated Photo)

- **Objective:** Verify standalone PNG/JPEG uploads (including phone photos with EXIF rotation) validate, preview upright, and extract cleanly.
- **Test File:** `[filename, MIME type, size, EXIF rotated?]`
- **Invoice DB ID:** `[ID]`
- **Steps Executed:**
  1. Upload PNG or JPG on `/upload`; confirm magic-byte validation passes, file size is accurate (not `0 B`), and `page_count = 1`.
  2. Trigger extraction; inspect `/invoices/:id/review` preview orientation and zoom/rotate controls.
  3. Run verification and confirm check statuses and audit history.
- **Expected Result:** EXIF-rotated JPEGs preview upright via rendered PNG while preserving original file SHA-256 hash; Gemini reads the upright image; fields and confidence markers match source image.
- **Observed Result:** `[PENDING]`
- **Automated Coverage Note:** Covered with mocked Gemini in `backend/tests/test_bugfixes.py::test_list_invoices_serializes_real_file_metadata_for_pdf_png_jpg` and `backend/tests/test_audit_repairs.py::test_multipage_pdf_and_exif_rotated_jpeg_processing`.
- **Status:** `PENDING`

---

### `TC-04` — Arithmetic Mismatch (Line Item / Tax / Grand Total)

- **Objective:** Confirm InvoiceGuard catches math errors deterministically, blocks approval, and re-verifies cleanly after human correction.
- **Test File:** `[filename, deliberate error description]`
- **Invoice DB ID:** `[ID]`
- **Steps Executed:**
  1. Upload and extract invoice containing an intentional calculation error (e.g., `qty * unit_price != line_total`, `subtotal + tax != grand_total`, or tax breakdown mismatch).
  2. Run verification on `/invoices/:id/report`; record exact `FAIL` check name(s), expected value, and actual value.
  3. Attempt **Approve & verify** before fixing; confirm approval is blocked with HTTP `409` error banner.
  4. Open `/invoices/:id/review`, correct the value(s), click **Save changes** (auto re-verify).
  5. Confirm original `extracted_*` value remains preserved while `corrected_*` drives verification to `verified`, then submit approval if appropriate.
- **Expected Result:** Verification catches exact mismatch independent of Gemini; approval is blocked while any critical check fails; correction preserves original extracted value and writes `edited` + new `arithmetic` audit events.
- **Observed Result:** `[PENDING]`
- **Automated Coverage Note:** Covered in `backend/tests/test_verification.py`, `backend/tests/test_review.py`, and `backend/tests/test_e2e_flow.py`.
- **Status:** `PENDING`

---

### `TC-05` — Duplicate Invoice Detection

- **Objective:** Verify multi-tier duplicate detection across exact binary hash (Tier 1), vendor + invoice number (Tier 2), and vendor + amount + close date (Tier 3).
- **Test Files:** `[original file & duplicate file(s)]`
- **Invoice DB IDs:** `[original ID, duplicate ID]`
- **Steps Executed:**
  1. Upload the exact same file twice; confirm Tier 1 returns HTTP `200`, `duplicate: true`, and links to the original invoice ID without creating a second row.
  2. Upload a modified/re-saved copy with the same vendor + invoice number; extract and verify; confirm Tier 2 `confirmed` match blocks approval (`409`) and allows **Flag duplicate**.
  3. Upload a distinct invoice from the same vendor with the same grand total within 7 days (same currency); extract and verify; confirm Tier 3 `possible` match flags `needs_review` and requires a reviewer reason before approval.
- **Expected Result:** Exact duplicates rejected/linked at upload; confirmed duplicates block approval and can be held via **Flag duplicate**; possible duplicates warn without auto-rejecting.
- **Observed Result:** `[PENDING]`
- **Automated Coverage Note:** Covered in `backend/tests/test_verification.py` and `backend/tests/test_review.py`.
- **Status:** `PENDING`

---

## Automated Regression Baseline (Reference Only)

All automated backend tests use isolated temporary SQLite databases and mocked Gemini runners (no live network calls, no mutations to `backend/data/invoiceguard.db`):

| Command | Result | Scope |
| --- | --- | --- |
| `backend\.venv\Scripts\python.exe -m pytest -v` | `49 passed in 14.03s` | Upload validation, PDF/image/EXIF processing, mocked Gemini extraction, timeouts & `409` concurrency lock, deterministic math/date/currency/duplicate checks, human corrections, approval guardrails, global audit events |
| `npm --prefix frontend run lint` | `Exit code 0` | ESLint across all frontend source files |
| `npm --prefix frontend run build` | `Built in 1.25s` | Vite production bundle (`2264` modules) |
| Node ESM utility assertions (`invoiceDisplay.js`) | `ALL_JS_HELPER_CHECKS_PASSED` | UTC naive date parsing, localized numeric parsing, RFC 4180 CSV + formula-injection neutralization, file sizes, zero-decimal currencies, staleness checks |

---

## Sign-Off Checklist

- [ ] `GEMINI_MODEL` confirmed working in `backend/.env` for live extraction
- [ ] All five manual test cases (`TC-01`–`TC-05`) executed and observed results filled in
- [ ] Screenshots or notes captured for at least one correction + re-verification flow
- [ ] Confirmed no secrets, `.env` files, or `.db` files included in submission
- [ ] Confirmed `docs/stitch_invoiceguard_verification_dashboard/` and `reference/` are excluded
