import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  getInvoice,
  getInvoiceFileUrl,
  getInvoicePageUrl,
  submitDecision,
  verifyInvoice,
} from '../api/client'
import { useInvoices } from '../context/InvoiceContext'
import { StatusMarker } from '../components/StatusMarker'
import {
  displayEffectiveCurrency,
  displayEffectiveTotal,
  displayInvoiceNumber,
  displayVendorName,
  formatDateTime,
  formatMoney,
  getInvoiceDisplayStatus,
} from '../utils/invoiceDisplay'

const CHECK_TONE = {
  PASS: 'verified',
  FAIL: 'error',
  NOT_APPLICABLE: 'pending',
}

const EVENT_TONE = {
  received: 'verified',
  extracted: 'verified',
  arithmetic: 'verified',
  edited: 'corrected',
  approved: 'verified',
  flagged_duplicate: 'error',
  rejected: 'error',
  failed: 'error',
  needs_review: 'warning',
}

export function ReportPage() {
  const { id } = useParams()
  const { refresh } = useInvoices()

  const [invoice, setInvoice] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [decisionNote, setDecisionNote] = useState('')
  const [reviewerReason, setReviewerReason] = useState('')
  const [busy, setBusy] = useState('')
  const [previewError, setPreviewError] = useState(false)
  const [prevId, setPrevId] = useState(id)

  if (id !== prevId) {
    setPrevId(id)
    setInvoice(null)
    setLoading(true)
    setLoadError('')
    setActionError('')
    setDecisionNote('')
    setReviewerReason('')
    setBusy('')
    setPreviewError(false)
  }

  useEffect(() => {
    let active = true
    getInvoice(id)
      .then((data) => {
        if (!active) return
        setInvoice(data)
        setPreviewError(false)
        setLoadError('')
      })
      .catch((err) => {
        if (!active) return
        setLoadError(err?.message || `Unable to load verification report for invoice #${id}.`)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [id])

  const handleRunVerify = async () => {
    if (busy || !invoice) return
    setActionError('')
    setDecisionNote('')
    setBusy('verify')
    try {
      const report = await verifyInvoice(invoice.id)
      const updated = await getInvoice(invoice.id)
      setInvoice(updated)
      await refresh()
      setDecisionNote(
        `Verification completed: ${report.overall_status} (${report.checks_passed} passed, ${report.checks_failed} failed).`,
      )
    } catch (err) {
      setActionError(err?.message || 'Verification failed.')
    } finally {
      setBusy('')
    }
  }

  const handleDecision = async (decision) => {
    if (busy || !invoice) return
    setActionError('')
    setDecisionNote('')
    setBusy(decision)
    try {
      const updated = await submitDecision(invoice.id, {
        decision,
        reviewer: 'clerk',
        reason: reviewerReason.trim() || undefined,
        duplicate_of_id:
          decision === 'flag_duplicate' ? invoice.duplicate_of_id || undefined : undefined,
      })
      setInvoice(updated)
      setReviewerReason('')
      await refresh()
      setDecisionNote(
        `Decision recorded: ${decision.replaceAll('_', ' ')} (review status: ${updated.review_status.replaceAll('_', ' ')}).`,
      )
    } catch (err) {
      setActionError(err?.message || 'Unable to record decision.')
    } finally {
      setBusy('')
    }
  }

  if (loading) {
    return (
      <div className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-xl text-center font-body text-body-md text-light-on-surface-variant">
        Loading verification report…
      </div>
    )
  }

  if (loadError || !invoice) {
    return (
      <div className="flex flex-col gap-gutter-md">
        <div
          role="alert"
          className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-md rounded-sm font-body text-body-md text-light-on-error-container"
        >
          {loadError || `Invoice #${id} not found.`}
        </div>
        <Link to="/invoices" className="font-label text-label-lg text-light-primary hover:underline">
          Back to invoice records
        </Link>
      </div>
    )
  }

  const checks = invoice.verification_checks || []
  const events = invoice.verification_events || []
  const arithmetic = checks.filter((c) => c.category === 'arithmetic')
  const required = checks.filter((c) => c.category === 'required_fields')
  const dateCurrency = checks.filter((c) => c.category === 'date_currency')
  const duplicateChecks = checks.filter((c) => c.category === 'duplicate')
  const quality = checks.filter((c) => c.category === 'extraction_quality')

  const vMeta = getInvoiceDisplayStatus(invoice)
  const previewSrc =
    (invoice.rendered_pages || []).length > 0
      ? getInvoicePageUrl(invoice.id, 1)
      : getInvoiceFileUrl(invoice.id)
  const approveBlockedReason =
    invoice.review_status === 'approved'
      ? 'Already approved.'
      : invoice.processing_status === 'failed'
        ? 'Extraction or processing failed.'
        : invoice.processing_status === 'uploaded'
          ? 'Run Gemini extraction before approval.'
          : invoice.verification_status === 'duplicate'
            ? 'Flagged as duplicate. Mark as needs review to reconsider.'
            : ''

  const renderCheckList = (list, emptyText) => {
    if (!list.length) {
      return (
        <p className="px-gutter-md py-gutter-sm font-body text-label-sm text-light-on-surface-variant">
          {emptyText}
        </p>
      )
    }
    return list.map((chk) => (
      <div
        key={chk.id}
        className="px-gutter-md py-gutter-sm flex items-start justify-between gap-gutter-sm"
      >
        <div className="flex flex-col min-w-0">
          <span className="font-label text-label-lg text-light-on-surface">
            {chk.check_name.replaceAll('_', ' ')}
          </span>
          <span className="font-body text-label-sm text-light-on-surface-variant">
            {chk.summary}
          </span>
          {chk.status === 'FAIL' && (chk.expected_value || chk.actual_value) ? (
            <span className="font-body text-label-sm text-light-error tabular-nums mt-0.5">
              Expected: {chk.expected_value || '—'} · Actual: {chk.actual_value || '—'}
            </span>
          ) : null}
        </div>
        <StatusMarker
          tone={CHECK_TONE[chk.status] || 'pending'}
          label={chk.status}
          compact
        />
      </div>
    ))
  }

  return (
    <div className="flex flex-col gap-gutter-md">
      <header className="flex flex-wrap items-start justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
              Verification report
            </h1>
            <span className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-on-surface tabular-nums whitespace-nowrap">
              {displayInvoiceNumber(invoice)}
            </span>
          </div>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Deterministic verification checks and human review audit log.
          </p>
        </div>

        <StatusMarker
          tone={vMeta.tone}
          label={vMeta.label}
          detail={`Review: ${invoice.review_status.replaceAll('_', ' ')} · ${displayVendorName(invoice)}`}
        />
      </header>

      <div
        role="note"
        className="rounded-md bg-light-surface-container-highest border border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md flex-wrap"
      >
        <p className="font-body text-body-md text-light-on-surface-variant text-pretty max-w-3xl">
          Automated checks verify internal arithmetic, required fields, date/currency consistency,
          and duplicates only. Human review is mandatory and this system never initiates payments.
        </p>
        <div className="flex items-center gap-gutter-sm">
          <span className="font-body text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
            {invoice.verified_at
              ? `Checked ${formatDateTime(invoice.verified_at)}`
              : 'Not verified yet'}
          </span>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={handleRunVerify}
            className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-highest disabled:opacity-50 whitespace-nowrap"
          >
            {busy === 'verify' ? 'Running…' : 'Run verification'}
          </button>
        </div>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-sm rounded-sm font-body text-body-md text-light-on-error-container"
        >
          {actionError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md items-start min-w-0">
        <div className="lg:col-span-7 flex flex-col gap-gutter-md min-w-0">
          {/* 1. Arithmetic Verification */}
          <section
            aria-label="Arithmetic verification"
            className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <h2 className="font-title text-title-md text-light-on-surface">
              Arithmetic verification
            </h2>
            <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
              {renderCheckList(arithmetic, 'Run verification to evaluate arithmetic checks.')}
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
              {invoice.duplicate_of_id ? (
                <Link
                  to={`/invoices/${invoice.duplicate_of_id}/review`}
                  className="font-label text-label-sm text-light-error hover:underline"
                >
                  Open matched invoice #{invoice.duplicate_of_id}
                </Link>
              ) : null}
            </div>
            <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
              {renderCheckList(duplicateChecks, 'Run verification to check for duplicates.')}
            </div>
          </section>

          {/* 3. Required Fields & Date/Currency */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            <section
              aria-label="Required field verification"
              className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
            >
              <h2 className="font-title text-title-md text-light-on-surface">Required fields</h2>
              <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
                {renderCheckList(required, 'No required-field checks recorded yet.')}
              </div>
            </section>

            <section
              aria-label="Date and currency checks"
              className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
            >
              <h2 className="font-title text-title-md text-light-on-surface">
                Date &amp; currency
              </h2>
              <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
                {renderCheckList(dateCurrency, 'No date/currency checks recorded yet.')}
              </div>
            </section>
          </div>

          {/* 4. Extraction Quality */}
          <section
            aria-label="Extraction quality"
            className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <h2 className="font-title text-title-md text-light-on-surface">Extraction quality</h2>
            <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
              {renderCheckList(quality, 'No extraction quality checks recorded yet.')}
            </div>
          </section>

          {/* 5. Audit History Timeline */}
          <section
            aria-label="Verification activity"
            className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
          >
            <div className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">Audit history</h2>
              <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                {events.length} event{events.length === 1 ? '' : 's'}
              </span>
            </div>

            {events.length === 0 ? (
              <p className="font-body text-label-sm text-light-on-surface-variant">
                No events recorded yet.
              </p>
            ) : (
              <ol className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
                {events.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm"
                  >
                    <StatusMarker
                      tone={EVENT_TONE[ev.event_type] || 'pending'}
                      label={`${ev.status_label} · ${ev.actor}`}
                      detail={ev.message}
                    />
                    <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums whitespace-nowrap">
                      {formatDateTime(ev.created_at)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN: Document Evidence & Clerk Decision */}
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
                Rendered source document preview
              </p>
            </div>
            <span className="font-body text-label-sm text-light-on-surface-variant truncate max-w-44">
              {invoice.original_filename}
            </span>
          </div>

          <div className="rounded-md bg-light-surface-container-low p-gutter-sm max-h-72 overflow-auto flex items-start justify-center">
            {previewError ? (
              <div className="w-full py-gutter-md text-center flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface">
                  Preview unavailable
                </span>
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
                alt={`${invoice.original_filename} preview`}
                onError={() => setPreviewError(true)}
                className="w-full rounded-sm bg-light-surface-container-lowest border border-light-outline-variant document-sheet"
              />
            )}
          </div>

          <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant">
            <div className="px-gutter-sm py-gutter-xs flex items-center justify-between gap-gutter-sm">
              <span className="font-label text-label-sm text-light-on-surface-variant">Vendor</span>
              <span className="font-body text-body-md text-light-on-surface truncate">
                {displayVendorName(invoice)}
              </span>
            </div>
            <div className="px-gutter-sm py-gutter-xs flex items-center justify-between gap-gutter-sm">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Grand total
              </span>
              <span className="font-body text-body-md text-light-on-surface tabular-nums">
                {formatMoney(displayEffectiveTotal(invoice), displayEffectiveCurrency(invoice))}
              </span>
            </div>
          </div>

          <div className="pt-gutter-xs border-t border-light-outline-variant flex flex-col gap-gutter-sm">
            <label
              htmlFor="decision-reason"
              className="font-label text-label-sm text-light-on-surface-variant"
            >
              Reviewer note / reason (required to acknowledge a possible duplicate)
            </label>
            <textarea
              id="decision-reason"
              rows={2}
              value={reviewerReason}
              onChange={(e) => setReviewerReason(e.target.value)}
              placeholder="Document your verification note..."
              className="w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant px-gutter-sm py-gutter-xs font-body text-body-md text-light-on-surface focus:border-light-primary"
            />

            {decisionNote ? (
              <p
                role="status"
                className="font-body text-label-sm text-verified"
              >
                {decisionNote}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-gutter-sm">
              <button
                type="button"
                disabled={Boolean(busy) || Boolean(approveBlockedReason)}
                title={approveBlockedReason || undefined}
                onClick={() => handleDecision('approve')}
                className="flex-1 inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container disabled:opacity-50 whitespace-nowrap"
              >
                {busy === 'approve' ? 'Approving…' : 'Approve & verify'}
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => handleDecision('flag_duplicate')}
                className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-lg text-light-error hover:bg-light-error-container disabled:opacity-50 whitespace-nowrap"
              >
                {busy === 'flag_duplicate' ? 'Flagging…' : 'Flag duplicate'}
              </button>
            </div>

            {approveBlockedReason ? (
              <p className="font-body text-label-sm text-light-on-surface-variant">
                Approval unavailable: {approveBlockedReason}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-md">
                <button
                  type="button"
                  disabled={Boolean(busy) || invoice.review_status === 'rejected'}
                  onClick={() => handleDecision('reject')}
                  className="font-label text-label-sm text-light-error hover:underline disabled:opacity-50"
                >
                  Reject invoice
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => handleDecision('needs_review')}
                  className="font-label text-label-sm text-warning hover:underline disabled:opacity-50"
                >
                  Needs review
                </button>
              </div>
              <Link
                to={`/invoices/${invoice.id}/review`}
                className="font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
              >
                Return to field review
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
