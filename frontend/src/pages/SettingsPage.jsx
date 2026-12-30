import { getApiBaseUrl } from '../api/client'
import { useInvoices } from '../context/InvoiceContext'
import { StatusMarker } from '../components/StatusMarker'

export function SettingsPage() {
  const { health, backendOnline, refresh, loading } = useInvoices()

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Settings
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Backend connection and verification pipeline status.
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className="px-gutter-md py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container disabled:opacity-50"
        >
          {loading ? 'Checking…' : 'Check connection'}
        </button>
      </header>

      <section className="rounded-md bg-light-surface-container-highest border border-light-outline-variant divide-y divide-light-outline-variant">
        <div className="p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-title text-title-md text-light-on-surface">
              FastAPI backend connection
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              API URL: {getApiBaseUrl()}
              {health ? ` · v${health.version} · ${health.tables_count} SQLite tables` : ''}
            </p>
          </div>
          <StatusMarker
            tone={backendOnline ? 'verified' : backendOnline === false ? 'error' : 'pending'}
            label={
              backendOnline
                ? 'Connected'
                : backendOnline === false
                  ? 'Unavailable'
                  : 'Checking'
            }
            compact
          />
        </div>

        <div className="p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-title text-title-md text-light-on-surface">
              Document upload constraints
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Supported formats: PDF, PNG, JPG, JPEG. Magic-byte checked. Maximum size: 20 MB.
            </p>
          </div>
          <StatusMarker tone="verified" label="Enforced" compact />
        </div>

        <div className="p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-title text-title-md text-light-on-surface">
              Gemini AI extraction
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Triggered manually from Upload or Invoice Review. Configure GEMINI_API_KEY in
              backend/.env to run live extractions.
            </p>
          </div>
          <StatusMarker tone="warning" label="Server-configured" compact />
        </div>
      </section>
    </>
  )
}
