import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useInvoices } from '../context/InvoiceContext'
import { InvoiceDocumentSheet } from '../components/InvoiceDocumentSheet'
import { StatusMarker } from '../components/StatusMarker'
import { buildVerificationData, formatCurrency } from '../data/mockInvoices'

const TIMELINE_TONES = {
  verified: { border: 'border-verified', text: 'text-verified' },
  error: { border: 'border-light-error', text: 'text-light-error' },
  warning: { border: 'border-warning', text: 'text-on-warning-container' },
}

export function ReportPage() {
  const { id } = useParams()
  const { getInvoice, setInvoiceDecision } = useInvoices()
  const invoice = getInvoice(id)
  const report = buildVerificationData(invoice)

  const [decisionNote, setDecisionNote] = useState('')
  const [showCompareNote, setShowCompareNote] = useState(false)

  const handleApprove = () => {
    setInvoiceDecision(invoice.id, 'approve')
    setDecisionNote(`${invoice.id} marked as clerk-verified and queued for payment.`)
  }

  const handleFlagDuplicate = () => {
    setInvoiceDecision(invoice.id, 'duplicate')
    setDecisionNote(
      `${invoice.id} flagged as duplicate of ${invoice.duplicateOf || 'prior record'} and held.`,
    )
  }

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* Workspace Header & Final Status */}
      <header className="flex flex-wrap items-start justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
              Verification report
            </h1>
            <span className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-on-surface tabular-nums whitespace-nowrap">
              {invoice.id}
            </span>
          </div>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Review the checks performed on this invoice.
          </p>
        </div>

        {/* Final Status */}
        <StatusMarker
          tone={
            invoice.status === 'verified'
              ? 'verified'
              : invoice.status === 'duplicate'
                ? 'error'
                : report.overallStatus
          }
          label={
            invoice.status === 'verified'
              ? 'Clerk verified'
              : invoice.status === 'duplicate'
                ? 'Duplicate hold active'
                : report.overallTitle
          }
          detail={`${report.overallSummary} · ${invoice.id}`}
        />
      </header>

      {/* Plain-spoken Authenticity Disclaimer Banner */}
      <div
        role="note"
        className="rounded-md bg-light-surface-container-highest border border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md flex-wrap"
      >
        <p className="font-body text-body-md text-light-on-surface-variant text-pretty max-w-3xl">
          {report.disclaimer}
        </p>
        <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
          Checked {invoice.checkedAt}
        </span>
      </div>

      {/* Verification Grid: Checks (Left 7 cols) + Evidence Panel (Right 5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md items-start min-w-0">
        {/* LEFT COLUMN: 5 Verification Sections */}
        <div className="lg:col-span-7 flex flex-col gap-gutter-md min-w-0">
          {/* 1. Arithmetic Verification */}
          <section
            aria-label="Arithmetic verification"
            className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <div className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">
                Arithmetic verification
              </h2>
              <StatusMarker
                tone={report.arithmeticStatus.includes('Passed') ? 'verified' : 'warning'}
                label={report.arithmeticStatus}
                compact
              />
            </div>

            <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
              {report.arithmeticChecks.map((check) => (
                <div
                  key={check.label}
                  className="px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm"
                >
                  <div className="flex flex-col">
                    <span className="font-label text-label-lg text-light-on-surface">
                      {check.label}
                    </span>
                    <span className="font-body text-label-sm text-light-on-surface-variant">
                      {check.detail}
                    </span>
                  </div>
                  <span
                    className={`font-body text-label-sm tabular-nums whitespace-nowrap ${
                      check.passed ? 'text-verified' : 'text-warning'
                    }`}
                  >
                    {check.value}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* 2. Duplicate Detection */}
          <section
            aria-label="Duplicate detection"
            className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <div className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">
                Duplicate detection
              </h2>
              <StatusMarker
                tone={report.duplicateDetected ? 'error' : 'verified'}
                label={report.duplicateSummary}
                compact
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 bg-light-surface-container-low border border-light-outline-variant rounded-md divide-y sm:divide-y-0 sm:divide-x divide-light-outline-variant">
              <div className="p-gutter-sm flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Compare vendor
                </span>
                <span
                  className={`font-label text-label-lg ${
                    report.duplicateComparison.vendor.flagged
                      ? 'text-light-error'
                      : 'text-verified'
                  }`}
                >
                  {report.duplicateComparison.vendor.match}
                </span>
                <span className="font-body text-label-sm text-light-on-surface-variant truncate">
                  {report.duplicateComparison.vendor.value}
                </span>
              </div>
              <div className="p-gutter-sm flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Compare invoice no.
                </span>
                <span
                  className={`font-label text-label-lg ${
                    report.duplicateComparison.invoiceNo.flagged
                      ? 'text-light-error'
                      : 'text-verified'
                  }`}
                >
                  {report.duplicateComparison.invoiceNo.match}
                </span>
                <span className="font-body text-label-sm text-light-on-surface-variant truncate tabular-nums">
                  {report.duplicateComparison.invoiceNo.value}
                </span>
              </div>
              <div className="p-gutter-sm flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Compare amount
                </span>
                <span
                  className={`font-label text-label-lg ${
                    report.duplicateComparison.amount.flagged
                      ? 'text-light-error'
                      : 'text-verified'
                  }`}
                >
                  {report.duplicateComparison.amount.match}
                </span>
                <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                  {report.duplicateComparison.amount.value}
                </span>
              </div>
            </div>

            {report.duplicateComparison.matchedSummary ? (
              <div className="rounded-md bg-light-error-container border border-light-outline-variant px-gutter-md py-gutter-sm flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between gap-gutter-md flex-wrap">
                  <div className="border-l-2 border-light-error pl-gutter-sm flex flex-col gap-gutter-xs min-w-0">
                    <span className="font-label text-label-sm text-light-on-error-container">
                      Matching previous invoice
                    </span>
                    <p className="font-body text-label-sm text-light-on-error-container tabular-nums">
                      {report.duplicateComparison.matchedSummary}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCompareNote((v) => !v)}
                    className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container whitespace-nowrap transition-colors duration-state-change ease-state-change"
                  >
                    Compare invoices
                  </button>
                </div>
                {showCompareNote ? (
                  <div className="border-t border-light-error/25 pt-gutter-xs flex flex-wrap items-center justify-between gap-gutter-sm font-body text-label-sm text-light-on-error-container">
                    <span>
                      Identical vendor ({invoice.vendorName}) and total (
                      {formatCurrency(invoice.total)}) with different invoice IDs.
                    </span>
                    {invoice.duplicateOf ? (
                      <Link
                        to={`/invoices/${invoice.duplicateOf}/review`}
                        className="underline font-label text-label-sm"
                      >
                        Open {invoice.duplicateOf}
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* 3. Required Field Verification & 4. Extraction Quality */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            <section
              aria-label="Required field verification"
              className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <h2 className="font-title text-title-md text-light-on-surface">
                  Required fields
                </h2>
                <StatusMarker tone="verified" label={report.requiredFieldsStatus} compact />
              </div>

              <ul className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
                {report.requiredFields.map((field) => (
                  <li
                    key={field.label}
                    className="px-gutter-sm py-gutter-xs flex items-center justify-between gap-gutter-xs"
                  >
                    <span className="font-body text-body-md text-light-on-surface">
                      {field.label}
                    </span>
                    <StatusMarker tone={field.status} label={field.value} compact />
                  </li>
                ))}
              </ul>
            </section>

            <section
              aria-label="Extraction quality"
              className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <h2 className="font-title text-title-md text-light-on-surface">
                  Extraction quality
                </h2>
                <StatusMarker
                  tone={report.extractionQualityStatus.includes('Needs') ? 'warning' : 'verified'}
                  label={report.extractionQualityStatus}
                  compact
                />
              </div>

              <ul className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
                {report.extractionQuality.map((item) => (
                  <li
                    key={item.label}
                    className="px-gutter-sm py-gutter-xs flex items-center justify-between gap-gutter-xs"
                  >
                    <span className="font-body text-body-md text-light-on-surface">
                      {item.label}
                    </span>
                    <span
                      className={`font-body text-label-sm whitespace-nowrap tabular-nums ${
                        item.tone === 'warning' ? 'text-warning' : 'text-verified'
                      }`}
                    >
                      {item.value}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* 5. Verification Activity Timeline */}
          <section
            aria-label="Verification activity"
            className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <div className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">
                Verification activity
              </h2>
              <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                {report.timeline.length} events
              </span>
            </div>

            <ol className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
              {report.timeline.map((event) => {
                const tone = TIMELINE_TONES[event.tone] || TIMELINE_TONES.verified
                return (
                  <li
                    key={`${event.status}-${event.time}`}
                    className={`flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm ${
                      event.highlight ? 'bg-warning-container' : ''
                    }`}
                  >
                    <div className={`border-l-2 ${tone.border} pl-gutter-sm flex flex-col`}>
                      <span className={`font-label text-label-sm ${tone.text}`}>
                        {event.status}
                      </span>
                      <span
                        className={`font-body text-body-md ${
                          event.highlight ? 'text-on-warning-container' : 'text-light-on-surface'
                        }`}
                      >
                        {event.text}
                      </span>
                    </div>
                    <span
                      className={`font-body text-label-sm tabular-nums whitespace-nowrap ${
                        event.highlight
                          ? 'text-on-warning-container'
                          : 'text-light-on-surface-variant'
                      }`}
                    >
                      {event.time}
                    </span>
                  </li>
                )
              })}
            </ol>
          </section>
        </div>

        {/* RIGHT COLUMN: Evidence Panel */}
        <aside
          aria-label="Evidence panel"
          className="lg:col-span-5 rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-md min-w-0"
        >
          <div className="flex items-start justify-between gap-gutter-sm">
            <div className="flex flex-col">
              <h2 className="font-title text-title-md text-light-on-surface">
                Document evidence
              </h2>
              <p className="font-body text-label-sm text-light-on-surface-variant">
                Compare extracted values with source scan
              </p>
            </div>
            <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap">
              {invoice.filename}
            </span>
          </div>

          {/* Source Document Excerpt */}
          <div className="rounded-md bg-light-surface-container-low p-gutter-sm">
            <InvoiceDocumentSheet
              invoice={invoice}
              excerpt
              flaggedCropNote={report.flaggedCropNote}
            />
          </div>

          {/* Side-by-Side Field Verification */}
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm text-light-on-surface-variant">
              Side-by-side field verification
            </span>
            <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
              {report.evidenceComparison.map((row) => (
                <div
                  key={row.label}
                  className="px-gutter-sm py-gutter-xs flex items-center justify-between gap-gutter-sm"
                >
                  <div className="min-w-0">
                    <div className="font-label text-label-sm text-light-on-surface-variant">
                      {row.label}
                    </div>
                    <div
                      className={`truncate tabular-nums ${
                        row.tone === 'warning'
                          ? 'font-body text-label-sm text-warning'
                          : 'font-body text-body-md text-light-on-surface'
                      }`}
                    >
                      {row.value}
                    </div>
                  </div>
                  <span
                    className={`font-label text-label-sm whitespace-nowrap tabular-nums ${
                      row.tone === 'warning' ? 'text-warning' : 'text-verified'
                    }`}
                  >
                    {row.badge}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Clerk Decision Actions */}
          <div className="pt-gutter-xs border-t border-light-outline-variant flex flex-col gap-gutter-sm">
            <p className="font-body text-label-sm text-light-on-surface-variant">
              {decisionNote ||
                'Confirm PO reference and duplicate status before approving payment.'}
            </p>
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <button
                type="button"
                onClick={handleApprove}
                className="flex-1 inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors duration-state-change ease-state-change whitespace-nowrap"
              >
                Approve &amp; verify
              </button>
              <button
                type="button"
                onClick={handleFlagDuplicate}
                className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-error hover:bg-light-error-container transition-colors duration-state-change ease-state-change whitespace-nowrap"
              >
                Flag duplicate
              </button>
            </div>
            <Link
              to={`/invoices/${invoice.id}/review`}
              className="font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface transition-colors duration-state-change ease-state-change"
            >
              Return to field review
            </Link>
          </div>
        </aside>
      </div>
    </div>
  )
}
