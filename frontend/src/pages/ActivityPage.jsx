import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listAuditEvents } from '../api/client'
import { formatDateTime } from '../utils/invoiceDisplay'

export function ActivityPage() {
  const [events, setEvents] = useState([])
  const [total, setTotal] = useState(0)
  const [loadingEvents, setLoadingEvents] = useState(true)
  const [error, setError] = useState('')

  const loadEvents = useCallback(async () => {
    setLoadingEvents(true)
    setError('')
    try {
      const res = await listAuditEvents({ skip: 0, limit: 100 })
      setEvents(res.items || [])
      setTotal(res.total ?? (res.items || []).length)
    } catch (err) {
      setError(err?.message || 'Unable to load audit activity.')
    } finally {
      setLoadingEvents(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    listAuditEvents({ skip: 0, limit: 100 })
      .then((res) => {
        if (!active) return
        setEvents(res.items || [])
        setTotal(res.total ?? (res.items || []).length)
        setError('')
      })
      .catch((err) => {
        if (!active) return
        setError(err?.message || 'Unable to load audit activity.')
      })
      .finally(() => {
        if (active) setLoadingEvents(false)
      })
    return () => {
      active = false
    }
  }, [])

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
        <div className="flex items-center gap-gutter-sm">
          <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            {total} event{total === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={loadEvents}
            disabled={loadingEvents}
            className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container disabled:opacity-50"
          >
            {loadingEvents ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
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
        {loadingEvents && events.length === 0 ? (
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
                key={ev.id}
                className="py-gutter-md flex flex-wrap items-start justify-between gap-gutter-md"
              >
                <div className="flex items-start gap-gutter-md min-w-0">
                  <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums shrink-0 pt-[2px]">
                    {formatDateTime(ev.created_at)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-label text-label-lg text-light-on-surface">
                      {ev.status_label} · {ev.invoice_label} ({ev.actor})
                    </p>
                    <p className="font-body text-body-md text-light-on-surface-variant">
                      {ev.message}
                    </p>
                  </div>
                </div>
                <Link
                  to={`/invoices/${ev.invoice_id}/report`}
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
