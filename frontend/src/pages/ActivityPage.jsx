import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getInvoice } from '../api/client'
import { useInvoices } from '../context/InvoiceContext'
import { formatDateTime } from '../utils/invoiceDisplay'

export function ActivityPage() {
  const { invoices, loading: listLoading } = useInvoices()
  const [events, setEvents] = useState([])
  const [loadingEvents, setLoadingEvents] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function loadAllEvents() {
      const subset = invoices.slice(0, 20)
      if (!subset.length) {
        setEvents([])
        return
      }
      setLoadingEvents(true)
      setError('')
      try {
        const details = await Promise.all(subset.map((inv) => getInvoice(inv.id)))
        if (!active) return
        const merged = details
          .flatMap((d) =>
            (d.verification_events || []).map((ev) => ({
              ...ev,
              invoiceId: d.id,
              invoiceLabel: d.invoice_number || d.original_filename,
            })),
          )
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        setEvents(merged)
      } catch (err) {
        if (!active) return
        setError(err?.message || 'Unable to load audit activity.')
      } finally {
        if (active) setLoadingEvents(false)
      }
    }
    loadAllEvents()
    return () => {
      active = false
    }
  }, [invoices])

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Activity history
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Audit log of uploads, extractions, verification runs, edits, and decisions.
          </p>
        </div>
        <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
          {events.length} event{events.length === 1 ? '' : 's'}
        </span>
      </header>

      {error ? (
        <div
          role="alert"
          className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-sm rounded-sm font-body text-body-md text-light-on-error-container"
        >
          {error}
        </div>
      ) : null}

      <section
        aria-label="Audit activity timeline"
        className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-lg"
      >
        {listLoading || loadingEvents ? (
          <p className="font-body text-body-md text-light-on-surface-variant">
            Loading audit history…
          </p>
        ) : events.length === 0 ? (
          <p className="font-body text-body-md text-light-on-surface-variant">
            No audit events recorded yet.
          </p>
        ) : (
          <ol className="divide-y divide-light-outline-variant">
            {events.map((ev) => (
              <li
                key={`${ev.invoiceId}-${ev.id}`}
                className="py-gutter-md flex flex-wrap items-start justify-between gap-gutter-md"
              >
                <div className="flex items-start gap-gutter-md min-w-0">
                  <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums shrink-0 pt-[2px]">
                    {formatDateTime(ev.created_at)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-label text-label-lg text-light-on-surface">
                      {ev.status_label} · {ev.invoiceLabel} ({ev.actor})
                    </p>
                    <p className="font-body text-body-md text-light-on-surface-variant">
                      {ev.message}
                    </p>
                  </div>
                </div>
                <Link
                  to={`/invoices/${ev.invoiceId}/report`}
                  className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-highest whitespace-nowrap"
                >
                  Inspect report
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  )
}
