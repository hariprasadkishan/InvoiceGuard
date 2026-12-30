import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useInvoices } from '../context/InvoiceContext'
import { StatusMarker } from '../components/StatusMarker'
import {
  ATTENTION_ALERTS,
  DUPLICATE_ALERTS,
  formatCurrency,
} from '../data/mockInvoices'

export function OverviewPage() {
  const navigate = useNavigate()
  const { invoices, activity, counts, selectedCostCentre } = useInvoices()
  const [activeTab, setActiveTab] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [exportNotice, setExportNotice] = useState('')

  const overviewInvoices = useMemo(() => {
    const base = invoices.filter((inv) => inv.featuredInOverview)
    if (selectedCostCentre === 'all') return base
    const scoped = base.filter((inv) => inv.costCentre === selectedCostCentre)
    return scoped.length ? scoped : base
  }, [invoices, selectedCostCentre])

  const tabCounts = useMemo(() => {
    const attention = overviewInvoices.filter((inv) => inv.status !== 'verified').length
    const verified = overviewInvoices.filter((inv) => inv.status === 'verified').length
    return {
      all: overviewInvoices.length,
      attention,
      verified,
    }
  }, [overviewInvoices])

  const visibleInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return overviewInvoices.filter((inv) => {
      const matchesTab =
        activeTab === 'all' ||
        (activeTab === 'attention' && inv.status !== 'verified') ||
        (activeTab === 'verified' && inv.status === 'verified')
      const matchesSearch =
        !q ||
        inv.id.toLowerCase().includes(q) ||
        inv.vendorName.toLowerCase().includes(q) ||
        inv.department.toLowerCase().includes(q) ||
        inv.poNumber.toLowerCase().includes(q)
      return matchesTab && matchesSearch
    })
  }, [overviewInvoices, activeTab, searchQuery])

  const handleExportBatch = () => {
    const header = ['Invoice ID', 'Vendor', 'Department', 'PO Reference', 'Amount', 'Status']
    const rows = overviewInvoices.map((inv) => [
      inv.id,
      `"${inv.vendorName}"`,
      `"${inv.department}"`,
      inv.poNumber,
      inv.total.toFixed(2),
      `"${inv.statusLabel}"`,
    ])
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'invoiceguard_batch_export.csv'
    link.click()
    URL.revokeObjectURL(url)
    setExportNotice('Batch CSV exported (demo data).')
    window.setTimeout(() => setExportNotice(''), 3000)
  }

  const tabs = [
    { key: 'all', label: `All recent (${tabCounts.all})` },
    { key: 'attention', label: `Attention required (${tabCounts.attention})` },
    { key: 'verified', label: `Verified (${tabCounts.verified})` },
  ]

  const getRowAction = (inv) => {
    if (inv.status === 'duplicate') {
      return { label: 'Compare', to: `/invoices/${inv.id}/report` }
    }
    if (inv.status === 'verified') {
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
            onClick={handleExportBatch}
            className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-highest text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
          >
            <span className="font-label text-label-lg">Export batch</span>
          </button>
          <Link
            to="/upload"
            className="inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
          >
            <span className="font-label text-label-lg">Upload invoice</span>
          </Link>
        </div>
      </header>

      {/* Summary Metric Grid (Flat Swiss Editorial 4-Column Structure) */}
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
              {counts.totalValue}
            </span>
          </div>
          <p className="font-display text-display-lg text-light-on-surface tabular-nums">
            {counts.totalProcessed}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            FY26 December cycle across 4 cost centres.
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
            {counts.awaitingReview}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            PO or tax variance flagged for manual check.
          </p>
        </article>

        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-label text-label-lg text-light-on-surface-variant">
              Potential duplicates
            </h2>
            <span className="font-label text-label-sm text-light-error tabular-nums">
              {counts.duplicatesValue}
            </span>
          </div>
          <p className="font-display text-display-lg text-light-on-surface tabular-nums">
            {counts.duplicates}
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
            {counts.verified}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            Cleared for municipal general ledger posting.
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
            Last OCR sync: 14:22 UTC · 98.7% accuracy
          </span>
        </div>

        <div className="w-full flex flex-col gap-gutter-md">
          {/* Underline Tabs */}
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

          {/* Search Toolbar */}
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
              Showing {visibleInvoices.length} of {overviewInvoices.length} invoices
            </span>
          </div>

          {/* Table */}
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
                    Supplier &amp; department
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
                {visibleInvoices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-gutter-md py-gutter-xl text-center font-body text-body-md text-light-on-surface-variant"
                    >
                      No invoices match the current filter.
                    </td>
                  </tr>
                ) : (
                  visibleInvoices.map((inv) => {
                    const action = getRowAction(inv)
                    return (
                      <tr
                        key={inv.id}
                        onClick={() => navigate(action.to)}
                        className="hover:bg-light-surface-container transition-colors duration-state-change ease-state-change cursor-pointer"
                      >
                        <td className="px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface tabular-nums whitespace-nowrap">
                          {inv.id}
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <div className="font-label text-label-lg text-light-on-surface">
                            {inv.vendorName}
                          </div>
                          <div className="font-body text-label-sm text-light-on-surface-variant">
                            {inv.department}
                          </div>
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface-variant tabular-nums whitespace-nowrap">
                          {inv.poNumber}
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface text-right tabular-nums whitespace-nowrap">
                          {formatCurrency(inv.total)}
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <StatusMarker
                            tone={inv.status}
                            label={inv.statusLabel}
                            detail={inv.statusNote}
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
        {/* Invoices Requiring Attention */}
        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-md">
            <header className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">
                Invoices requiring attention
              </h2>
              <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                {counts.awaitingReview}
              </span>
            </header>
            <ul className="flex flex-col divide-y divide-light-outline-variant">
              {ATTENTION_ALERTS.map((item) => (
                <li key={item.id} className="py-gutter-sm">
                  <div className="border-l-2 border-warning pl-gutter-sm flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className="font-label text-label-sm text-warning">{item.label}</span>
                      <span className="font-body text-label-sm text-light-on-surface tabular-nums">
                        {item.id}
                      </span>
                    </div>
                    <p className="font-body text-body-md text-light-on-surface-variant">
                      {item.text}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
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

        {/* Verification Activity Timeline */}
        <article className="p-gutter-lg flex flex-col justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-md">
            <header className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">
                Verification activity timeline
              </h2>
              <span className="font-body text-label-sm text-light-on-surface-variant">Today</span>
            </header>
            <ol className="flex flex-col divide-y divide-light-outline-variant">
              {activity.slice(0, 3).map((ev) => (
                <li key={ev.id} className="py-gutter-sm flex items-start gap-gutter-sm">
                  <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums shrink-0 pt-[2px]">
                    {ev.time}
                  </span>
                  <div className="min-w-0">
                    <p className="font-body text-body-md text-light-on-surface">{ev.title}</p>
                    <p className="font-body text-label-sm text-light-on-surface-variant">
                      {ev.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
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

        {/* Recent Duplicate Alerts */}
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
            <ul className="flex flex-col divide-y divide-light-outline-variant">
              {DUPLICATE_ALERTS.map((item) => (
                <li key={item.id} className="py-gutter-sm">
                  <div className="border-l-2 border-light-error pl-gutter-sm flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className="font-label text-label-sm text-light-error">
                        {item.label}
                      </span>
                      <span className="font-body text-label-sm text-light-on-surface tabular-nums">
                        {item.id}
                      </span>
                    </div>
                    <p className="font-body text-body-md text-light-on-surface-variant">
                      {item.text}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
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
