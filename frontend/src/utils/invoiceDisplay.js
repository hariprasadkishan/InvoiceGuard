export function formatMoney(value, currency = 'USD') {
  if (value === null || value === undefined || value === '') return '—'
  const num = Number(value)
  if (!Number.isFinite(num)) return String(value)

  const code = String(currency || 'USD').toUpperCase()
  const isIso = /^[A-Z]{3}$/.test(code)
  try {
    return new Intl.NumberFormat('en-US', {
      style: isIso ? 'currency' : 'decimal',
      currency: isIso ? code : 'USD',
      minimumFractionDigits: code === 'JPY' || code === 'KRW' ? 0 : 2,
      maximumFractionDigits: code === 'JPY' || code === 'KRW' ? 0 : 2,
    }).format(num)
  } catch {
    return `${num.toFixed(2)}${currency ? ` ${currency}` : ''}`
  }
}

export function formatShortDate(isoString) {
  if (!isoString) return '—'
  const d = new Date(isoString)
  if (Number.isNaN(d.getTime())) return String(isoString)
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export function formatShortTime(isoString) {
  if (!isoString) return '—'
  const d = new Date(isoString)
  if (Number.isNaN(d.getTime())) return String(isoString)
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDateTime(isoString) {
  if (!isoString) return '—'
  const d = new Date(isoString)
  if (Number.isNaN(d.getTime())) return String(isoString)
  return `${formatShortDate(isoString)}, ${formatShortTime(isoString)}`
}

export function formatFileSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function fileTypeLabel(mimeType, filename = '') {
  if (mimeType === 'application/pdf') return 'PDF'
  if (mimeType === 'image/png') return 'PNG'
  if (mimeType === 'image/jpeg') return 'JPG'
  const ext = filename.split('.').pop()
  return ext ? ext.toUpperCase() : 'FILE'
}

export function verificationStatusMeta(status) {
  switch (status) {
    case 'verified':
      return { tone: 'verified', label: 'Verified' }
    case 'needs_review':
      return { tone: 'warning', label: 'Needs review' }
    case 'duplicate':
      return { tone: 'error', label: 'Duplicate detected' }
    case 'failed':
      return { tone: 'error', label: 'Failed' }
    default:
      return { tone: 'pending', label: 'Pending' }
  }
}

export function reviewStatusMeta(status) {
  switch (status) {
    case 'approved':
      return { label: 'Approved', className: 'text-verified' }
    case 'held':
      return { label: 'Held', className: 'text-light-error' }
    case 'rejected':
      return { label: 'Rejected', className: 'text-light-error' }
    case 'auto_verified':
      return { label: 'Auto-verified', className: 'text-light-on-surface-variant' }
    default:
      return { label: 'Pending review', className: 'text-warning' }
  }
}

export function displayInvoiceNumber(invoice) {
  return (
    invoice?.invoice_number ||
    invoice?.corrected_invoice_number ||
    invoice?.extracted_invoice_number ||
    `ID-${invoice?.id}`
  )
}

export function displayVendorName(invoice) {
  return (
    invoice?.vendor_name ||
    invoice?.corrected_vendor_name ||
    invoice?.extracted_vendor_name ||
    invoice?.original_filename ||
    'Unextracted document'
  )
}

export function displayEffectiveCurrency(invoice) {
  return invoice?.corrected_currency || invoice?.extracted_currency || 'USD'
}

export function displayEffectiveTotal(invoice) {
  return invoice?.total ?? invoice?.corrected_total ?? invoice?.extracted_total ?? null
}

export function displayEffectiveDate(invoice) {
  return invoice?.corrected_invoice_date || invoice?.extracted_invoice_date || '—'
}

export function displayEffectivePo(invoice) {
  return invoice?.corrected_po_number || invoice?.extracted_po_number || '—'
}

export function effectiveHeaderValue(invoice, field) {
  const corrected = invoice?.[`corrected_${field}`]
  if (corrected !== null && corrected !== undefined) return corrected
  return invoice?.[`extracted_${field}`] ?? null
}
