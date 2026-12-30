import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download, Minus, Plus, RotateCw } from 'lucide-react'
import { useInvoices } from '../context/InvoiceContext'
import { InvoiceDocumentSheet } from '../components/InvoiceDocumentSheet'
import { StatusMarker } from '../components/StatusMarker'
import { formatCurrency } from '../data/mockInvoices'

const FIELD_BADGE_MAP = {
  verified: { label: 'Verified', tone: 'verified' },
  uncertain: { label: 'Needs review', tone: 'warning' },
  corrected: { label: 'Corrected', tone: 'corrected' },
}

function buildInitialDraft(invoice) {
  return {
    vendorName: invoice.vendorName,
    vendorAddress: invoice.vendorAddress,
    vendorTaxId: invoice.vendorTaxId,
    invoiceNumber: invoice.id,
    poNumber: invoice.poNumber,
    invoiceDate: invoice.invoiceDateFull || invoice.invoiceDate,
    dueDate: invoice.dueDateFull || invoice.dueDate,
    subtotal: formatCurrency(invoice.subtotal),
    tax: formatCurrency(invoice.tax),
    total: formatCurrency(invoice.total),
    lineItems: invoice.lineItems.map((item) => ({ ...item })),
    fieldStatuses: {
      vendorName: 'verified',
      vendorAddress: 'verified',
      vendorTaxId: 'verified',
      invoiceNumber: 'verified',
      poNumber: invoice.status === 'needs_review' ? 'uncertain' : 'verified',
      invoiceDate: 'verified',
      dueDate: 'verified',
      subtotal: 'verified',
      tax: 'verified',
      total: 'verified',
      ...(invoice.fieldStatuses || {}),
    },
  }
}

export function ReviewPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { getInvoice, updateInvoice } = useInvoices()
  const invoice = getInvoice(id)

  const [zoom, setZoom] = useState(100)
  const [rotation, setRotation] = useState(0)
  const [pageIndex, setPageIndex] = useState(1)
  const [draft, setDraft] = useState(() => buildInitialDraft(invoice))
  const [feedback, setFeedback] = useState(
    `Last auto-extracted ${invoice.lastExtracted} · ${
      invoice.status === 'needs_review'
        ? 'PO reference flagged for confirmation.'
        : 'All extracted fields ready for inspection.'
    }`,
  )
  const [syncedId, setSyncedId] = useState(invoice.id)

  if (syncedId !== invoice.id) {
    setSyncedId(invoice.id)
    setDraft(buildInitialDraft(invoice))
    setZoom(100)
    setRotation(0)
    setPageIndex(1)
    setFeedback(
      `Last auto-extracted ${invoice.lastExtracted} · ${
        invoice.status === 'needs_review'
          ? 'PO reference flagged for confirmation.'
          : 'All extracted fields ready for inspection.'
      }`,
    )
  }

  const updateField = (key, value) => {
    setDraft((prev) => ({
      ...prev,
      [key]: value,
      fieldStatuses: {
        ...prev.fieldStatuses,
        [key]: 'corrected',
      },
    }))
  }

  const updateLineItem = (index, field, value) => {
    setDraft((prev) => {
      const nextItems = prev.lineItems.map((item, idx) =>
        idx === index
          ? {
              ...item,
              [field]: value,
              status: 'corrected',
              highlightField: field,
            }
          : item,
      )
      return { ...prev, lineItems: nextItems }
    })
  }

  const summaryCounts = useMemo(() => {
    const statuses = [
      ...Object.values(draft.fieldStatuses),
      ...draft.lineItems.map((li) => li.status || 'verified'),
    ]
    return {
      verified: statuses.filter((s) => s === 'verified').length,
      uncertain: statuses.filter((s) => s === 'uncertain').length,
      corrected: statuses.filter((s) => s === 'corrected').length,
    }
  }, [draft])

  const parseMoney = (raw, fallback) => {
    const num = Number(String(raw).replace(/[^0-9.-]/g, ''))
    return Number.isFinite(num) ? num : fallback
  }

  const persistChanges = () => {
    updateInvoice(invoice.id, {
      vendorName: draft.vendorName,
      vendorAddress: draft.vendorAddress,
      vendorTaxId: draft.vendorTaxId,
      poNumber: draft.poNumber,
      invoiceDateFull: draft.invoiceDate,
      dueDateFull: draft.dueDate,
      subtotal: parseMoney(draft.subtotal, invoice.subtotal),
      tax: parseMoney(draft.tax, invoice.tax),
      total: parseMoney(draft.total, invoice.total),
      lineItems: draft.lineItems,
      fieldStatuses: draft.fieldStatuses,
    })
  }

  const handleSave = () => {
    persistChanges()
    setFeedback(`Changes saved to ${invoice.id}.`)
  }

  const handleRunVerification = () => {
    persistChanges()
    setFeedback(
      `Verification checks re-run on ${invoice.id}: totals and vendor TIN checked against municipal registry.`,
    )
  }

  const handleSendForReview = () => {
    persistChanges()
    navigate(`/invoices/${invoice.id}/report`)
  }

  const handleDownloadPreview = () => {
    setFeedback(`Downloaded source metadata preview for ${invoice.filename} (demo mode).`)
  }

  const inputClassFor = (key) => {
    const st = draft.fieldStatuses[key]
    if (st === 'uncertain') {
      return 'w-full rounded-md bg-warning-container border border-warning px-gutter-sm py-gutter-xs font-body text-body-md text-on-warning-container focus:border-light-primary'
    }
    if (st === 'corrected') {
      return 'w-full rounded-md bg-light-surface-container-lowest border border-light-primary px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface focus:border-light-primary'
    }
    return 'w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface focus:border-light-primary'
  }

  const renderBadge = (status) => {
    const meta = FIELD_BADGE_MAP[status] || FIELD_BADGE_MAP.verified
    return <StatusMarker tone={meta.tone} label={meta.label} compact />
  }

  return (
    <div className="flex flex-col gap-gutter-md flex-1">
      {/* Workspace Header */}
      <header className="flex flex-wrap items-center justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-wrap items-baseline gap-gutter-md">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Invoice review
          </h1>
          <span className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-on-surface tabular-nums whitespace-nowrap">
            {invoice.id}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-lg">
          <div className="border-l-2 border-verified pl-gutter-sm flex flex-col">
            <span className="font-label text-label-sm text-verified whitespace-nowrap tabular-nums">
              Verified · {summaryCounts.verified}
            </span>
            <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap">
              Matched source document
            </span>
          </div>
          <div className="border-l-2 border-warning pl-gutter-sm flex flex-col">
            <span className="font-label text-label-sm text-warning whitespace-nowrap tabular-nums">
              Needs review · {summaryCounts.uncertain}
            </span>
            <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap">
              Low OCR confidence on PO ref
            </span>
          </div>
          <div className="border-l-2 border-light-primary pl-gutter-sm flex flex-col">
            <span className="font-label text-label-sm text-light-on-surface whitespace-nowrap tabular-nums">
              Corrected · {summaryCounts.corrected}
            </span>
            <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap">
              Edited manually by clerk
            </span>
          </div>
        </div>
      </header>

      {/* Split-Screen Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md flex-1 items-stretch min-w-0">
        {/* LEFT PANEL: Original Invoice Document Preview */}
        <section
          aria-label="Original invoice document preview"
          className="lg:col-span-6 rounded-md bg-light-surface-container-highest border border-light-outline-variant flex flex-col overflow-hidden min-w-0"
        >
          {/* PDF Viewer Controls Bar */}
          <div className="px-gutter-md py-gutter-sm bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-gutter-sm flex-wrap">
            <span className="font-body text-label-sm text-light-on-surface truncate">
              {invoice.filename}
            </span>

            <div className="flex items-center gap-gutter-xs">
              <div className="flex items-center rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-xs gap-gutter-xs">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(80, z - 10))}
                  className="w-6 h-6 rounded-sm text-light-on-surface hover:bg-light-surface-container flex items-center justify-center transition-colors duration-state-change ease-state-change"
                >
                  <Minus className="w-[13px] h-[13px]" strokeWidth={1.75} aria-hidden="true" />
                </button>
                <span className="font-body text-label-sm text-light-on-surface tabular-nums px-gutter-xs select-none">
                  {zoom}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(130, z + 10))}
                  className="w-6 h-6 rounded-sm text-light-on-surface hover:bg-light-surface-container flex items-center justify-center transition-colors duration-state-change ease-state-change"
                >
                  <Plus className="w-[13px] h-[13px]" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-center rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-xs gap-gutter-xs">
                <button
                  type="button"
                  aria-label="Previous page"
                  onClick={() => setPageIndex(1)}
                  className="w-6 h-6 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface flex items-center justify-center transition-colors duration-state-change ease-state-change"
                >
                  <ChevronLeft className="w-[13px] h-[13px]" strokeWidth={1.75} aria-hidden="true" />
                </button>
                <span className="font-body text-label-sm text-light-on-surface tabular-nums px-gutter-xs select-none">
                  {pageIndex} / 1
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  onClick={() => setPageIndex(1)}
                  className="w-6 h-6 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface flex items-center justify-center transition-colors duration-state-change ease-state-change"
                >
                  <ChevronRight className="w-[13px] h-[13px]" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                aria-label="Rotate document"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="w-8 h-8 rounded-md bg-light-surface-container-highest border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container flex items-center justify-center transition-colors duration-state-change ease-state-change"
              >
                <RotateCw className="w-[14px] h-[14px]" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Download original PDF"
                onClick={handleDownloadPreview}
                className="w-8 h-8 rounded-md bg-light-surface-container-highest border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container flex items-center justify-center transition-colors duration-state-change ease-state-change"
              >
                <Download className="w-[14px] h-[14px]" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Recessed Document Canvas */}
          <div className="flex-1 bg-light-surface-container-low p-gutter-md lg:p-gutter-lg flex items-start justify-center overflow-auto">
            <InvoiceDocumentSheet invoice={invoice} zoom={zoom} rotation={rotation} />
          </div>
        </section>

        {/* RIGHT PANEL: Extracted & Editable Invoice Data */}
        <section
          aria-label="Extracted invoice fields"
          className="lg:col-span-6 rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md min-w-0"
        >
          {/* Section 1: Vendor Information */}
          <fieldset className="flex flex-col gap-gutter-sm">
            <legend className="font-title text-title-md text-light-on-surface pb-gutter-xs">
              Vendor information
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs sm:col-span-2">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="vendor-name"
                    className="font-label text-label-sm text-light-on-surface-variant"
                  >
                    Vendor name
                  </label>
                  {renderBadge(draft.fieldStatuses.vendorName)}
                </div>
                <input
                  id="vendor-name"
                  type="text"
                  value={draft.vendorName}
                  onChange={(e) => updateField('vendorName', e.target.value)}
                  className={inputClassFor('vendorName')}
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="vendor-address"
                    className="font-label text-label-sm text-light-on-surface-variant"
                  >
                    Vendor address
                  </label>
                  {renderBadge(draft.fieldStatuses.vendorAddress)}
                </div>
                <input
                  id="vendor-address"
                  type="text"
                  value={draft.vendorAddress}
                  onChange={(e) => updateField('vendorAddress', e.target.value)}
                  className={inputClassFor('vendorAddress')}
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="vendor-tax-id"
                    className="font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                  >
                    Tax ID (TIN)
                  </label>
                  {renderBadge(draft.fieldStatuses.vendorTaxId)}
                </div>
                <input
                  id="vendor-tax-id"
                  type="text"
                  value={draft.vendorTaxId}
                  onChange={(e) => updateField('vendorTaxId', e.target.value)}
                  className={`${inputClassFor('vendorTaxId')} tabular-nums`}
                />
              </div>
            </div>
          </fieldset>

          <div className="border-t border-light-outline-variant" />

          {/* Section 2: Invoice Details */}
          <fieldset className="flex flex-col gap-gutter-sm">
            <legend className="font-title text-title-md text-light-on-surface pb-gutter-xs">
              Invoice details
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm items-end">
              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="invoice-number"
                    className="font-label text-label-sm text-light-on-surface-variant"
                  >
                    Invoice number
                  </label>
                  {renderBadge(draft.fieldStatuses.invoiceNumber)}
                </div>
                <input
                  id="invoice-number"
                  type="text"
                  value={draft.invoiceNumber}
                  onChange={(e) => updateField('invoiceNumber', e.target.value)}
                  className={`${inputClassFor('invoiceNumber')} tabular-nums`}
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="po-number"
                    className="font-label text-label-sm text-light-on-surface-variant"
                  >
                    Purchase order number
                  </label>
                  {renderBadge(draft.fieldStatuses.poNumber)}
                </div>
                <input
                  id="po-number"
                  type="text"
                  value={draft.poNumber}
                  onChange={(e) => updateField('poNumber', e.target.value)}
                  className={`${inputClassFor('poNumber')} tabular-nums`}
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="invoice-date"
                    className="font-label text-label-sm text-light-on-surface-variant"
                  >
                    Invoice date
                  </label>
                  {renderBadge(draft.fieldStatuses.invoiceDate)}
                </div>
                <input
                  id="invoice-date"
                  type="text"
                  value={draft.invoiceDate}
                  onChange={(e) => updateField('invoiceDate', e.target.value)}
                  className={`${inputClassFor('invoiceDate')} tabular-nums`}
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="due-date"
                    className="font-label text-label-sm text-light-on-surface-variant"
                  >
                    Due date
                  </label>
                  {renderBadge(draft.fieldStatuses.dueDate)}
                </div>
                <input
                  id="due-date"
                  type="text"
                  value={draft.dueDate}
                  onChange={(e) => updateField('dueDate', e.target.value)}
                  className={`${inputClassFor('dueDate')} tabular-nums`}
                />
              </div>
            </div>
          </fieldset>

          <div className="border-t border-light-outline-variant" />

          {/* Section 3: Line Items */}
          <fieldset className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm">
              <legend className="font-title text-title-md text-light-on-surface">
                Line items
              </legend>
              <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                {draft.lineItems.length} item{draft.lineItems.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
              {draft.lineItems.map((item, idx) => {
                const isCorrected = item.status === 'corrected'
                return (
                  <div
                    key={item.id}
                    className={`p-gutter-sm flex flex-col gap-gutter-xs ${
                      isCorrected ? 'bg-light-surface-container' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <input
                        type="text"
                        aria-label={`Line item ${idx + 1} description`}
                        value={item.description}
                        onChange={(e) => updateLineItem(idx, 'description', e.target.value)}
                        className="flex-1 min-w-0 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface focus:border-light-primary"
                      />
                      {renderBadge(item.status || 'verified')}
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
                          value={item.qty}
                          onChange={(e) => updateLineItem(idx, 'qty', e.target.value)}
                          className={`w-full rounded-sm bg-light-surface-container-lowest px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface tabular-nums focus:border-light-primary border ${
                            item.highlightField === 'qty' && isCorrected
                              ? 'border-light-primary'
                              : 'border-light-outline-variant'
                          }`}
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
                          value={item.unitPrice}
                          onChange={(e) => updateLineItem(idx, 'unitPrice', e.target.value)}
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
                          onChange={(e) => updateLineItem(idx, 'amount', e.target.value)}
                          className="w-full rounded-sm bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface tabular-nums focus:border-light-primary"
                        />
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </fieldset>

          <div className="border-t border-light-outline-variant" />

          {/* Section 4: Financial Summary */}
          <fieldset className="flex flex-col gap-gutter-sm">
            <legend className="font-title text-title-md text-light-on-surface pb-gutter-xs">
              Financial summary
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs min-w-0">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="summary-subtotal"
                    className="font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                  >
                    Subtotal
                  </label>
                  {renderBadge(draft.fieldStatuses.subtotal)}
                </div>
                <input
                  id="summary-subtotal"
                  type="text"
                  value={draft.subtotal}
                  onChange={(e) => updateField('subtotal', e.target.value)}
                  className={`${inputClassFor('subtotal')} tabular-nums`}
                />
              </div>

              <div className="flex flex-col gap-gutter-xs min-w-0">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="summary-tax"
                    className="font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                  >
                    Tax
                  </label>
                  {renderBadge(draft.fieldStatuses.tax)}
                </div>
                <input
                  id="summary-tax"
                  type="text"
                  value={draft.tax}
                  onChange={(e) => updateField('tax', e.target.value)}
                  className={`${inputClassFor('tax')} tabular-nums`}
                />
              </div>

              <div className="flex flex-col gap-gutter-xs min-w-0">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <label
                    htmlFor="summary-total"
                    className="font-label text-label-sm text-light-on-surface whitespace-nowrap"
                  >
                    Total
                  </label>
                  {renderBadge(draft.fieldStatuses.total)}
                </div>
                <input
                  id="summary-total"
                  type="text"
                  value={draft.total}
                  onChange={(e) => updateField('total', e.target.value)}
                  className={`${inputClassFor('total')} tabular-nums`}
                />
              </div>
            </div>
          </fieldset>
        </section>
      </div>

      {/* Bottom Action Bar */}
      <footer className="rounded-md bg-light-surface-container-highest border border-light-outline-variant px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
        <p className="font-body text-body-md text-light-on-surface-variant">{feedback}</p>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-on-surface hover:bg-light-surface-container transition-colors duration-state-change ease-state-change whitespace-nowrap"
          >
            Save changes
          </button>
          <button
            type="button"
            onClick={handleRunVerification}
            className="inline-flex items-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-on-surface hover:bg-light-surface-container transition-colors duration-state-change ease-state-change whitespace-nowrap"
          >
            Run verification
          </button>
          <button
            type="button"
            onClick={handleSendForReview}
            className="inline-flex items-center px-gutter-md py-gutter-sm rounded-md bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors duration-state-change ease-state-change whitespace-nowrap"
          >
            Send for human review
          </button>
        </div>
      </footer>
    </div>
  )
}
