import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download, Minus, Plus, RotateCw } from 'lucide-react'
import {
  extractInvoice,
  getInvoice,
  getInvoiceFileUrl,
  getInvoicePageUrl,
  updateInvoice,
  verifyInvoice,
} from '../api/client'
import { useInvoices } from '../context/InvoiceContext'
import { StatusMarker } from '../components/StatusMarker'
import {
  canRunExtraction,
  displayInvoiceNumber,
  effectiveHeaderValue,
  fileTypeLabel,
  formatDateTime,
  formatFileSize,
  formatPageCount,
  isStaleProcessing,
  parseLocalizedNumber,
} from '../utils/invoiceDisplay'

const FIELD_BADGE_MAP = {
  extracted: { label: 'Extracted', tone: 'verified' },
  verified: { label: 'Verified', tone: 'verified' },
  uncertain: { label: 'Uncertain', tone: 'warning' },
  missing: { label: 'Missing', tone: 'error' },
  unreadable: { label: 'Unreadable', tone: 'error' },
  corrected: { label: 'Corrected', tone: 'corrected' },
}

function buildDraftFromInvoice(invoice) {
  const str = (v) => (v === null || v === undefined ? '' : String(v))
  return {
    vendor_name: str(effectiveHeaderValue(invoice, 'vendor_name')),
    vendor_address: str(effectiveHeaderValue(invoice, 'vendor_address')),
    vendor_tax_id: str(effectiveHeaderValue(invoice, 'vendor_tax_id')),
    invoice_number: str(effectiveHeaderValue(invoice, 'invoice_number')),
    po_number: str(effectiveHeaderValue(invoice, 'po_number')),
    invoice_date: str(effectiveHeaderValue(invoice, 'invoice_date')),
    due_date: str(effectiveHeaderValue(invoice, 'due_date')),
    currency: str(effectiveHeaderValue(invoice, 'currency')),
    subtotal: str(effectiveHeaderValue(invoice, 'subtotal')),
    tax: str(effectiveHeaderValue(invoice, 'tax')),
    total: str(effectiveHeaderValue(invoice, 'total')),
    line_items: (invoice.line_items || []).map((li) => ({
      id: li.id,
      description: str(li.description),
      quantity: str(li.quantity),
      unit_price: str(li.unit_price),
      amount: str(li.amount),
      field_status: li.field_status || 'extracted',
      confidence: li.confidence,
      was_edited: li.was_edited,
      extracted_description: li.extracted_description,
    })),
  }
}

export function ReviewPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { refresh } = useInvoices()

  const [invoice, setInvoice] = useState(null)
  const [draft, setDraft] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busyAction, setBusyAction] = useState('') // '' | 'save' | 'verify' | 'extract'

  const [zoom, setZoom] = useState(100)
  const [rotation, setRotation] = useState(0)
  const [pageNum, setPageNum] = useState(1)
  const [previewError, setPreviewError] = useState(false)
  const [prevId, setPrevId] = useState(id)

  if (id !== prevId) {
    setPrevId(id)
    setInvoice(null)
    setDraft(null)
    setLoading(true)
    setLoadError('')
    setActionError('')
    setFeedback('')
    setBusyAction('')
    setZoom(100)
    setRotation(0)
    setPageNum(1)
    setPreviewError(false)
  }

  useEffect(() => {
    let active = true
    getInvoice(id)
      .then((data) => {
        if (!active) return
        setInvoice(data)
        setDraft(buildDraftFromInvoice(data))
        setPageNum(1)
        setPreviewError(false)
        setLoadError('')
      })
      .catch((err) => {
        if (!active) return
        setLoadError(err?.message || `Unable to load invoice #${id}.`)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [id])

  const fieldStatusFor = (metaKey) => {
    const meta = invoice?.field_statuses?.[metaKey]
    if (meta && typeof meta === 'object' && meta.status) return meta
    return { status: 'missing', confidence: null, uncertainty_reason: null, evidence: null }
  }

  const headerSummary = useMemo(() => {
    const keys = [
      'vendor_name',
      'vendor_address',
      'vendor_tax_id',
      'invoice_number',
      'po_number',
      'invoice_date',
      'due_date',
      'currency',
      'subtotal',
      'tax_total',
      'grand_total',
    ]
    let ok = 0
    let flagged = 0
    let corrected = 0
    keys.forEach((k) => {
      const st = invoice?.field_statuses?.[k]?.status
      if (st === 'corrected') corrected += 1
      else if (st === 'uncertain' || st === 'missing' || st === 'unreadable') flagged += 1
      else if (st === 'extracted' || st === 'verified') ok += 1
    })
    return { ok, flagged, corrected }
  }, [invoice])

  const parseOptNumber = (raw) => parseLocalizedNumber(raw)

  const buildCorrectionPayload = (reVerify) => {
    const subtotalNum = parseOptNumber(draft.subtotal)
    const taxNum = parseOptNumber(draft.tax)
    const totalNum = parseOptNumber(draft.total)
    if (Number.isNaN(subtotalNum) || Number.isNaN(taxNum) || Number.isNaN(totalNum)) {
      throw new Error('Subtotal, tax, and total must be valid numbers.')
    }

    const linePatches = draft.line_items.map((li) => {
      const q = parseOptNumber(li.quantity)
      const u = parseOptNumber(li.unit_price)
      const a = parseOptNumber(li.amount)
      if (Number.isNaN(q) || Number.isNaN(u) || Number.isNaN(a)) {
        throw new Error(`Line item '${li.description || li.id}' contains an invalid number.`)
      }
      return {
        id: li.id,
        description: li.description.trim() || null,
        quantity: q,
        unit_price: u,
        amount: a,
      }
    })

    return {
      vendor_name: draft.vendor_name.trim() || null,
      vendor_address: draft.vendor_address.trim() || null,
      vendor_tax_id: draft.vendor_tax_id.trim() || null,
      invoice_number: draft.invoice_number.trim() || null,
      po_number: draft.po_number.trim() || null,
      invoice_date: draft.invoice_date.trim() || null,
      due_date: draft.due_date.trim() || null,
      currency: draft.currency.trim() || null,
      subtotal: subtotalNum,
      tax: taxNum,
      total: totalNum,
      line_items: linePatches,
      reviewer: 'clerk',
      re_verify: reVerify,
    }
  }

  const handleSaveChanges = async (reVerify = true) => {
    if (busyAction || !invoice || !draft) return
    setActionError('')
    setFeedback('')
    let payload
    try {
      payload = buildCorrectionPayload(reVerify)
    } catch (err) {
      setActionError(err.message)
      return
    }

    setBusyAction('save')
    try {
      const updated = await updateInvoice(invoice.id, payload)
      setInvoice(updated)
      setDraft(buildDraftFromInvoice(updated))
      await refresh()
      setFeedback(
        reVerify
          ? `Corrections saved and verification re-run (${updated.verification_status}).`
          : `Corrections saved to invoice #${updated.id}.`,
      )
    } catch (err) {
      setActionError(err?.message || 'Failed to save corrections.')
    } finally {
      setBusyAction('')
    }
  }

  const handleRunVerification = async () => {
    if (busyAction || !invoice) return
    setActionError('')
    setFeedback('')
    setBusyAction('verify')
    try {
      const report = await verifyInvoice(invoice.id)
      const updated = await getInvoice(invoice.id)
      setInvoice(updated)
      setDraft(buildDraftFromInvoice(updated))
      await refresh()
      setFeedback(
        `Verification completed: ${report.overall_status} (${report.checks_passed} passed, ${report.checks_failed} failed).`,
      )
    } catch (err) {
      setActionError(err?.message || 'Failed to run verification.')
    } finally {
      setBusyAction('')
    }
  }

  const handleRunExtraction = async () => {
    if (busyAction || !invoice) return
    setActionError('')
    setFeedback('')
    setBusyAction('extract')
    try {
      const res = await extractInvoice(invoice.id)
      const updated = await getInvoice(invoice.id)
      setInvoice(updated)
      setDraft(buildDraftFromInvoice(updated))
      await refresh()
      setFeedback(res.message)
    } catch (err) {
      setActionError(err?.message || 'Gemini extraction failed.')
      try {
        const updated = await getInvoice(invoice.id)
        setInvoice(updated)
        setDraft(buildDraftFromInvoice(updated))
      } catch {
        // Keep existing state if backend is unreachable
      }
      await refresh()
    } finally {
      setBusyAction('')
    }
  }

  if (loading) {
    return (
      <div className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-xl text-center font-body text-body-md text-light-on-surface-variant">
        Loading invoice #{id}…
      </div>
    )
  }

  if (loadError || !invoice || !draft) {
    return (
      <div className="flex flex-col gap-gutter-md">
        <div
          role="alert"
          className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-md rounded-sm font-body text-body-md text-light-on-error-container"
        >
          {loadError || `Invoice #${id} could not be loaded.`}
        </div>
        <Link
          to="/invoices"
          className="font-label text-label-lg text-light-primary hover:underline"
        >
          Back to invoice records
        </Link>
      </div>
    )
  }

  const totalRenderedPages = (invoice.rendered_pages || []).length
  const previewSrc =
    totalRenderedPages > 0
      ? getInvoicePageUrl(invoice.id, Math.min(pageNum, totalRenderedPages))
      : getInvoiceFileUrl(invoice.id)
  const isActivelyProcessing =
    invoice.processing_status === 'processing' && !isStaleProcessing(invoice)

  const renderFieldHeader = (htmlId, label, metaKey) => {
    const meta = fieldStatusFor(metaKey)
    const badge = FIELD_BADGE_MAP[meta.status] || FIELD_BADGE_MAP.missing
    const confLabel =
      typeof meta.confidence === 'number' ? ` · ${Math.round(meta.confidence * 100)}%` : ''
    const hintParts = []
    if (meta.uncertainty_reason) hintParts.push(meta.uncertainty_reason)
    if (meta.evidence?.excerpt) hintParts.push(`Page ${meta.evidence.page || 1}: "${meta.evidence.excerpt}"`)
    return (
      <div className="flex items-center justify-between gap-gutter-xs" title={hintParts.join(' · ') || undefined}>
        <label htmlFor={htmlId} className="font-label text-label-sm text-light-on-surface-variant">
          {label}
        </label>
        <StatusMarker tone={badge.tone} label={`${badge.label}${confLabel}`} compact />
      </div>
    )
  }

  const inputClassFor = (metaKey) => {
    const st = fieldStatusFor(metaKey).status
    if (st === 'uncertain') {
      return 'w-full rounded-md bg-warning-container border border-warning px-gutter-sm py-gutter-xs font-body text-body-md text-on-warning-container focus:border-light-primary'
    }
    if (st === 'missing' || st === 'unreadable') {
      return 'w-full rounded-md bg-light-error-container/50 border border-light-error/50 px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface focus:border-light-primary'
    }
    if (st === 'corrected') {
      return 'w-full rounded-md bg-light-surface-container-lowest border border-light-primary px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface focus:border-light-primary'
    }
    return 'w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface focus:border-light-primary'
  }

  return (
    <div className="flex flex-col gap-gutter-md flex-1">
      <header className="flex flex-wrap items-center justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-wrap items-baseline gap-gutter-md">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Invoice review
          </h1>
          <span className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-on-surface tabular-nums whitespace-nowrap">
            {displayInvoiceNumber(invoice)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-lg">
          <div className="border-l-2 border-verified pl-gutter-sm flex flex-col">
            <span className="font-label text-label-sm text-verified whitespace-nowrap tabular-nums">
              Extracted · {headerSummary.ok}
            </span>
            <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap">
              Source fields captured
            </span>
          </div>
          <div className="border-l-2 border-warning pl-gutter-sm flex flex-col">
            <span className="font-label text-label-sm text-warning whitespace-nowrap tabular-nums">
              Needs attention · {headerSummary.flagged}
            </span>
            <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap">
              Missing, uncertain, or unreadable
            </span>
          </div>
          <div className="border-l-2 border-light-primary pl-gutter-sm flex flex-col">
            <span className="font-label text-label-sm text-light-on-surface whitespace-nowrap tabular-nums">
              Corrected · {headerSummary.corrected}
            </span>
            <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap">
              Edited manually by reviewer
            </span>
          </div>
        </div>
      </header>

      {actionError ? (
        <div
          role="alert"
          className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-sm rounded-sm font-body text-body-md text-light-on-error-container"
        >
          {actionError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md flex-1 items-stretch min-w-0">
        {/* LEFT PANEL: Original Uploaded Document / Rendered PDF Pages */}
        <section
          aria-label="Original invoice document preview"
          className="lg:col-span-6 rounded-md bg-light-surface-container-highest border border-light-outline-variant flex flex-col overflow-hidden min-w-0"
        >
          <div className="px-gutter-md py-gutter-sm bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-gutter-sm flex-wrap">
            <span className="font-body text-label-sm text-light-on-surface truncate tabular-nums">
              {invoice.original_filename} · {fileTypeLabel(invoice.mime_type, invoice.original_filename)} ·{' '}
              {formatFileSize(invoice.file_size_bytes)} · {formatPageCount(invoice.page_count)}
            </span>

            <div className="flex items-center gap-gutter-xs">
              <div className="flex items-center rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-xs gap-gutter-xs">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(60, z - 15))}
                  className="w-6 h-6 rounded-sm text-light-on-surface hover:bg-light-surface-container flex items-center justify-center"
                >
                  <Minus className="w-[13px] h-[13px]" strokeWidth={1.75} aria-hidden="true" />
                </button>
                <span className="font-body text-label-sm text-light-on-surface tabular-nums px-gutter-xs select-none">
                  {zoom}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(200, z + 15))}
                  className="w-6 h-6 rounded-sm text-light-on-surface hover:bg-light-surface-container flex items-center justify-center"
                >
                  <Plus className="w-[13px] h-[13px]" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-center rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-xs gap-gutter-xs">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={pageNum <= 1}
                  onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                  className="w-6 h-6 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface disabled:opacity-40 flex items-center justify-center"
                >
                  <ChevronLeft className="w-[13px] h-[13px]" strokeWidth={1.75} aria-hidden="true" />
                </button>
                <span className="font-body text-label-sm text-light-on-surface tabular-nums px-gutter-xs select-none">
                  {pageNum} / {Math.max(1, totalRenderedPages || invoice.page_count || 1)}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={pageNum >= Math.max(1, totalRenderedPages)}
                  onClick={() => setPageNum((p) => Math.min(totalRenderedPages, p + 1))}
                  className="w-6 h-6 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface disabled:opacity-40 flex items-center justify-center"
                >
                  <ChevronRight className="w-[13px] h-[13px]" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                aria-label="Rotate document"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="w-8 h-8 rounded-md bg-light-surface-container-highest border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container flex items-center justify-center"
              >
                <RotateCw className="w-[14px] h-[14px]" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <a
                href={getInvoiceFileUrl(invoice.id)}
                target="_blank"
                rel="noreferrer"
                aria-label="Open original document"
                className="w-8 h-8 rounded-md bg-light-surface-container-highest border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container flex items-center justify-center"
              >
                <Download className="w-[14px] h-[14px]" strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className="flex-1 bg-light-surface-container-low p-gutter-md lg:p-gutter-lg flex items-start justify-center overflow-auto min-h-[420px]">
            {previewError ? (
              <div className="w-full max-w-md my-auto rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-lg text-center flex flex-col gap-gutter-sm">
                <p className="font-title text-title-md text-light-on-surface">
                  Document preview unavailable
                </p>
                <p className="font-body text-label-sm text-light-on-surface-variant">
                  The stored file or rendered page image could not be loaded from the backend.
                </p>
                <a
                  href={getInvoiceFileUrl(invoice.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-label text-label-sm text-light-primary hover:underline"
                >
                  Open original file
                </a>
              </div>
            ) : (
              <img
                src={previewSrc}
                alt={`${invoice.original_filename} page ${pageNum}`}
                onError={() => setPreviewError(true)}
                style={{
                  width: `${zoom}%`,
                  transform: `rotate(${rotation}deg)`,
                }}
                className="max-w-none bg-light-surface-container-lowest border border-light-outline-variant rounded-sm document-sheet transition-transform duration-state-change ease-state-change origin-top"
              />
            )}
          </div>
        </section>

        {/* RIGHT PANEL: Editable Extracted Fields */}
        <section
          aria-label="Extracted invoice fields"
          className="lg:col-span-6 rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md min-w-0"
        >
          {canRunExtraction(invoice) ? (
            <div
              className={`border-l-2 px-gutter-md py-gutter-sm rounded-sm flex flex-wrap items-center justify-between gap-gutter-sm ${
                invoice.processing_status === 'failed'
                  ? 'border-light-error bg-light-error-container text-light-on-error-container'
                  : 'border-warning bg-warning-container text-on-warning-container'
              }`}
            >
              <span className="font-body text-label-sm">
                {invoice.processing_status === 'failed'
                  ? invoice.error_message || 'Extraction failed. Retry Gemini extraction to populate fields.'
                  : isStaleProcessing(invoice)
                    ? 'Previous extraction stalled without finishing. Retry Gemini extraction.'
                    : 'Document uploaded but not extracted yet. Run Gemini extraction to populate fields.'}
              </span>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={handleRunExtraction}
                className="px-gutter-sm py-gutter-xs rounded-md bg-light-primary text-light-on-primary font-label text-label-sm disabled:opacity-50 whitespace-nowrap"
              >
                {busyAction === 'extract'
                  ? 'Extracting…'
                  : invoice.processing_status === 'uploaded'
                    ? 'Run Gemini extraction'
                    : 'Retry extraction'}
              </button>
            </div>
          ) : null}

          <fieldset className="flex flex-col gap-gutter-sm">
            <legend className="font-title text-title-md text-light-on-surface pb-gutter-xs">
              Vendor information
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs sm:col-span-2">
                {renderFieldHeader('vendor-name', 'Vendor name', 'vendor_name')}
                <input
                  id="vendor-name"
                  type="text"
                  value={draft.vendor_name}
                  onChange={(e) => setDraft((p) => ({ ...p, vendor_name: e.target.value }))}
                  className={inputClassFor('vendor_name')}
                />
              </div>
              <div className="flex flex-col gap-gutter-xs">
                {renderFieldHeader('vendor-address', 'Vendor address', 'vendor_address')}
                <input
                  id="vendor-address"
                  type="text"
                  value={draft.vendor_address}
                  onChange={(e) => setDraft((p) => ({ ...p, vendor_address: e.target.value }))}
                  className={inputClassFor('vendor_address')}
                />
              </div>
              <div className="flex flex-col gap-gutter-xs">
                {renderFieldHeader('vendor-tax-id', 'Tax ID (TIN)', 'vendor_tax_id')}
                <input
                  id="vendor-tax-id"
                  type="text"
                  value={draft.vendor_tax_id}
                  onChange={(e) => setDraft((p) => ({ ...p, vendor_tax_id: e.target.value }))}
                  className={`${inputClassFor('vendor_tax_id')} tabular-nums`}
                />
              </div>
            </div>
          </fieldset>

          <div className="border-t border-light-outline-variant" />

          <fieldset className="flex flex-col gap-gutter-sm">
            <legend className="font-title text-title-md text-light-on-surface pb-gutter-xs">
              Invoice details
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm items-end">
              <div className="flex flex-col gap-gutter-xs">
                {renderFieldHeader('invoice-number', 'Invoice number', 'invoice_number')}
                <input
                  id="invoice-number"
                  type="text"
                  value={draft.invoice_number}
                  onChange={(e) => setDraft((p) => ({ ...p, invoice_number: e.target.value }))}
                  className={`${inputClassFor('invoice_number')} tabular-nums`}
                />
              </div>
              <div className="flex flex-col gap-gutter-xs">
                {renderFieldHeader('po-number', 'Purchase order number', 'po_number')}
                <input
                  id="po-number"
                  type="text"
                  value={draft.po_number}
                  onChange={(e) => setDraft((p) => ({ ...p, po_number: e.target.value }))}
                  className={`${inputClassFor('po_number')} tabular-nums`}
                />
              </div>
              <div className="flex flex-col gap-gutter-xs">
                {renderFieldHeader('invoice-date', 'Invoice date', 'invoice_date')}
                <input
                  id="invoice-date"
                  type="text"
                  value={draft.invoice_date}
                  onChange={(e) => setDraft((p) => ({ ...p, invoice_date: e.target.value }))}
                  className={`${inputClassFor('invoice_date')} tabular-nums`}
                />
              </div>
              <div className="flex flex-col gap-gutter-xs">
                {renderFieldHeader('due-date', 'Due date', 'due_date')}
                <input
                  id="due-date"
                  type="text"
                  value={draft.due_date}
                  onChange={(e) => setDraft((p) => ({ ...p, due_date: e.target.value }))}
                  className={`${inputClassFor('due_date')} tabular-nums`}
                />
              </div>
              <div className="flex flex-col gap-gutter-xs">
                {renderFieldHeader('currency', 'Currency', 'currency')}
                <input
                  id="currency"
                  type="text"
                  value={draft.currency}
                  onChange={(e) => setDraft((p) => ({ ...p, currency: e.target.value }))}
                  className={inputClassFor('currency')}
                />
              </div>
            </div>
          </fieldset>

          <div className="border-t border-light-outline-variant" />

          <fieldset className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm">
              <legend className="font-title text-title-md text-light-on-surface">
                Line items
              </legend>
              <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                {draft.line_items.length} item{draft.line_items.length === 1 ? '' : 's'}
              </span>
            </div>

            {draft.line_items.length === 0 ? (
              <p className="font-body text-label-sm text-light-on-surface-variant">
                No line items extracted yet.
              </p>
            ) : (
              <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
                {draft.line_items.map((item, idx) => {
                  const badge = FIELD_BADGE_MAP[item.field_status] || FIELD_BADGE_MAP.extracted
                  return (
                    <div key={item.id} className="p-gutter-sm flex flex-col gap-gutter-xs">
                      <div className="flex items-center justify-between gap-gutter-sm">
                        <input
                          type="text"
                          aria-label={`Line item ${idx + 1} description`}
                          value={item.description}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              line_items: p.line_items.map((li, i) =>
                                i === idx ? { ...li, description: e.target.value } : li,
                              ),
                            }))
                          }
                          className="flex-1 min-w-0 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface focus:border-light-primary"
                        />
                        <StatusMarker tone={badge.tone} label={badge.label} compact />
                      </div>
                      <div className="grid grid-cols-3 gap-gutter-sm">
                        <div className="flex flex-col gap-gutter-xs">
                          <label
                            htmlFor={`li-${idx}-qty`}
                            className="font-label text-label-sm text-light-on-surface-variant"
                          >
                            Quantity
                          </label>
                          <input
                            id={`li-${idx}-qty`}
                            type="text"
                            value={item.quantity}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                line_items: p.line_items.map((li, i) =>
                                  i === idx ? { ...li, quantity: e.target.value } : li,
                                ),
                              }))
                            }
                            className="w-full rounded-sm bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface tabular-nums focus:border-light-primary"
                          />
                        </div>
                        <div className="flex flex-col gap-gutter-xs">
                          <label
                            htmlFor={`li-${idx}-unit`}
                            className="font-label text-label-sm text-light-on-surface-variant"
                          >
                            Unit price
                          </label>
                          <input
                            id={`li-${idx}-unit`}
                            type="text"
                            value={item.unit_price}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                line_items: p.line_items.map((li, i) =>
                                  i === idx ? { ...li, unit_price: e.target.value } : li,
                                ),
                              }))
                            }
                            className="w-full rounded-sm bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface tabular-nums focus:border-light-primary"
                          />
                        </div>
                        <div className="flex flex-col gap-gutter-xs">
                          <label
                            htmlFor={`li-${idx}-amt`}
                            className="font-label text-label-sm text-light-on-surface-variant"
                          >
                            Amount
                          </label>
                          <input
                            id={`li-${idx}-amt`}
                            type="text"
                            value={item.amount}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                line_items: p.line_items.map((li, i) =>
                                  i === idx ? { ...li, amount: e.target.value } : li,
                                ),
                              }))
                            }
                            className="w-full rounded-sm bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface tabular-nums focus:border-light-primary"
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </fieldset>

          <div className="border-t border-light-outline-variant" />

          <fieldset className="flex flex-col gap-gutter-sm">
            <legend className="font-title text-title-md text-light-on-surface pb-gutter-xs">
              Financial summary
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs min-w-0">
                {renderFieldHeader('summary-subtotal', 'Subtotal', 'subtotal')}
                <input
                  id="summary-subtotal"
                  type="text"
                  value={draft.subtotal}
                  onChange={(e) => setDraft((p) => ({ ...p, subtotal: e.target.value }))}
                  className={`${inputClassFor('subtotal')} tabular-nums`}
                />
              </div>
              <div className="flex flex-col gap-gutter-xs min-w-0">
                {renderFieldHeader('summary-tax', 'Tax', 'tax_total')}
                <input
                  id="summary-tax"
                  type="text"
                  value={draft.tax}
                  onChange={(e) => setDraft((p) => ({ ...p, tax: e.target.value }))}
                  className={`${inputClassFor('tax_total')} tabular-nums`}
                />
              </div>
              <div className="flex flex-col gap-gutter-xs min-w-0">
                {renderFieldHeader('summary-total', 'Total', 'grand_total')}
                <input
                  id="summary-total"
                  type="text"
                  value={draft.total}
                  onChange={(e) => setDraft((p) => ({ ...p, total: e.target.value }))}
                  className={`${inputClassFor('grand_total')} tabular-nums`}
                />
              </div>
            </div>
          </fieldset>
        </section>
      </div>

      <footer className="rounded-md bg-light-surface-container-highest border border-light-outline-variant px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
        <p className="font-body text-body-md text-light-on-surface-variant">
          {feedback ||
            (invoice.extracted_at
              ? `Last extracted ${formatDateTime(invoice.extracted_at)} · Original extracted values preserved separately.`
              : `Uploaded ${formatDateTime(invoice.created_at)} · Status: ${invoice.processing_status}.`)}
        </p>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            disabled={Boolean(busyAction) || isActivelyProcessing}
            onClick={() => handleSaveChanges(true)}
            className="inline-flex items-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-on-surface hover:bg-light-surface-container disabled:opacity-50 transition-colors duration-state-change ease-state-change whitespace-nowrap"
          >
            {busyAction === 'save' ? 'Saving…' : 'Save changes'}
          </button>
          <button
            type="button"
            disabled={Boolean(busyAction) || isActivelyProcessing}
            onClick={handleRunVerification}
            className="inline-flex items-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-on-surface hover:bg-light-surface-container disabled:opacity-50 transition-colors duration-state-change ease-state-change whitespace-nowrap"
          >
            {busyAction === 'verify' ? 'Verifying…' : 'Run verification'}
          </button>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => navigate(`/invoices/${invoice.id}/report`)}
            className="inline-flex items-center px-gutter-md py-gutter-sm rounded-md bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container disabled:opacity-50 transition-colors duration-state-change ease-state-change whitespace-nowrap"
          >
            View verification report
          </button>
        </div>
      </footer>
    </div>
  )
}
