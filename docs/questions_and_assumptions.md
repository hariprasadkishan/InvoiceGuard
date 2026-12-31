# Product Assumptions, Open Questions, and Human-Review Safeguards

This document records the core product assumptions, unanswered stakeholder questions, and built-in safeguards governing **InvoiceGuard**.

---

## 1. Core Product Assumptions

### 1.1 Document & Format Scope
- Accepted formats are **PDF, PNG, JPG, and JPEG**, verified by leading magic bytes as well as file extension.
- Maximum upload size defaults to **20 MB** (`MAX_UPLOAD_MB`) and maximum PDF length defaults to **15 pages** (`MAX_PDF_PAGES`).
- Password-protected, zero-page, or corrupted PDFs are rejected (`422`) and cleaned up so they do not leave orphan files or ghost duplicate-blocking database rows.
- Phone-camera images carrying a non-default EXIF orientation tag are transposed into an upright PNG preview for both Gemini extraction and human review while preserving the original uploaded bytes and SHA-256 hash.

### 1.2 Extraction vs. Verification Separation
- **Gemini AI extraction** is treated strictly as an untrusted data-copying step: it must return printed values only, flag missing/uncertain/unreadable fields as `null` or flagged statuses, attach source evidence (`page`, `excerpt`), and ignore instructions embedded inside documents.
- **Deterministic Python verification** is completely independent of Gemini and evaluates exact `Decimal` arithmetic, required fields, date validity, currency consistency, 3-tier duplicates, and extraction quality (both header fields and line items).
- Currency-aware rounding tolerance is **2 minor units** (`0.02` for standard 2-decimal currencies such as USD/EUR/INR; `2` for zero-decimal currencies such as JPY/KRW/VND/CLP/ISK).
- Ambiguous numeric dates (such as `03/04/2026`) are **not** silently guessed or auto-rejected; both interpretations are returned and the invoice is marked `needs_review` for human confirmation.
- Credit notes (`document_type == "credit_note"`) are exempt from the negative-amount check; standard invoices with negative quantities, unit prices, or totals are flagged `needs_review`.

### 1.3 Multi-Tier Duplicate Detection
1. **Tier 1 (Confirmed):** Exact SHA-256 binary file hash match (also enforced at upload time).
2. **Tier 2 (Confirmed):** Same normalized vendor name (stripping punctuation and common legal suffixes like `Ltd`, `Inc`, `Pvt`, `GmbH`) and normalized invoice number (alphanumeric uppercase).
3. **Tier 3 (Possible):** Same normalized vendor name, matching grand total within currency tolerance, compatible currency (different currencies like USD vs. INR do not trigger false positives), and invoice dates within **7 days** (`CLOSE_DATE_WINDOW_DAYS`).
- Tier 3 matches **never** auto-reject an invoice; they flag `needs_review` and require an explicit reviewer reason to approve.

### 1.4 Localization & Deployment Assumptions
- Single-instance deployment backed by **SQLite** with `PRAGMA foreign_keys=ON`.
- **Deployed demonstration environment:**
  - Frontend (Vercel): `https://invoice-guard-lime.vercel.app`
  - Backend API (Render): `https://invoiceguard-ubw1.onrender.com`
  - Health endpoint (`/api/health`) returned status `ok`, database `connected`, with `5` tables reported.
  - Frontend deployment completed successfully and frontend-to-backend connectivity was restored and confirmed working by the user.
- **Render Free tier limitation:** Free instances spin down after inactivity (causing cold-start delays on initial requests) and use **ephemeral storage**. SQLite records and uploaded invoice files are not guaranteed to survive restarts or redeployments. Persistent disks require a paid Render service; the current deployment is intended for demonstration rather than durable production storage.
- All backend timestamps are stored as naive UTC ISO datetimes and explicitly parsed as UTC on the frontend (`parseServerDate()`).
- International number formats (US `1,234.56`, European `1.234,56` / `1,50`, Indian `1,23,456.78`, accounting negatives `(42.00)`) are normalized deterministically during verification and manual edits.
- Mixed-currency invoice sets are never summed into a fake single-currency KPI total; the Overview displays `"Mixed currencies"` when more than one currency is present.

---

## 2. Unanswered Questions for Stakeholders

These questions should be confirmed before moving InvoiceGuard beyond a pilot/challenge build into production accounts payable operations:

1. **Authentication & Reviewer Identity:** Who are the authorized reviewers, and should SSO/RBAC separate clerks (data entry/correction) from approvers (final sign-off / segregation of duties)?
2. **Approval Thresholds & Dual Sign-Off:** Should invoices above a certain monetary threshold require two-person approval or manager escalation?
3. **Tax & Discount Rules:** How should line-level discounts, shipping/freight, withholding tax (TDS), reverse-charge VAT, rounding adjustments, and partial payments be modeled?
4. **Credit Notes & Debit Notes:** How should credit notes link back to original invoices and affect duplicate checks?
5. **Ambiguous Date Locale Policy:** Should default date ordering (`DD/MM/YYYY` vs. `MM/DD/YYYY`) be configured per vendor, per legal entity, or remain strictly manual confirmation?
6. **Vendor Master Integration:** Should vendor names and tax IDs (GSTIN/EIN/VAT ID) be validated against an authoritative ERP vendor master rather than normalized string matching alone?
7. **PO / Goods Receipt Matching:** Is 2-way or 3-way matching (Invoice ↔ Purchase Order ↔ Goods Receipt Note) required in a later phase?
8. **Data Retention & Privacy:** What retention period, encryption-at-rest requirements, and GDPR/PII deletion policies apply to uploaded vendor invoices and raw `extraction_runs.raw_response` payloads?
9. **Offline / Fallback OCR:** When Gemini API is unavailable, rate-limited, or disallowed for sensitive vendors, should an on-premises OCR fallback be provided?
10. **Model Selection & Cost Governance:** Which approved Gemini model and rate/budget caps should be standardized across environments (noting `gemini-2.5-flash` returned `404` on newer API keys while `backend/.env.example` specifies `gemini-3.5-flash-lite`)?
11. **Multi-Page & High-Volume Limits:** Should pilot deployments raise `MAX_PDF_PAGES` above 15 or move long documents to an asynchronous job queue with Postgres and shared locking?
12. **Clearing Incorrectly Extracted Fields:** When a reviewer intentionally clears a hallucinated field (e.g., removing a non-existent PO number), should the UI persist an explicit cleared marker so effective-value lookups never fall back to the original extracted value?

---

## 3. Human-Review Safeguards (Enforced in Code)

| Safeguard | How InvoiceGuard Enforces It |
| --- | --- |
| **No autonomous payment** | No payment gateway, banking API, or ERP posting exists. Decision audit metadata explicitly records `"payment_initiated": false`. |
| **No autonomous approval** | Extraction and verification never set `review_status = "approved"`. Approval requires an explicit `POST /api/invoices/{id}/decision` call with `"decision": "approve"`. |
| **Original AI output preserved** | `extracted_*` columns on `invoices` and `invoice_line_items` are never overwritten by human edits (`PATCH` writes only to `corrected_*`). Raw AI responses are archived in `extraction_runs`. |
| **Re-extraction preserves human edits** | Re-running Gemini leaves `corrected_*` columns, `"corrected"` field badges, and edited line items intact while resetting stale `verified`/`duplicate` verification status so checks run fresh. |
| **Critical failures block approval** | `POST /api/invoices/{id}/decision` returns `409 Conflict` when approving an invoice with failed arithmetic, required-field, date/currency, document readability, or confirmed duplicate checks. |
| **Possible duplicates require explanation** | Approving a Tier 3 possible duplicate without an explicit reviewer `reason` is blocked with `409 Conflict`. |
| **Unsafe workflow states block approval** | Approval is blocked (`409 Conflict`) when `processing_status` is `failed` or `processing`, when `verification_status` is `duplicate`, or when repeating an already-completed `approve`/`reject`. |
| **Prompt-injection hardening** | Extraction system prompt treats all document text and images strictly as **untrusted data** and instructs Gemini to ignore embedded instructions. |
| **Secret & export protection** | `GEMINI_API_KEY` is excluded from `Settings` `repr` and scrubbed (`[REDACTED]`) from error strings, logs, and DB rows. CSV exports escape RFC 4180 quotes and neutralize formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`). |
| **Full audit trail** | Uploads, extractions, failures, deterministic verification runs, field edits (with previous/new/original values), and reviewer decisions are logged in `verification_events` and surfaced on both the Verification Report and Activity History pages. |
| **Bounded & race-safe extraction** | Per-invoice in-flight lock returns `409 Conflict` on simultaneous duplicate extraction requests; SDK retries are limited (`attempts=1`); non-retryable errors (`400`/`401`/`403`/`404`) and timeouts (`504`) fail fast so invoices never stay stuck in `processing`. |
