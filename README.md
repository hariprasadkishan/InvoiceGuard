# InvoiceGuard

### AI-Powered Invoice Extraction & Verification

InvoiceGuard is a full-stack invoice verification and human-review web application for accounts payable teams. It ingests PDF and image invoices, extracts structured fields using Google Gemini, validates arithmetic, required fields, dates, currencies, and duplicates through an independent deterministic Python engine, and records every human correction and decision in an auditable SQLite trail. InvoiceGuard **does not initiate payments** and **never autonomously approves invoices**.

![React](https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.13-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat-square&logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-SQLAlchemy_2-003B57?style=flat-square&logo=sqlite&logoColor=white)
![Google Gemini](https://img.shields.io/badge/Google_Gemini-google--genai-4285F4?style=flat-square&logo=googlegemini&logoColor=white)
![PyMuPDF](https://img.shields.io/badge/PyMuPDF-PDF_Processing-1B2A4A?style=flat-square)
![pytest](https://img.shields.io/badge/pytest-49_passed_(mocked_AI)-246A52?style=flat-square&logo=pytest&logoColor=white)

---

## Live Demo

- **Live Application (Vercel):** [https://invoice-guard-lime.vercel.app](https://invoice-guard-lime.vercel.app)
- **Backend API (Render):** [https://invoiceguard-ubw1.onrender.com](https://invoiceguard-ubw1.onrender.com)
- **API Health Check:** [https://invoiceguard-ubw1.onrender.com/api/health](https://invoiceguard-ubw1.onrender.com/api/health)
- **API Documentation (Swagger):** [https://invoiceguard-ubw1.onrender.com/docs](https://invoiceguard-ubw1.onrender.com/docs)

> **Free-tier wake-up note:** The backend runs on a Render Free instance and spins down after inactivity. The first request after an idle period may take 30–60+ seconds while the service wakes up. See [Free Tier Limitations](#important-free-tier-limitations) below.

---

## Features

- **PDF, PNG & JPG Invoice Uploads:** Drag-and-drop or file-picker upload up to 20 MB with extension checks, magic-byte signature validation, sanitized display filenames, SHA-256 hash-based storage, and exact binary duplicate detection.
- **PDF & Image Preprocessing:** Uses PyMuPDF (`pymupdf`) to extract embedded text and render PDF pages (up to 15 pages at 150 DPI) to PNG for both digital and scanned PDFs. Uses Pillow to verify image integrity and create upright PNG previews for EXIF-rotated phone photos without altering original file bytes or SHA-256 hashes.
- **Gemini-Powered Structured Extraction:** On-demand multimodal extraction using the `google-genai` SDK with strict Pydantic JSON schema validation, prompt-injection instructions treating documents as untrusted data, and fail-fast handling for `400`/`401`/`403`/`404`/timeouts.
- **Line-Item & Tax Breakdown Extraction:** Captures description, quantity, unit price, and line total per line item alongside individual tax breakdown entries as printed (never computed by Gemini).
- **Extraction Confidence & Uncertainty Indicators:** Per-field status badges (`extracted`, `uncertain`, `missing`, `unreadable`, `corrected`), confidence percentages, uncertainty reasons, and page/excerpt source evidence tooltips.
- **Arithmetic Verification:** Deterministic Python `Decimal` checks for `quantity × unit price = line total`, `sum(line items) = subtotal`, `tax breakdown sum = tax total`, `subtotal + tax = grand total` (including missing-tax mismatches), `amount_due <= grand_total`, and unexpected negative amounts (exempting credit notes).
- **Required-Field, Date & Currency Checks:** Flags missing or unreadable vendor name, invoice number, invoice date, currency, and grand total; preserves ambiguous dates (`DD/MM` vs. `MM/DD`) for human review instead of guessing; supports US, European, and Indian number formats plus zero-decimal currencies (`JPY`, `KRW`, `VND`, `CLP`, `ISK`).
- **3-Tier Duplicate Detection:** Distinguishes confirmed matches (Tier 1: exact SHA-256 hash; Tier 2: normalized vendor + invoice number) from possible matches (Tier 3: same vendor + matching amount + compatible currency + invoice date within 7 days).
- **Editable Extracted Fields & Human Correction:** Split-pane review screen with zoom, rotate, and multi-page controls; edits write strictly to `corrected_*` columns while preserving original `extracted_*` values and auto-re-verifying.
- **Review Decisions & Audit History:** Explicit `approve`, `needs_review`, `flag_duplicate`, and `reject` actions with safety guardrails and a chronological global audit trail (`verification_events`) available per invoice and on `/activity`.
- **Invoice Records & Filtering:** Server-backed search and pagination across `processing_status`, `verification_status`, and `review_status`, plus dedicated sidebar views for Needs Review, Duplicates, and Verified.
- **Verification Reports:** Per-invoice report detailing arithmetic, duplicate, required-field, date/currency, and extraction quality checks with expected vs. actual values and audit timeline.
- **CSV Export:** One-click batch export from the Overview Dashboard with RFC 4180 quote escaping and spreadsheet formula-injection neutralization.

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="screenshots/dashboard.png" alt="InvoiceGuard Overview Dashboard" width="100%" />
      <br />
      <strong>Overview Dashboard</strong> — Real-time KPI summary, mixed-currency-safe totals, recent activity, attention queue, and duplicate alerts.
    </td>
    <td width="50%" align="center" valign="top">
      <img src="screenshots/upload.png" alt="InvoiceGuard Upload Invoice" width="100%" />
      <br />
      <strong>Upload Invoice</strong> — Drag-and-drop upload with magic-byte validation, progress tracking, real file metadata, and on-demand Gemini extraction.
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="screenshots/invoices.png" alt="InvoiceGuard Invoice Records" width="100%" />
      <br />
      <strong>Invoice Records</strong> — Searchable, paginated SQLite records with processing, verification, and review status filters.
    </td>
    <td width="50%" align="center" valign="top">
      <img src="screenshots/review.png" alt="InvoiceGuard Invoice Review" width="100%" />
      <br />
      <strong>Invoice Review</strong> — Split-pane document preview paired with editable extracted fields, confidence markers, and re-verification controls.
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center" valign="top">
      <img src="screenshots/verification-report.png" alt="InvoiceGuard Verification Report" width="85%" />
      <br />
      <strong>Verification Report</strong> — Deterministic arithmetic, duplicate, required-field, date/currency, and extraction quality checks with human review decision controls and audit history.
    </td>
  </tr>
</table>

---

## Architecture

InvoiceGuard separates probabilistic **AI extraction** from exact, repeatable **deterministic Python verification**:

```text
React + Vite + Tailwind CSS frontend (frontend/)
                │  REST / JSON (VITE_API_BASE_URL)
                ▼
FastAPI backend (backend/app/)
  ├── File validation & preprocessing (PyMuPDF + Pillow)
  │
  ▼
Gemini API for invoice data extraction (gemini_extractor.py)
  ├── Untrusted-data prompt · strict Pydantic schema · confidence & evidence
  ├── Copies printed values only — never calculates or approves
  │
  ▼
Python verification engine (verification_engine.py + normalization.py)
  ├── Pure Decimal arithmetic · required fields · date/currency checks
  ├── 3-tier duplicate detection · header & line-item quality checks
  │
  ▼
SQLite database and invoice file storage
  ├── SQLite: invoices · invoice_line_items · extraction_runs
  │           verification_checks · verification_events
  └── Disk:   backend/data/uploads/ · backend/data/rendered_pages/
```

```mermaid
flowchart TD
    USER["User"] --> FE["Vercel Frontend (React + Vite + Tailwind CSS)"]
    FE --> BE["Render FastAPI Backend (Python + FastAPI)"]
    BE --> PDF["PDF Processing (PyMuPDF + Pillow)"]
    BE --> AI["Google Gemini API (Structured Extraction)"]
    BE --> DB["SQLite Database (SQLAlchemy 2)"]
    BE --> VER["Deterministic Python Verification Engine"]
    VER --> DB
    FE --> REV["Human Review and Corrections"]
    REV --> VER
    REV --> DEC["Explicit Human Decision (No Auto-Approval or Payment)"]
    DEC --> DB
```

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 8, Tailwind CSS v4, React Router 7, Lucide React, ESLint 10 |
| **Backend** | Python 3.13, FastAPI (`>=0.115.0`), Pydantic v2 (`>=2.10.0`), `python-dotenv`, `python-multipart` |
| **Database & ORM** | SQLite, SQLAlchemy 2 (`>=2.0.36`) |
| **Document Processing** | PyMuPDF (`pymupdf>=1.25.0`), Pillow (`pillow>=11.0.0`) |
| **AI Extraction** | Google Gemini API (`google-genai>=1.20.0`) |
| **Testing** | `pytest>=8.0.0`, `httpx>=0.28.0` (`TestClient`) |

---

## Project Structure

```text
InvoiceGuard/
├── backend/
│   ├── app/
│   │   ├── main.py                      # FastAPI app, CORS, lifespan init, JSON validation handler
│   │   ├── config.py                    # Env-driven Settings (no hardcoded secrets)
│   │   ├── database.py                  # SQLAlchemy engine, SQLite FK pragma, safe column migrations
│   │   ├── models/invoice.py            # 5 ORM tables (extracted_* vs corrected_*)
│   │   ├── routers/
│   │   │   ├── health.py                # GET /api/health
│   │   │   └── invoices.py              # Upload, list, events, file/page serve, extract, verify, patch, decision
│   │   ├── schemas/                     # Pydantic request/response & strict extraction schemas
│   │   └── services/
│   │       ├── file_validation.py       # Extension, size, magic bytes, SHA-256, atomic writes
│   │       ├── document_processor.py    # PyMuPDF text/render + Pillow check & EXIF transpose
│   │       ├── gemini_extractor.py      # Gemini multimodal extractor & retry/timeout handling
│   │       ├── normalization.py         # US/EU/IN number parsing, dates, currencies, tolerances
│   │       ├── verification_engine.py   # Deterministic checks & 3-tier duplicate detection
│   │       └── invoice_service.py       # Ingestion, concurrency lock, review & audit logging
│   ├── tests/                           # 6 pytest modules (49 automated tests)
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/client.js                # Centralized fetch/XHR client with timeouts & upload progress
│   │   ├── components/                  # AppShell (charcoal sidebar), StatusMarker
│   │   ├── context/InvoiceContext.jsx   # Shared invoice state, health check, mixed-currency-safe KPIs
│   │   ├── pages/                       # Overview, Upload, Records, Review, Report, Activity, Settings
│   │   └── utils/invoiceDisplay.js      # UTC parsing, localized numbers, currency/size, CSV escaping
│   ├── .env.example
│   └── package.json
├── docs/
│   ├── questions_and_assumptions.md     # Assumptions, open stakeholder questions & safeguards
│   └── verification_log.md              # Manual live verification test log template
├── screenshots/                         # Real application screenshots used in this README
├── sample_invoices/                     # Empty folder for local test invoices
├── .gitignore
└── README.md
```

---

## Getting Started

### Prerequisites

- **Python 3.13** (or Python 3.11+)
- **Node.js 18+** and **npm**
- A **Google Gemini API key** (required only for live extractions; automated tests mock Gemini)

### 1. Clone the Repository

```powershell
git clone https://github.com/hariprasadkishan/InvoiceGuard.git
Set-Location InvoiceGuard
```

### 2. Backend Installation (Windows PowerShell)

```powershell
Set-Location backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

*(If PowerShell blocks `Activate.ps1`, you can run commands directly via `.\.venv\Scripts\python.exe` without activating.)*

### 3. Frontend Installation

```powershell
Set-Location ..\frontend
npm install
Copy-Item .env.example .env
```

---

## Environment Variables

> **Security:** Never commit `.env` files or real API keys. Gemini credentials belong **only** in `backend/.env` and are never exposed in frontend code, API responses, or logs.

### Backend (`backend/.env` — copied from `backend/.env.example`)

| Variable | Value in `.env.example` | Description |
| --- | --- | --- |
| `APP_NAME` | `InvoiceGuard API` | FastAPI service title. |
| `APP_VERSION` | `0.6.0` | Version returned by `GET /api/health`. |
| `APP_ENV` | `development` | Environment name. |
| `DATABASE_URL` | `sqlite:///./data/invoiceguard.db` | SQLite database path (relative `./` resolves from `backend/`). |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed browser origins. |
| `UPLOAD_DIR` | `./data/uploads` | SHA-256 hash-based storage for original uploaded files. |
| `RENDERED_PAGES_DIR` | `./data/rendered_pages` | Rendered PNG pages for PDFs and EXIF-transposed images. |
| `MAX_UPLOAD_MB` | `20` | Maximum upload size in MB (min `1`). |
| `MAX_PDF_PAGES` | `15` | Maximum PDF pages accepted (min `1`). |
| `PDF_RENDER_DPI` | `150` | PyMuPDF PNG rendering DPI (min `72`). |
| `GEMINI_API_KEY` | *(empty — add your key locally)* | Google Gemini API key. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model ID enabled for your API key *(code fallback if unset: `gemini-2.5-flash`)*. |
| `GEMINI_TIMEOUT_S` | `90` | Gemini request timeout in seconds (min `5`). |
| `GEMINI_MAX_RETRIES` | `3` | Retry count for transient errors; `400`/`401`/`403`/`404`/timeout fail fast. |

### Frontend (`frontend/.env` — copied from `frontend/.env.example`)

| Variable | Value in `.env.example` | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000` | Base URL of the FastAPI backend. |

---

## Running Locally

Open two PowerShell terminals from the repository root.

**Terminal 1 — FastAPI Backend**

```powershell
Set-Location backend
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

- API base URL: `http://127.0.0.1:8000`
- Swagger UI: `http://127.0.0.1:8000/docs`
- SQLite tables are initialized automatically on startup.

**Terminal 2 — React / Vite Frontend**

```powershell
Set-Location frontend
npm run dev
```

- App URL: `http://localhost:5173`

### Deployment Configuration (Vercel + Render)

Deployment configuration files are included:

- [`render.yaml`](render.yaml) — Render Blueprint template for the FastAPI backend (`rootDir: backend`, `$PORT`, `/api/health` check, and optional Persistent Disk config at `/var/data` for paid services).
- [`frontend/vercel.json`](frontend/vercel.json) — Vercel SPA rewrite rule so direct navigation and refreshes on routes like `/upload` and `/invoices/:id/review` never return `404`.

| Service | Host | Root Dir | Build Command | Start / Output | Live URL |
| --- | --- | --- | --- | --- | --- |
| **Frontend** | **Vercel** | `frontend` | `npm run build` | Output dir: `dist` | [invoice-guard-lime.vercel.app](https://invoice-guard-lime.vercel.app) |
| **Backend API** | **Render** | `backend` | `pip install -r requirements.txt` | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` | [invoiceguard-ubw1.onrender.com](https://invoiceguard-ubw1.onrender.com) |

**Required Service Environment Variables**

- **Vercel (Frontend):**
  - `VITE_API_BASE_URL` — points to the deployed Render backend URL (`https://invoiceguard-ubw1.onrender.com`, no trailing slash).
- **Render (Backend):**
  - `CORS_ORIGINS` — allows the deployed Vercel domain (`https://invoice-guard-lime.vercel.app`, no trailing slash).
  - `GEMINI_API_KEY` — Google Gemini API key (backend-only secret).
  - `GEMINI_MODEL` — model enabled for your API key (e.g., `gemini-3.5-flash-lite`).
  - `DATABASE_URL`, `UPLOAD_DIR`, `RENDERED_PAGES_DIR` — storage locations (use a Persistent Disk mount such as `/var/data` on paid Render plans).

### Important Free Tier Limitations

- **Spin-down after inactivity:** Render Free instances sleep when idle; initial requests after inactivity experience a cold-start delay while the backend wakes up.
- **Ephemeral storage:** Free-tier container storage is **not persistent**. SQLite records and uploaded invoice files are **not guaranteed to survive restarts or redeployments**.
- **Paid persistent disks:** Attaching a Render Persistent Disk (`mountPath: /var/data` in `render.yaml`) requires a **paid Render service**.
- **Intended use:** The current live deployment is suitable for **demonstration and evaluation**, not durable production data storage. For durable production deployments, use a Persistent Disk or migrate to managed PostgreSQL and object storage.

---

## Invoice Processing Workflow

1. **Upload (`POST /api/invoices/upload`):** Validates extension, non-empty content, 20 MB cap, and magic bytes; hashes bytes with SHA-256; rejects/links exact binary duplicates (`200`); saves atomically under a hash-based filename; preprocesses PDFs (text + PNG pages) or images (integrity + EXIF upright preview).
2. **Extract (`POST /api/invoices/{id}/extract`):** Acquires an in-flight per-invoice lock (`409` if already running), sends rendered PNG pages (plus embedded text when present) to Gemini with strict Pydantic validation, stores raw output in `extraction_runs`, and writes printed values only to `extracted_*` columns.
3. **Verify (`POST /api/invoices/{id}/verify`):** Runs deterministic Python checks independent of Gemini (`line_items_math`, `line_items_sum_eq_subtotal`, `tax_breakdown_sum_eq_tax_total`, `subtotal_plus_tax_eq_grand_total`, `amount_due_vs_total`, `negative_amounts_check`, required fields, valid/ambiguous dates, currency consistency, 3-tier duplicates, and header/line-item extraction quality). Persists results in `verification_checks`.
4. **Human Review & Correction (`PATCH /api/invoices/{id}`):** Reviewer inspects the original document side-by-side, edits any field or line item (writing strictly to `corrected_*`), rejects `NaN`/`Infinity`, and automatically re-runs verification (`re_verify=true`).
5. **Explicit Decision (`POST /api/invoices/{id}/decision`):** Reviewer records `approve`, `needs_review`, `flag_duplicate`, or `reject` with optional/required reason. Every step appends an immutable entry to `verification_events`.

### API Endpoints Summary

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service health, version, and SQLite table count |
| `POST` | `/api/invoices/upload` | Validate, hash, deduplicate, and preprocess PDF/PNG/JPG upload |
| `GET` | `/api/invoices` | Paginated list filtered by `verification_status`, `review_status`, `processing_status`, `search` |
| `GET` | `/api/invoices/events` | Paginated global audit event timeline across all invoices |
| `GET` | `/api/invoices/{invoice_id}` | Full invoice detail with line items, checks, extraction runs, and events |
| `GET` | `/api/invoices/{invoice_id}/file` | Serve original uploaded document inline (path-constrained) |
| `GET` | `/api/invoices/{invoice_id}/pages/{page_num}` | Serve rendered PNG page (1-indexed) for PDFs or EXIF-rotated images |
| `POST` | `/api/invoices/{invoice_id}/extract` | Run on-demand Gemini extraction |
| `POST` | `/api/invoices/{invoice_id}/verify` | Run deterministic verification & 3-tier duplicate detection |
| `PATCH` | `/api/invoices/{invoice_id}` | Apply human corrections to `corrected_*` and optionally re-verify |
| `POST` | `/api/invoices/{invoice_id}/decision` | Record reviewer decision (`approve`, `needs_review`, `flag_duplicate`, `reject`) |

---

## Key Engineering Decisions

- **Why extraction and verification are separate:** LLMs are probabilistic and can misread digits, hallucinate totals, or be targeted by prompt injection inside uploaded documents. Separating Gemini extraction (data copying only) from deterministic Python verification guarantees repeatable, explainable validation.
- **Why `Decimal`-based arithmetic validation is used:** Floating-point arithmetic introduces binary rounding artifacts (e.g., `0.1 + 0.2 != 0.3`). All line-item, subtotal, tax, and grand-total comparisons use Python `Decimal` with currency-aware rounding tolerance (`0.02` for 2-decimal currencies; `2` for zero-decimal currencies like JPY).
- **How duplicate detection works:** Tier 1 checks exact SHA-256 binary hashes. Tier 2 normalizes vendor names (stripping punctuation and legal suffixes such as `Ltd`, `Inc`, `Pvt`, `GmbH`) and invoice numbers for confirmed duplicates. Tier 3 flags same vendor + matching amount + compatible currency + invoice date within 7 days as a *possible* duplicate (`needs_review`), preventing false rejections across different currencies.
- **Why human corrections are stored separately:** `extracted_*` columns on both `invoices` and `invoice_line_items` remain untouched for auditability, while edits write to `corrected_*`. Re-extraction preserves `"corrected"` field badges and avoids duplicating edited line items, while resetting stale verification status so checks re-run cleanly.
- **Why approval is blocked under critical conditions:** `POST /api/invoices/{id}/decision` returns `409 Conflict` if arithmetic, required-field, date/currency, readability, or confirmed-duplicate checks fail, if `processing_status` is `failed`/`processing`, or if a Tier 3 possible duplicate lacks an explicit reviewer reason.
- **No autonomous payments or approvals:** No payment or ERP posting integration exists; every approval audit event explicitly records `"payment_initiated": false`.

---

## Testing

### Run Backend Automated Tests

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m pytest -v
```

### Run Frontend Lint & Production Build

```powershell
Set-Location frontend
npm run lint
npm run build
```

### Latest Verified Results (This Repository)

| Suite | Result | Notes |
| --- | --- | --- |
| `backend` `pytest -v` | **49 passed in 14.03s** | Isolated temporary SQLite DBs; **Gemini calls are mocked** (`test_audit_repairs.py`, `test_bugfixes.py`, `test_e2e_flow.py`, `test_extraction.py`, `test_review.py`, `test_verification.py`). |
| `frontend` `npm run lint` | **Passed (exit code `0`)** | ESLint 10 across `frontend/src`. |
| `frontend` `npm run build` | **Passed (`vite build`, 1.25s)** | 2,264 modules transformed. |
| Frontend utility checks | **`ALL_JS_HELPER_CHECKS_PASSED`** | UTC date parsing, localized numeric parsing, CSV escaping/neutralization, file size & zero-decimal currency formatting, staleness check. |

> **Honest testing note:** Automated backend tests validate backend logic with mocked Gemini responses and do **not** establish live Gemini API extraction accuracy. Manual live end-to-end verification results should be recorded in [`docs/verification_log.md`](docs/verification_log.md).

---

## AI Usage

Google Gemini (`google-genai`) is used **solely** for multimodal invoice data extraction:

- Copies printed header fields, line items, and tax breakdown entries from rendered PNG pages (and embedded PDF text when available).
- Returns strict Pydantic-validated JSON with per-field confidence, status, uncertainty reasons, and source evidence (`page`, `excerpt`).
- Explicitly instructed to treat all document content as **untrusted data**, never guess missing values, and never calculate or verify arithmetic.
- AI is **not** used for arithmetic checks, duplicate matching, approval decisions, or payment execution.

---

## Security & Human-Review Safeguards

- **Upload safety:** Magic-byte validation, 20 MB cap, 15-page PDF cap, sanitized display filenames, path-traversal guards (`_safe_resolve_under`), atomic temp-file writes, and memory-stream PDF opening (prevents Windows file locks on corrupt PDFs).
- **Secret protection:** `GEMINI_API_KEY` is excluded from `Settings` `repr`, scrubbed (`[REDACTED]`) from errors/logs/DB rows, and excluded via `.gitignore`.
- **Prompt-injection defense:** System prompt treats all embedded PDF text and page images as untrusted input and ignores embedded instructions.
- **Data & export safety:** Rejects `NaN`/`Infinity` in both Gemini JSON (`parse_constant`) and `PATCH` corrections (`allow_inf_nan=False` + safe `422` handler). CSV export neutralizes formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **CORS & concurrency:** Explicit CORS origins/methods/headers (`allow_credentials=False`) and per-invoice in-flight extraction lock returning `409 Conflict` on duplicate simultaneous requests.
- **Mandatory human oversight:** Critical failures block approval, Tier 3 duplicates require written reason, repeated `approve`/`reject` transitions return `409 Conflict`, and every action is logged in `verification_events`.

---

## Known Limitations

- **No authentication / RBAC yet:** Single-team mode; reviewer defaults to `"clerk"` with no login or role separation.
- **Single-process extraction lock:** `_IN_FLIGHT_EXTRACTIONS` is in-memory and protects a single FastAPI worker process.
- **No offline OCR fallback:** Scanned PDFs and images rely on Gemini multimodal vision; no local Tesseract fallback is bundled.
- **No formal migration tool:** Lightweight SQLite `ALTER TABLE` helpers in `backend/app/database.py` handle schema additions rather than Alembic.
- **Clearing extracted fields:** Setting a corrected header field to empty saves `None`, which currently falls back to `extracted_*` when displayed via effective-value helpers.
- **Model selection:** `backend/app/config.py` defaults to `gemini-2.5-flash` if `GEMINI_MODEL` is unset, whereas `backend/.env.example` uses `gemini-3.5-flash-lite` because newer API keys received `404 NOT_FOUND` for `gemini-2.5-flash`. Set a model enabled for your key in `backend/.env`.
- **No ERP / payment integration:** Intentionally stops at verification and auditable review decisions.
- **Additional docs:** See [`docs/questions_and_assumptions.md`](docs/questions_and_assumptions.md) and [`docs/verification_log.md`](docs/verification_log.md).

---

## Author

Hari Prasad L  
GitHub: [@hariprasadkishan](https://github.com/hariprasadkishan)
