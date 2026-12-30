import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown, Search } from 'lucide-react'
import { useInvoices } from '../context/InvoiceContext'
import { StatusMarker } from '../components/StatusMarker'
import { formatCurrency } from '../data/mockInvoices'

const REVIEW_TONES = {
  'Pending review': 'text-warning',
  Held: 'text-light-error',
  Approved: 'text-light-on-surface-variant',
  'Auto-verified': 'text-light-on-surface-variant',
}

export function RecordsPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { invoices, counts, selectedCostCentre } = useInvoices()

  const statusParam = searchParams.get('status') || 'all'
  const [searchQuery, setSearchQuery] = useState('')
  const [dateFilter, setDateFilter] = useState('all')
  const [vendorFilter, setVendorFilter] = useState('all')
  const [currentPage, setCurrentPage] = useState(1)

  const recordRows = useMemo(() => {
    const base = invoices.filter((inv) => inv.featuredInRecords)
    if (selectedCostCentre === 'all') return base
    const scoped = base.filter((inv) => inv.costCentre === selectedCostCentre)
    return scoped.length ? scoped : base
  }, [invoices, selectedCostCentre])

  const vendors = useMemo(() => {
    const unique = Array.from(new Set(recordRows.map((inv) => inv.vendorName)))
    return unique
  }, [recordRows])

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return recordRows.filter((inv) => {
      const matchesQuery =
        !q ||
        inv.id.toLowerCase().includes(q) ||
        inv.vendorName.toLowerCase().includes(q) ||
        inv.poNumber.toLowerCase().includes(q)
      const matchesVendor = vendorFilter === 'all' || inv.vendorName === vendorFilter
      const matchesStatus = statusParam === 'all' || inv.status === statusParam
      const matchesDate =
        dateFilter === 'all' ||
        (dateFilter === '7d' && inv.invoiceDate.includes('Dec 2026')) ||
        (dateFilter === '30d' && inv.invoiceDate.includes('Dec 2026')) ||
        (dateFilter === 'q4' && (inv.invoiceDate.includes('Dec 2026') || inv.invoiceDate.includes('Nov 2026')))
      return matchesQuery && matchesVendor && matchesStatus && matchesDate
    })
  }, [recordRows, searchQuery, vendorFilter, statusParam, dateFilter])

  const updateStatusFilter = (nextStatus) => {
    setCurrentPage(1)
    if (nextStatus === 'all') {
      searchParams.delete('status')
      setSearchParams(searchParams, { replace: true })
    } else {
      setSearchParams({ status: nextStatus }, { replace: true })
    }
  }

  const pageHeading =
    statusParam === 'duplicate'
      ? 'Duplicate records'
      : statusParam === 'verified'
        ? 'Verified records'
        : statusParam === 'needs_review'
          ? 'Review queue'
          : 'Invoice records'

  const summaryText =
    filteredRows.length === recordRows.length && statusParam === 'all' && !searchQuery
      ? `Showing 1–${filteredRows.length} of ${counts.totalProcessed} records`
      : `Showing ${filteredRows.length} matching record${filteredRows.length === 1 ? '' : 's'}`

  return (
    <>
      {/* Workspace Header */}
      <header className="flex flex-wrap items-end justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            {pageHeading}
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            A complete history of processed supplier invoices.
          </p>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            {counts.totalProcessed} total · FY26 Municipal
          </span>
        </div>
      </header>

      {/* Filter Controls */}
      <section
        aria-label="Invoice filters"
        className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-md flex flex-wrap items-center gap-gutter-sm"
      >
        <div className="flex-1 min-w-52 flex items-center rounded-md bg-light-surface-container border border-light-outline-variant px-gutter-sm py-gutter-xs focus-within:border-light-primary transition-colors duration-state-change ease-state-change">
          <Search
            className="w-[15px] h-[15px] text-light-on-surface-variant mr-gutter-xs shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search invoice number or vendor"
            placeholder="Search invoice number or vendor..."
            className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant"
          />
        </div>

        {/* Date Filter */}
        <div className="relative">
          <label htmlFor="date-filter" className="sr-only">
            Date range
          </label>
          <select
            id="date-filter"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="appearance-none rounded-md bg-light-surface-container-highest border border-light-outline-variant pl-gutter-sm pr-7 py-gutter-xs font-label text-label-sm text-light-on-surface focus:border-light-primary cursor-pointer"
          >
            <option value="all">All dates</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="q4">Q4 2026</option>
          </select>
          <ChevronDown
            className="w-[13px] h-[13px] text-light-on-surface-variant pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </div>

        {/* Vendor Filter */}
        <div className="relative">
          <label htmlFor="vendor-filter" className="sr-only">
            Vendor
          </label>
          <select
            id="vendor-filter"
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            className="appearance-none rounded-md bg-light-surface-container-highest border border-light-outline-variant pl-gutter-sm pr-7 py-gutter-xs font-label text-label-sm text-light-on-surface focus:border-light-primary cursor-pointer"
          >
            <option value="all">All vendors</option>
            {vendors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-[13px] h-[13px] text-light-on-surface-variant pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </div>

        {/* Verification Status Filter */}
        <div className="relative">
          <label htmlFor="status-filter" className="sr-only">
            Verification status
          </label>
          <select
            id="status-filter"
            value={statusParam}
            onChange={(e) => updateStatusFilter(e.target.value)}
            className="appearance-none rounded-md bg-light-surface-container-highest border border-light-outline-variant pl-gutter-sm pr-7 py-gutter-xs font-label text-label-sm text-light-on-surface focus:border-light-primary cursor-pointer"
          >
            <option value="all">All statuses</option>
            <option value="verified">Verified</option>
            <option value="needs_review">Needs review</option>
            <option value="duplicate">Duplicate</option>
          </select>
          <ChevronDown
            className="w-[13px] h-[13px] text-light-on-surface-variant pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </div>
      </section>

      {/* Invoice Management Table */}
      <section
        aria-label="Invoice history table"
        className="rounded-md bg-light-surface-container-highest border border-light-outline-variant overflow-hidden flex flex-col"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-light-surface-container border-b border-light-outline-variant">
                <th
                  scope="col"
                  className="py-gutter-sm pl-gutter-md pr-gutter-sm font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                >
                  Invoice number
                </th>
                <th
                  scope="col"
                  className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                >
                  Vendor
                </th>
                <th
                  scope="col"
                  className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                >
                  Invoice date
                </th>
                <th
                  scope="col"
                  className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right whitespace-nowrap"
                >
                  Amount
                </th>
                <th
                  scope="col"
                  className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                >
                  Upload date
                </th>
                <th
                  scope="col"
                  className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                >
                  Verification
                </th>
                <th
                  scope="col"
                  className="py-gutter-sm pl-gutter-sm pr-gutter-md font-label text-label-sm text-light-on-surface-variant whitespace-nowrap"
                >
                  Review status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-gutter-xl px-gutter-md text-center font-body text-body-md text-light-on-surface-variant"
                  >
                    No invoice records match your filters.
                  </td>
                </tr>
              ) : (
                filteredRows.map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => navigate(`/invoices/${inv.id}/review`)}
                    className="hover:bg-light-surface-container transition-colors duration-state-change ease-state-change cursor-pointer"
                  >
                    <td className="py-gutter-md pl-gutter-md pr-gutter-sm font-body text-body-md text-light-on-surface tabular-nums whitespace-nowrap">
                      {inv.id}
                    </td>
                    <td className="py-gutter-md px-gutter-sm font-body text-body-md text-light-on-surface whitespace-nowrap">
                      {inv.vendorName}
                    </td>
                    <td className="py-gutter-md px-gutter-sm font-body text-body-md text-light-on-surface-variant tabular-nums whitespace-nowrap">
                      {inv.invoiceDate}
                    </td>
                    <td className="py-gutter-md px-gutter-sm font-body text-body-md text-light-on-surface text-right tabular-nums whitespace-nowrap">
                      {formatCurrency(inv.total)}
                    </td>
                    <td className="py-gutter-md px-gutter-sm font-body text-body-md text-light-on-surface-variant tabular-nums whitespace-nowrap">
                      {inv.uploadDate}
                    </td>
                    <td className="py-gutter-md px-gutter-sm">
                      <StatusMarker
                        tone={inv.status}
                        label={inv.statusLabel}
                        detail={inv.statusNote}
                        className="text-label-sm [&>span:last-child]:text-label-sm [&>span:last-child]:whitespace-nowrap"
                      />
                    </td>
                    <td
                      className={`py-gutter-md pl-gutter-sm pr-gutter-md font-label text-label-sm whitespace-nowrap ${
                        REVIEW_TONES[inv.reviewStatus] || 'text-light-on-surface-variant'
                      }`}
                    >
                      {inv.reviewStatus}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-gutter-md py-gutter-sm bg-light-surface-container border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
          <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            {summaryText}
          </span>

          <nav aria-label="Pagination" className="flex items-center gap-gutter-xs">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface transition-colors duration-state-change ease-state-change"
            >
              Previous
            </button>
            {[1, 2, 3].map((pageNum) => {
              const active = currentPage === pageNum
              return (
                <button
                  key={pageNum}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setCurrentPage(pageNum)}
                  className={`w-8 h-8 rounded-md border font-label text-label-sm tabular-nums flex items-center justify-center transition-colors duration-state-change ease-state-change ${
                    active
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface-container-highest border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface'
                  }`}
                >
                  {pageNum}
                </button>
              )
            })}
            <span className="px-gutter-xs font-body text-label-sm text-light-on-surface-variant">
              …
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage(43)}
              className={`w-8 h-8 rounded-md border font-label text-label-sm tabular-nums flex items-center justify-center transition-colors duration-state-change ease-state-change ${
                currentPage === 43
                  ? 'bg-light-primary text-light-on-primary border-light-primary'
                  : 'bg-light-surface-container-highest border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface'
              }`}
            >
              43
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => (p < 3 ? p + 1 : p))}
              className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container transition-colors duration-state-change ease-state-change"
            >
              Next
            </button>
          </nav>
        </div>
      </section>
    </>
  )
}
