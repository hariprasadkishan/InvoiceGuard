import { StatusMarker } from '../components/StatusMarker'

export function SettingsPage() {
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Settings
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Workspace configuration and verification pipeline status.
          </p>
        </div>
      </header>

      <section className="rounded-md bg-light-surface-container-highest border border-light-outline-variant divide-y divide-light-outline-variant">
        <div className="p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-title text-title-md text-light-on-surface">
              Extraction &amp; verification backend
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Planned stack: FastAPI, Gemini, PyMuPDF, and SQLite. Currently running on local mock
              data.
            </p>
          </div>
          <StatusMarker tone="warning" label="Mock data mode" compact />
        </div>

        <div className="p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-title text-title-md text-light-on-surface">
              Document upload constraints
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Supported formats: PDF, PNG, JPG. Maximum file size: 20 MB per document.
            </p>
          </div>
          <StatusMarker tone="verified" label="Configured" compact />
        </div>

        <div className="p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-title text-title-md text-light-on-surface">Design system</h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Swiss Editorial Enterprise palette with DM Sans and tabular-nums alignment.
            </p>
          </div>
          <StatusMarker tone="verified" label="Active" compact />
        </div>
      </section>
    </>
  )
}
