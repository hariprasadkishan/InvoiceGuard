import { Link } from 'react-router-dom'
import { useInvoices } from '../context/InvoiceContext'

export function ActivityPage() {
  const { activity } = useInvoices()

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Activity history
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Chronological log of uploads, verification checks, and clerk decisions.
          </p>
        </div>
        <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
          {activity.length} events
        </span>
      </header>

      <section
        aria-label="Audit activity timeline"
        className="rounded-md bg-light-surface-container-highest border border-light-outline-variant p-gutter-lg"
      >
        <ol className="divide-y divide-light-outline-variant">
          {activity.map((ev) => (
            <li
              key={ev.id}
              className="py-gutter-md flex flex-wrap items-start justify-between gap-gutter-md"
            >
              <div className="flex items-start gap-gutter-md min-w-0">
                <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums shrink-0 pt-[2px]">
                  {ev.time}
                </span>
                <div className="min-w-0">
                  <p className="font-label text-label-lg text-light-on-surface">{ev.title}</p>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    {ev.detail}
                  </p>
                </div>
              </div>
              {ev.invoiceId ? (
                <Link
                  to={`/invoices/${ev.invoiceId}/report`}
                  className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-highest transition-colors duration-state-change ease-state-change whitespace-nowrap"
                >
                  Inspect report
                </Link>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}
