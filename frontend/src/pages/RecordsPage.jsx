import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown, Search } from 'lucide-react'
import { listInvoices } from '../api/client'
import { StatusMarker } from '../components/StatusMarker'
import {
  displayEffectiveCurrency,
  displayEffectiveDate,
  displayEffectiveTotal,
  displayInvoiceNumber,
  displayVendorName,
  fileTypeLabel,
  formatFileSize,
  formatMoney,
  formatShortDate,
  getInvoiceDisplayStatus,
  reviewStatusMeta,
} from '../utils/invoiceDisplay'

const PAGE_SIZE = 20

export function RecordsPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const statusParam = searchParams.get('status') || 'all'
  const processingParam = searchParams.get('processing') || 'all'
  const [reviewFilter, setReviewFilter] = useState('all')
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [refreshTick, setRefreshTick] = useState(0)
  const [prevRouteFilter, setPrevRouteFilter] = useState(`${statusParam}|${processingParam}`)

  const routeFilterKey = `${statusParam}|${processingParam}`
  if (routeFilterKey !== prevRouteFilter) {
    setPrevRouteFilter(routeFilterKey)
    setCurrentPage(1)
  }

  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput)
      setCurrentPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const res = await listInvoices({
          verification_status: statusParam,
          review_status: reviewFilter,
          processing_status: processingParam,
          search: debouncedSearch,
          skip: (currentPage - 1) * PAGE_SIZE,
          limit: PAGE_SIZE,
        })
        if (!active) return
        setRows(res.items || [])
        setTotal(res.total ?? 0)
      } catch (err) {
        if (!active) return
        setError(err?.message || 'Unable to load invoice records.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [statusParam, processingParam, reviewFilter, debouncedSearch, currentPage, refreshTick])

  const updateQueryParam = (key, nextValue) => {
    setCurrentPage(1)
    const next = new URLSearchParams(searchParams)
    if (nextValue === 'all') next.delete(key)
    else next.set(key, nextValue)
    setSearchParams(next, { replace: true })
  }

  const clearFilters = () => {
    setReviewFilter('all')
    setSearchInput('')
    setDebouncedSearch('')
    setCurrentPage(1)
    setSearchParams(new URLSearchParams(), { replace: true })
  }

  const hasActiveFilters =
    statusParam !== 'all' ||
    processingParam !== 'all' ||
    reviewFilter !== 'all' ||
    debouncedSearch.trim() !== ''

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startIdx = total === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1
  const endIdx = Math.min(total, currentPage * PAGE_SIZE)

  const pageHeading =
    statusParam === 'duplicate'
      ? 'Duplicate records'
      : statusParam === 'verified'
        ? 'Verified records'
        : statusParam === 'needs_review'
          ? 'Review queue'
          : processingParam === 'failed'
            ? 'Failed documents'
            : 'Invoice records'

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            {pageHeading}
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Live invoice records loaded from SQLite via FastAPI.
          </p>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            {total} matching record{total === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshTick((t) => t + 1)}
            className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container disabled:opacity-50"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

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
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Search invoice number, vendor, or filename"
            placeholder="Search invoice number, vendor, or PO..."
            className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant"
          />
        </div>

        <div className="relative">
          <label htmlFor="processing-filter" className="sr-only">
            Processing status
          </label>
          <select
            id="processing-filter"
            value={processingParam}
            onChange={(e) => updateQueryParam('processing', e.target.value)}
            className="appearance-none rounded-md bg-light-surface-container-highest border border-light-outline-variant pl-gutter-sm pr-7 py-gutter-xs font-label text-label-sm text-light-on-surface focus:border-light-primary cursor-pointer"
          >
            <option value="all">All processing states</option>
            <option value="uploaded">Uploaded</option>
            <option value="processing">Processing</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </select>
          <ChevronDown
            className="w-[13px] h-[13px] text-light-on-surface-variant pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </div>

        <div className="relative">
          <label htmlFor="review-filter" className="sr-only">
            Review status
          </label>
          <select
            id="review-filter"
            value={reviewFilter}
            onChange={(e) => {
              setReviewFilter(e.target.value)
              setCurrentPage(1)
            }}
            className="appearance-none rounded-md bg-light-surface-container-highest border border-light-outline-variant pl-gutter-sm pr-7 py-gutter-xs font-label text-label-sm text-light-on-surface focus:border-light-primary cursor-pointer"
          >
            <option value="all">All review states</option>
            <option value="pending_review">Pending review</option>
            <option value="approved">Approved</option>
            <option value="held">Held</option>
            <option value="rejected">Rejected</option>
          </select>
          <ChevronDown
            className="w-[13px] h-[13px] text-light-on-surface-variant pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </div>

        <div className="relative">
          <label htmlFor="status-filter" className="sr-only">
            Verification status
          </label>
          <select
            id="status-filter"
            value={statusParam}
            onChange={(e) => updateQueryParam('status', e.target.value)}
            className="appearance-none rounded-md bg-light-surface-container-highest border border-light-outline-variant pl-gutter-sm pr-7 py-gutter-xs font-label text-label-sm text-light-on-surface focus:border-light-primary cursor-pointer"
          >
            <option value="all">All verification states</option>
            <option value="pending">Pending</option>
            <option value="verified">Verified</option>
            <option value="needs_review">Needs review</option>
            <option value="duplicate">Duplicate</option>
            <option value="failed">Failed verification</option>
          </select>
          <ChevronDown
            className="w-[13px] h-[13px] text-light-on-surface-variant pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </div>

        {hasActiveFilters ? (
          <button
            type="button"
            onClick={clearFilters}
            className="font-label text-label-sm text-light-primary hover:underline px-gutter-xs whitespace-nowrap"
          >
            Clear filters
          </button>
        ) : null}
      </section>

      {error ? (
        <div
          role="alert"
          className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-sm rounded-sm font-body text-body-md text-light-on-error-container"
        >
          {error}
        </div>
      ) : null}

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
              {loading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-gutter-xl px-gutter-md text-center font-body text-body-md text-light-on-surface-variant"
                  >
                    Loading invoices…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-gutter-xl px-gutter-md text-center font-body text-body-md text-light-on-surface-variant"
                  >
                    {hasActiveFilters ? (
                      <span>
                        No invoice records match these filters.{' '}
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="font-label text-light-primary hover:underline"
                        >
                          Clear filters
                        </button>
                      </span>
                    ) : (
                      <span>
                        No invoice records found.{' '}
                        <Link to="/upload" className="font-label text-light-primary hover:underline">
                          Upload an invoice
                        </Link>
                      </span>
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((inv) => {
                  const statusMeta = getInvoiceDisplayStatus(inv)
                  const rMeta = reviewStatusMeta(inv.review_status)

                  return (
                    <tr
                      key={inv.id}
                      onClick={() => navigate(`/invoices/${inv.id}/review`)}
                      className="hover:bg-light-surface-container transition-colors duration-state-change ease-state-change cursor-pointer"
                    >
                      <td className="py-gutter-md pl-gutter-md pr-gutter-sm font-body text-body-md text-light-on-surface tabular-nums whitespace-nowrap">
                        {displayInvoiceNumber(inv)}
                      </td>
                      <td className="py-gutter-md px-gutter-sm font-body text-body-md text-light-on-surface">
                        <div className="whitespace-nowrap">{displayVendorName(inv)}</div>
                        <div className="font-body text-label-sm text-light-on-surface-variant tabular-nums whitespace-nowrap">
                          {fileTypeLabel(inv.mime_type, inv.original_filename)} ·{' '}
                          {formatFileSize(inv.file_size_bytes)}
                        </div>
                      </td>
                      <td className="py-gutter-md px-gutter-sm font-body text-body-md text-light-on-surface-variant tabular-nums whitespace-nowrap">
                        {displayEffectiveDate(inv)}
                      </td>
                      <td className="py-gutter-md px-gutter-sm font-body text-body-md text-light-on-surface text-right tabular-nums whitespace-nowrap">
                        {formatMoney(displayEffectiveTotal(inv), displayEffectiveCurrency(inv))}
                      </td>
                      <td className="py-gutter-md px-gutter-sm font-body text-body-md text-light-on-surface-variant tabular-nums whitespace-nowrap">
                        {formatShortDate(inv.created_at)}
                      </td>
                      <td className="py-gutter-md px-gutter-sm">
                        <StatusMarker
                          tone={statusMeta.tone}
                          label={statusMeta.label}
                          detail={inv.was_edited ? 'Contains human corrections' : statusMeta.detail}
                          className="text-label-sm [&>span:last-child]:text-label-sm [&>span:last-child]:max-w-[260px] [&>span:last-child]:truncate"
                        />
                      </td>
                      <td
                        className={`py-gutter-md pl-gutter-sm pr-gutter-md font-label text-label-sm whitespace-nowrap ${rMeta.className}`}
                      >
                        {rMeta.label}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-gutter-md py-gutter-sm bg-light-surface-container border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
          <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            Showing {startIdx}–{endIdx} of {total} records
          </span>

          <nav aria-label="Pagination" className="flex items-center gap-gutter-xs">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface disabled:opacity-40 transition-colors duration-state-change ease-state-change"
            >
              Previous
            </button>
            <span className="px-gutter-sm font-label text-label-sm text-light-on-surface tabular-nums">
              Page {currentPage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container disabled:opacity-40 transition-colors duration-state-change ease-state-change"
            >
              Next
            </button>
          </nav>
        </div>
      </section>
    </>
  )
}
