import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { useInvoices } from '../context/InvoiceContext'
import { StatusMarker } from '../components/StatusMarker'

const ALLOWED_EXTENSIONS = new Set(['pdf', 'png', 'jpg', 'jpeg'])
const MAX_FILE_BYTES = 20 * 1024 * 1024

export function UploadPage() {
  const { recentUploads, addUploadedFiles } = useInvoices()
  const inputRef = useRef(null)
  const [dragActive, setDragActive] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [uploadSuccess, setUploadSuccess] = useState('')

  const handleFiles = (fileList) => {
    setUploadError('')
    setUploadSuccess('')
    const files = Array.from(fileList || [])
    if (!files.length) return

    const valid = []
    const rejected = []

    files.forEach((file) => {
      const ext = (file.name.split('.').pop() || '').toLowerCase()
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        rejected.push(`${file.name} (unsupported format)`)
      } else if (file.size > MAX_FILE_BYTES) {
        rejected.push(`${file.name} (exceeds 20 MB limit)`)
      } else {
        valid.push(file)
      }
    })

    if (rejected.length) {
      setUploadError(`Skipped: ${rejected.join(', ')}.`)
    }

    if (valid.length) {
      const added = addUploadedFiles(valid)
      setUploadSuccess(
        `${added.length} document${added.length === 1 ? '' : 's'} queued for demo extraction.`,
      )
    }

    if (inputRef.current) {
      inputRef.current.value = ''
    }
  }

  return (
    <>
      {/* Workspace Header */}
      <header className="flex flex-wrap items-center justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Upload an invoice
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Bring supplier documents into your verification workspace.
          </p>
        </div>
        <div className="flex items-center gap-gutter-sm">
          <span className="font-body text-label-sm text-light-on-surface-variant">
            Auto-OCR &amp; PO matching enabled
          </span>
        </div>
      </header>

      {/* Flat Architectural Upload Surface */}
      <section
        aria-label="Invoice document upload"
        className="bg-light-surface-container-highest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div
          role="region"
          aria-label="Invoice file drop zone"
          onDragEnter={(e) => {
            e.preventDefault()
            setDragActive(true)
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragActive(true)
          }}
          onDragLeave={(e) => {
            e.preventDefault()
            setDragActive(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDragActive(false)
            if (e.dataTransfer?.files) {
              handleFiles(e.dataTransfer.files)
            }
          }}
          className={`rounded-md border border-dashed px-gutter-xl py-section flex flex-col items-center justify-center text-center gap-gutter-md transition-colors duration-state-change ease-state-change ${
            dragActive
              ? 'bg-light-surface-container-highest border-light-primary'
              : 'bg-light-surface-container-low border-light-outline'
          }`}
        >
          <FileText
            className="w-[24px] h-[24px] text-light-on-surface"
            strokeWidth={1.6}
            aria-hidden="true"
          />

          <div className="flex flex-col items-center gap-gutter-xs">
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Drop your invoice here
            </h2>
            <div className="flex items-center gap-gutter-xs">
              <span className="font-body text-body-md text-light-on-surface-variant">or</span>
              <label
                htmlFor="invoice-file-input"
                className="inline-flex items-center px-gutter-md py-gutter-xs rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors duration-state-change ease-state-change cursor-pointer"
              >
                browse files
              </label>
              <input
                ref={inputRef}
                id="invoice-file-input"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                multiple
                className="sr-only"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-gutter-md pt-gutter-xs">
            <span className="font-body text-label-sm text-light-on-surface-variant">
              Supported formats: PDF, PNG, JPG.
            </span>
            <span className="text-light-outline-variant" aria-hidden="true">
              ·
            </span>
            <span className="font-body text-label-sm text-light-on-surface-variant">
              Maximum file size: 20 MB.
            </span>
          </div>
        </div>

        {uploadError ? (
          <div
            role="alert"
            className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-sm font-body text-label-sm text-light-on-error-container rounded-sm"
          >
            {uploadError}
          </div>
        ) : null}

        {uploadSuccess ? (
          <div
            role="status"
            className="border-l-2 border-verified bg-verified-container px-gutter-md py-gutter-sm font-body text-label-sm text-on-verified-container rounded-sm"
          >
            {uploadSuccess}
          </div>
        ) : null}
      </section>

      {/* Recently Uploaded */}
      <section
        aria-label="Recently uploaded invoices"
        className="flex-1 bg-light-surface-container-highest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
      >
        <header className="flex flex-wrap items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-light-outline-variant">
          <h2 className="font-headline text-headline-md text-light-on-surface">
            Recently uploaded
          </h2>
          <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            {recentUploads.length} document{recentUploads.length === 1 ? '' : 's'}
          </span>
        </header>

        <ul className="divide-y divide-light-outline-variant">
          {recentUploads.map((item) => (
            <li
              key={`${item.id}-${item.timestamp}`}
              className="py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md"
            >
              <div className="min-w-0">
                <div className="font-title text-title-md text-light-on-surface truncate">
                  {item.title}
                </div>
                <div className="flex items-center gap-gutter-sm font-body text-label-sm text-light-on-surface-variant tabular-nums">
                  <span>
                    {item.fileType} · {item.fileSize}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.timestamp}</span>
                </div>
              </div>
              <div className="flex items-center gap-gutter-lg">
                <StatusMarker
                  tone={item.status}
                  label={item.statusLabel}
                  detail={item.note}
                />
                <Link
                  to={item.targetRoute}
                  className="inline-flex items-center justify-center px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-highest transition-colors duration-state-change ease-state-change whitespace-nowrap"
                >
                  {item.actionLabel}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
