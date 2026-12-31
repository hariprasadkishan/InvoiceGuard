import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { extractInvoice, uploadInvoice } from '../api/client'
import { useInvoices } from '../context/InvoiceContext'
import { StatusMarker } from '../components/StatusMarker'
import {
  canRunExtraction,
  displayVendorName,
  fileTypeLabel,
  formatDateTime,
  formatFileSize,
  formatPageCount,
  getInvoiceDisplayStatus,
} from '../utils/invoiceDisplay'

const ALLOWED_EXTENSIONS = new Set(['pdf', 'png', 'jpg', 'jpeg'])
const MAX_FILE_BYTES = 20 * 1024 * 1024

export function UploadPage() {
  const navigate = useNavigate()
  const { invoices, loading, refresh } = useInvoices()
  const inputRef = useRef(null)

  const [dragActive, setDragActive] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadError, setUploadError] = useState('')
  const [uploadResult, setUploadResult] = useState(null)
  const [extractingId, setExtractingId] = useState(null)
  const [extractError, setExtractError] = useState('')

  const handleFiles = async (fileList) => {
    if (uploading) return
    setUploadError('')
    setExtractError('')
    setUploadResult(null)

    const file = fileList?.[0]
    if (!file) return

    const ext = (file.name.split('.').pop() || '').toLowerCase()
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      setUploadError(`Unsupported format '.${ext || 'unknown'}'. Allowed: PDF, PNG, JPG, JPEG.`)
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    if (file.size === 0) {
      setUploadError('The selected file is empty.')
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setUploadError('File exceeds the maximum allowed size of 20 MB.')
      if (inputRef.current) inputRef.current.value = ''
      return
    }

    setUploading(true)
    setUploadProgress(0)
    try {
      const result = await uploadInvoice(file, {
        onProgress: (pct) => setUploadProgress(pct),
      })
      setUploadResult(result)
      await refresh()
    } catch (err) {
      setUploadError(err?.message || 'Upload failed. Please try again.')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const handleRunExtraction = async (invoiceId) => {
    if (extractingId !== null) return
    setExtractError('')
    setUploadError('')
    setExtractingId(invoiceId)
    try {
      await extractInvoice(invoiceId)
      await refresh()
      navigate(`/invoices/${invoiceId}/review`)
    } catch (err) {
      setExtractError(err?.message || 'Gemini extraction failed.')
      if (uploadResult && uploadResult.invoice_id !== invoiceId) {
        setUploadResult(null)
      }
      await refresh()
    } finally {
      setExtractingId(null)
    }
  }

  return (
    <>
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
            PyMuPDF processing · Gemini extraction on demand
          </span>
        </div>
      </header>

      <section
        aria-label="Invoice document upload"
        className="bg-light-surface-container-highest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div
          role="region"
          aria-label="Invoice file drop zone"
          onDragEnter={(e) => {
            e.preventDefault()
            if (!uploading) setDragActive(true)
          }}
          onDragOver={(e) => {
            e.preventDefault()
            if (!uploading) setDragActive(true)
          }}
          onDragLeave={(e) => {
            e.preventDefault()
            setDragActive(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDragActive(false)
            if (!uploading && e.dataTransfer?.files?.length) {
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
              {uploading ? 'Uploading and processing document…' : 'Drop your invoice here'}
            </h2>
            <div className="flex items-center gap-gutter-xs">
              <span className="font-body text-body-md text-light-on-surface-variant">or</span>
              <label
                htmlFor="invoice-file-input"
                className={`inline-flex items-center px-gutter-md py-gutter-xs rounded-md bg-light-primary text-light-on-primary font-label text-label-lg transition-colors duration-state-change ease-state-change ${
                  uploading
                    ? 'opacity-50 pointer-events-none'
                    : 'hover:bg-light-primary-container cursor-pointer'
                }`}
              >
                browse files
              </label>
              <input
                ref={inputRef}
                id="invoice-file-input"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                disabled={uploading}
                className="sr-only"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>
          </div>

          {uploading ? (
            <div className="w-full max-w-sm flex flex-col gap-gutter-xs">
              <div className="w-full h-1.5 rounded-sm bg-light-outline-variant overflow-hidden">
                <div
                  className="h-full bg-light-primary transition-all duration-state-change"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
              <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
                {uploadProgress >= 100
                  ? 'Processing document on server…'
                  : `${uploadProgress}% uploaded`}
              </span>
            </div>
          ) : (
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
          )}
        </div>

        {uploadError ? (
          <div
            role="alert"
            className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-sm font-body text-label-sm text-light-on-error-container rounded-sm"
          >
            {uploadError}
          </div>
        ) : null}

        {extractError ? (
          <div
            role="alert"
            className="border-l-2 border-light-error bg-light-error-container px-gutter-md py-gutter-sm font-body text-label-sm text-light-on-error-container rounded-sm"
          >
            {extractError}
          </div>
        ) : null}

        {uploadResult ? (
          <div
            role="status"
            className={`border-l-2 px-gutter-md py-gutter-md rounded-sm flex flex-wrap items-center justify-between gap-gutter-md ${
              uploadResult.duplicate
                ? 'border-light-error bg-light-error-container text-light-on-error-container'
                : 'border-verified bg-verified-container text-on-verified-container'
            }`}
          >
            <div className="flex flex-col gap-gutter-xs min-w-0">
              <span className="font-label text-label-lg">
                {uploadResult.duplicate ? 'Exact duplicate detected' : 'Upload complete'}
              </span>
              <p className="font-body text-body-md">{uploadResult.message}</p>
              <span className="font-body text-label-sm tabular-nums">
                Invoice #{uploadResult.invoice_id} · {uploadResult.filename} ·{' '}
                {fileTypeLabel(uploadResult.file_type, uploadResult.filename)} ·{' '}
                {formatFileSize(uploadResult.file_size_bytes)} ·{' '}
                {formatPageCount(uploadResult.page_count)}
                {uploadResult.file_type === 'application/pdf'
                  ? uploadResult.has_embedded_text
                    ? ' · Embedded text extracted'
                    : ' · Scanned PDF rendered to PNG'
                  : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-gutter-sm">
              {uploadResult.processing_status === 'uploaded' ||
              uploadResult.processing_status === 'failed' ? (
                <button
                  type="button"
                  disabled={extractingId !== null}
                  onClick={() => handleRunExtraction(uploadResult.invoice_id)}
                  className="inline-flex items-center px-gutter-md py-gutter-xs rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 font-label text-label-lg transition-colors duration-state-change ease-state-change whitespace-nowrap"
                >
                  {extractingId === uploadResult.invoice_id
                    ? 'Running extraction…'
                    : uploadResult.processing_status === 'failed'
                      ? 'Retry Gemini extraction'
                      : 'Run Gemini extraction'}
                </button>
              ) : null}
              <Link
                to={`/invoices/${uploadResult.invoice_id}/review`}
                className="inline-flex items-center px-gutter-md py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors duration-state-change ease-state-change whitespace-nowrap"
              >
                Open review
              </Link>
            </div>
          </div>
        ) : null}
      </section>

      <section
        aria-label="Recently uploaded invoices"
        className="flex-1 bg-light-surface-container-highest border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
      >
        <header className="flex flex-wrap items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-light-outline-variant">
          <h2 className="font-headline text-headline-md text-light-on-surface">
            Recently uploaded
          </h2>
          <span className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            {invoices.length} document{invoices.length === 1 ? '' : 's'}
          </span>
        </header>

        {loading && invoices.length === 0 ? (
          <p className="font-body text-body-md text-light-on-surface-variant py-gutter-md">
            Loading uploaded documents…
          </p>
        ) : invoices.length === 0 ? (
          <p className="font-body text-body-md text-light-on-surface-variant py-gutter-md">
            No documents uploaded yet.
          </p>
        ) : (
          <ul className="divide-y divide-light-outline-variant">
            {invoices.slice(0, 10).map((inv) => {
              const isExtractingThis = extractingId === inv.id
              const statusMeta = isExtractingThis
                ? {
                    tone: 'pending',
                    label: 'Extracting',
                    detail: 'Running Gemini extraction…',
                  }
                : getInvoiceDisplayStatus(inv)
              const canExtract = canRunExtraction(inv)
              const extractLabel = isExtractingThis
                ? 'Extracting…'
                : inv.processing_status === 'uploaded'
                  ? 'Extract'
                  : 'Retry'
              return (
                <li
                  key={inv.id}
                  className="py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md"
                >
                  <div className="min-w-0">
                    <div className="font-title text-title-md text-light-on-surface truncate">
                      {displayVendorName(inv)} — #{inv.id}
                    </div>
                    <div className="flex flex-wrap items-center gap-gutter-sm font-body text-label-sm text-light-on-surface-variant tabular-nums">
                      <span>{inv.original_filename}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {fileTypeLabel(inv.mime_type, inv.original_filename)} ·{' '}
                        {formatFileSize(inv.file_size_bytes)} · {formatPageCount(inv.page_count)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTime(inv.created_at)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <StatusMarker
                      tone={statusMeta.tone}
                      label={statusMeta.label}
                      detail={statusMeta.detail}
                    />
                    {canExtract ? (
                      <button
                        type="button"
                        disabled={extractingId !== null}
                        onClick={() => handleRunExtraction(inv.id)}
                        className="inline-flex items-center justify-center px-gutter-sm py-gutter-xs rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 font-label text-label-sm transition-colors duration-state-change ease-state-change whitespace-nowrap"
                      >
                        {extractLabel}
                      </button>
                    ) : null}
                    <Link
                      to={`/invoices/${inv.id}/review`}
                      className="inline-flex items-center justify-center px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-highest transition-colors duration-state-change ease-state-change whitespace-nowrap"
                    >
                      Review
                    </Link>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </>
  )
}
