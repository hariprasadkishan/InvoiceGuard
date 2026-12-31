import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useInvoices } from '../context/InvoiceContext'
import { StatusMarker } from '../components/StatusMarker'
import {
  displayEffectiveCurrency,
  displayEffectivePo,
  displayEffectiveTotal,
  displayInvoiceNumber,
  displayVendorName,
  escapeCsvCell,
  fileTypeLabel,
  formatFileSize,
  formatMoney,
  formatPageCount,
  formatShortTime,
  getInvoiceDisplayStatus,
  isStaleProcessing,
} from '../utils/invoiceDisplay'

export function OverviewPage() {
  const navigate = useNavigate()
  const { invoices, counts, loading, backendOnline, refresh } = useInvoices()
  const [activeTab, setActiveTab] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [exportNotice, setExportNotice] = useState('')

  const recentInvoices = useMemo(() => invoices.slice(0, 12), [invoices])

  const tabCounts = useMemo(() => {
    const attention = recentInvoices.filter((inv) => inv.verification_status !== 'verified').length
    const verified = recentInvoices.filter((inv) => inv.verification_status === 'verified').length
    return {
      all: recentInvoices.length,
      attention,
      verified,
    }
  }, [recentInvoices])

  const visibleInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return recentInvoices.filter((inv) => {
      const matchesTab =
        activeTab === 'all' ||
        (activeTab === 'attention' && inv.verification_status !== 'verified') ||
        (activeTab === 'verified' && inv.verification_status === 'verified')
      const matchesSearch =
        !q ||
        String(inv.id).includes(q) ||
        displayInvoiceNumber(inv).toLowerCase().includes(q) ||
        displayVendorName(inv).toLowerCase().includes(q) ||
        displayEffectivePo(inv).toLowerCase().includes(q) ||
        (inv.original_filename || '').toLowerCase().includes(q)
      return matchesTab && matchesSearch
    })
  }, [recentInvoices, activeTab, searchQuery])

  const attentionList = useMemo(
    () =>
      invoices
        .filter(
          (inv) =>
            inv.verification_status === 'needs_review' ||
            inv.processing_status === 'failed' ||
            inv.processing_status === 'uploaded' ||
            isStaleProcessing(inv),
        )
        .slice(0, 3),
    [invoices],
  )

  const awaitingBreakdown = useMemo(() => {
    const parts = []
    if (counts.failed > 0) parts.push(`${counts.failed} failed`)
    if (counts.uploadedCount > 0) parts.push(`${counts.uploadedCount} uploaded`)
    if (counts.processingCount > 0) parts.push(`${counts.processingCount} processing`)
    if (counts.needsReviewStrict > 0) parts.push(`${counts.needsReviewStrict} needs review`)
    return parts.length > 0
      ? parts.join(' · ')
      : 'Pending extraction, checks, or clerk decision.'
  }, [counts])

  const attentionCount =
    counts.needsReviewStrict + counts.failed + counts.uploadedCount + counts.processingCount

  const duplicateList = useMemo(
    () =>
      invoices
        .filter((inv) => inv.verification_status === 'duplicate' || inv.duplicate_of_id !== null)
        .slice(0, 3),
    [invoices],
  )

  const recentUpdates = useMemo(() => invoices.slice(0, 3), [invoices])

  const handleExportBatch = () => {
    if (!invoices.length) {
      setExportNotice('No invoices available to export.')
      window.setTimeout(() => setExportNotice(''), 3000)
      return
    }
    const header = [
      'DB ID',
      'Invoice Number',
      'Vendor',
      'PO Reference',
      'Currency',
      'Amount',
      'Processing Status',
      'Verification Status',
      'Review Status',
    ]
    const rows = invoices.map((inv) => [
      escapeCsvCell(inv.id),
      escapeCsvCell(displayInvoiceNumber(inv)),
      escapeCsvCell(displayVendorName(inv)),
      escapeCsvCell(displayEffectivePo(inv)),
      escapeCsvCell(displayEffectiveCurrency(inv)),
      escapeCsvCell(displayEffectiveTotal(inv) ?? ''),
      escapeCsvCell(inv.processing_status),
      escapeCsvCell(inv.verification_status),
      escapeCsvCell(inv.review_status),
    ])
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'invoiceguard_records.csv'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setExportNotice(`Exported ${invoices.length} invoice${invoices.length === 1 ? '' : 's'} to CSV.`)
    window.setTimeout(() => setExportNotice(''), 3000)
  }

  const tabs = [
    { key: 'all', label: `All recent (${tabCounts.all})` },
    { key: 'attention', label: `Attention required (${tabCounts.attention})` },
    { key: 'verified', label: `Verified (${tabCounts.verified})` },
  ]

  const getRowAction = (inv) => {
    if (inv.verification_status === 'duplicate') {
      return { label: 'Compare', to: `/invoices/${inv.id}/report` }
    }
    if (inv.verification_status === 'verified') {
      return { label: 'Inspect', to: `/invoices/${inv.id}/report` }
    }
    return { label: 'Review', to: `/invoices/${inv.id}/review` }
  }

  return (
    <>
      {/* Workspace Header */}
      <header className="flex flex-wrap items-center justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Good morning, Accounts Team
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Your invoice operations at a glance.
            {exportNotice ? (
              <span className="ml-gutter-sm font-label text-label-sm text-verified">
                · {exportNotice}
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container disabled:opacity-50 transition-colors duration-state-change ease-state-change"
          >
            <span className="font-label text-label-lg">{loading ? 'Syncing…' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportBatch}
            className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container transition-colors duration-state-change ease-state-change"
          >
            <span className="font-label text-label-lg">Export batch</span>
          </button>
          <Link
            to="/upload"
            className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change ease-state-change"
          >
            <span className="font-label text-label-lg">Upload invoice</span>
          </Link>
        </div>
      </header>

      {/* Summary Metric Grid */}
      <section
        aria-label="Invoice processing metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-light-surface-container-highest border border-light-outline-variant rounded-md divide-y sm:divide-y-0 sm:divide-x divide-light-outline-variant"
      >
        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-label text-label-lg text-light-on-surface-variant">
              Total invoices processed
            </h2>
            <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
              {counts.hasMixedCurrencies
                ? 'Mixed currencies'
                : counts.totalAmount > 0
                  ? formatMoney(counts.totalAmount, counts.totalCurrency)
                  : '—'}
            </span>
          </div>
          <p className="font-display text-display-lg text-light-on-surface tabular-nums">
            {backendOnline === false ? '—' : counts.totalProcessed}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            Stored in SQLite verification database.
          </p>
        </article>

        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-label text-label-lg text-light-on-surface-variant">
              Awaiting review
            </h2>
            <span className="font-label text-label-sm text-warning tabular-nums">
              {counts.awaitingReviewPct}
            </span>
          </div>
          <p className="font-display text-display-lg text-light-on-surface tabular-nums">
            {backendOnline === false ? '—' : counts.awaitingReview}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            {awaitingBreakdown}
          </p>
        </article>

        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-label text-label-lg text-light-on-surface-variant">
              Potential duplicates
            </h2>
            <span className="font-label text-label-sm text-light-error tabular-nums">
              {counts.hasMixedDuplicateCurrencies
                ? 'Mixed currencies'
                : counts.duplicateAmount > 0
                  ? formatMoney(counts.duplicateAmount, counts.duplicateCurrency)
                  : '—'}
            </span>
          </div>
          <p className="font-display text-display-lg text-light-on-surface tabular-nums">
            {backendOnline === false ? '—' : counts.duplicates}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            Held pending side-by-side match comparison.
          </p>
        </article>

        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-label text-label-lg text-light-on-surface-variant">
              Verification completed
            </h2>
            <span className="font-label text-label-sm text-verified tabular-nums">
              {counts.verifiedPct}
            </span>
          </div>
          <p className="font-display text-display-lg text-light-on-surface tabular-nums">
            {backendOnline === false ? '—' : counts.verified}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            {counts.verified === 0 && counts.failed > 0
              ? `No invoices verified yet (${counts.failed} failed extraction).`
              : 'Passed all deterministic verification checks.'}
          </p>
        </article>
      </section>

      {/* Recent Invoice Activity Table */}
      <section
        aria-label="Recent invoice activity"
        className="bg-light-surface-container-highest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-gutter-md">
          <h2 className="font-headline text-headline-md text-light-on-surface">
            Recent invoice activity
          </h2>
          <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            {backendOnline ? 'Connected to FastAPI backend' : 'Waiting for backend connection'}
          </span>
        </div>

        <div className="w-full flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-light-outline-variant">
            <div role="tablist" aria-label="Invoice queue views" className="flex items-center gap-gutter-lg">
              {tabs.map((tab) => {
                const selected = activeTab === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.key)}
                    className={`pb-gutter-sm border-b-2 font-label text-label-lg transition-colors duration-state-change ease-state-change ${
                      selected
                        ? 'border-light-primary text-light-on-surface'
                        : 'border-transparent text-light-on-surface-variant hover:text-light-on-surface'
                    }`}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className="relative flex items-center w-full max-w-md rounded-md bg-light-surface-container border border-light-outline-variant px-gutter-sm py-gutter-xs focus-within:border-light-primary focus-within:bg-light-surface-container-highest transition-colors duration-state-change ease-state-change"
            >
              <Search
                className="w-[15px] h-[15px] text-light-on-surface-variant mr-gutter-sm shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search invoices"
                placeholder="Search invoice ID, supplier, or PO..."
                className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant"
              />
            </form>

            <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
              Showing {visibleInvoices.length} of {recentInvoices.length} invoices
            </span>
          </div>

          <div className="w-full overflow-x-auto border border-light-outline-variant rounded-md">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant bg-light-surface-container">
                  <th
                    scope="col"
                    className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                  >
                    Invoice ID
                  </th>
                  <th
                    scope="col"
                    className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                  >
                    Supplier &amp; file
                  </th>
                  <th
                    scope="col"
                    className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant"
                  >
                    PO reference
                  </th>
                  <th
                    scope="col"
                    className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right whitespace-nowrap"
                  >
                    Amount
                  </th>
                  <th
                    scope="col"
                    className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                  >
                    Status
                  </th>
                  <th
                    scope="col"
                    className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right whitespace-nowrap"
                  >
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {loading && invoices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-gutter-md py-gutter-xl text-center font-body text-body-md text-light-on-surface-variant"
                    >
                      Loading invoices from backend…
                    </td>
                  </tr>
                ) : visibleInvoices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-gutter-md py-gutter-xl text-center font-body text-body-md text-light-on-surface-variant"
                    >
                      {invoices.length === 0
                        ? 'No invoices uploaded yet. Upload your first PDF or image to begin verification.'
                        : 'No invoices match the current filter.'}
                    </td>
                  </tr>
                ) : (
                  visibleInvoices.map((inv) => {
                    const action = getRowAction(inv)
                    const statusMeta = getInvoiceDisplayStatus(inv)

                    return (
                      <tr
                        key={inv.id}
                        onClick={() => navigate(action.to)}
                        className="hover:bg-light-surface-container transition-colors duration-state-change ease-state-change cursor-pointer"
                      >
                        <td className="px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface tabular-nums whitespace-nowrap">
                          {displayInvoiceNumber(inv)}
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <div className="font-label text-label-lg text-light-on-surface">
                            {displayVendorName(inv)}
                          </div>
                          <div className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                            {inv.original_filename} · {fileTypeLabel(inv.mime_type, inv.original_filename)} ·{' '}
                            {formatFileSize(inv.file_size_bytes)} · {formatPageCount(inv.page_count)}
                          </div>
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface-variant tabular-nums whitespace-nowrap">
                          {displayEffectivePo(inv)}
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface text-right tabular-nums whitespace-nowrap">
                          {formatMoney(displayEffectiveTotal(inv), displayEffectiveCurrency(inv))}
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <StatusMarker
                            tone={statusMeta.tone}
                            label={statusMeta.label}
                            detail={statusMeta.detail}
                          />
                        </td>
                        <td
                          className="px-gutter-md py-gutter-sm text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link
                            to={action.to}
                            className="inline-flex items-center justify-center px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-highest transition-colors duration-state-change ease-state-change whitespace-nowrap"
                          >
                            {action.label}
                          </Link>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Lower Operational Panels */}
      <section
        aria-label="Operational highlights"
        className="grid grid-cols-1 lg:grid-cols-3 bg-light-surface-container-highest border border-light-outline-variant rounded-md divide-y lg:divide-y-0 lg:divide-x divide-light-outline-variant"
      >
        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-md">
            <header className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">
                Invoices requiring attention
              </h2>
              <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                {attentionCount}
              </span>
            </header>
            {attentionList.length === 0 ? (
              <p className="font-body text-body-md text-light-on-surface-variant py-gutter-sm">
                No invoices currently flagged for review.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-light-outline-variant">
                {attentionList.map((inv) => {
                  const statusMeta = getInvoiceDisplayStatus(inv)
                  const accentClass =
                    statusMeta.tone === 'error'
                      ? 'border-light-error text-light-error'
                      : statusMeta.tone === 'warning'
                        ? 'border-warning text-warning'
                        : 'border-light-outline text-light-on-surface-variant'
                  const [borderClass, textClass] = accentClass.split(' ')
                  return (
                    <li key={inv.id} className="py-gutter-sm">
                      <Link to={`/invoices/${inv.id}/review`} className="block">
                        <div className={`border-l-2 ${borderClass} pl-gutter-sm flex flex-col gap-gutter-xs`}>
                          <div className="flex items-center justify-between gap-gutter-sm">
                            <span className={`font-label text-label-sm ${textClass}`}>
                              {statusMeta.label}
                            </span>
                            <span className="font-body text-label-sm text-light-on-surface tabular-nums">
                              {displayInvoiceNumber(inv)}
                            </span>
                          </div>
                          <p className="font-body text-body-md text-light-on-surface-variant truncate">
                            {displayVendorName(inv)}
                          </p>
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          <footer className="pt-gutter-sm border-t border-light-outline-variant">
            <Link
              to="/invoices?status=needs_review"
              className="font-label text-label-lg text-light-on-surface hover:text-light-primary transition-colors duration-state-change ease-state-change"
            >
              Open review queue
            </Link>
          </footer>
        </article>

        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-md">
            <header className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">
                Verification activity timeline
              </h2>
              <span className="font-body text-label-sm text-light-on-surface-variant">Recent</span>
            </header>
            {recentUpdates.length === 0 ? (
              <p className="font-body text-body-md text-light-on-surface-variant py-gutter-sm">
                Activity will appear here after uploading invoices.
              </p>
            ) : (
              <ol className="flex flex-col divide-y divide-light-outline-variant">
                {recentUpdates.map((inv) => (
                  <li key={inv.id} className="py-gutter-sm flex items-start gap-gutter-sm">
                    <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums shrink-0 pt-[2px]">
                      {formatShortTime(inv.updated_at || inv.created_at)}
                    </span>
                    <div className="min-w-0">
                      <p className="font-body text-body-md text-light-on-surface truncate">
                        {displayInvoiceNumber(inv)} · {getInvoiceDisplayStatus(inv).label}
                      </p>
                      <p className="font-body text-label-sm text-light-on-surface-variant truncate">
                        {displayVendorName(inv)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <footer className="pt-gutter-sm border-t border-light-outline-variant">
            <Link
              to="/activity"
              className="font-label text-label-lg text-light-on-surface hover:text-light-primary transition-colors duration-state-change ease-state-change"
            >
              View full history
            </Link>
          </footer>
        </article>

        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-md">
            <header className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">
                Recent duplicate alerts
              </h2>
              <span className="font-label text-label-sm text-light-error tabular-nums">
                {counts.duplicates} held
              </span>
            </header>
            {duplicateList.length === 0 ? (
              <p className="font-body text-body-md text-light-on-surface-variant py-gutter-sm">
                No duplicate alerts detected.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-light-outline-variant">
                {duplicateList.map((inv) => (
                  <li key={inv.id} className="py-gutter-sm">
                    <Link to={`/invoices/${inv.id}/report`} className="block">
                      <div className="border-l-2 border-light-error pl-gutter-sm flex flex-col gap-gutter-xs">
                        <div className="flex items-center justify-between gap-gutter-sm">
                          <span className="font-label text-label-sm text-light-error">
                            Duplicate detected
                          </span>
                          <span className="font-body text-label-sm text-light-on-surface tabular-nums">
                            {displayInvoiceNumber(inv)}
                          </span>
                        </div>
                        <p className="font-body text-body-md text-light-on-surface-variant">
                          {displayVendorName(inv)}
                          {inv.duplicate_of_id ? ` · matches #${inv.duplicate_of_id}` : ''}
                        </p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <footer className="pt-gutter-sm border-t border-light-outline-variant">
            <Link
              to="/invoices?status=duplicate"
              className="font-label text-label-lg text-light-on-surface hover:text-light-primary transition-colors duration-state-change ease-state-change"
            >
              Inspect matches
            </Link>
          </footer>
        </article>
      </section>
    </>
  )
}
