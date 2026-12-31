const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK'])

export function parseServerDate(isoString) {
  if (!isoString) return null
  if (isoString instanceof Date) {
    return Number.isNaN(isoString.getTime()) ? null : isoString
  }
  const raw = String(isoString).trim()
  if (!raw) return null
  // Backend stores naive UTC ISO strings in SQLite (no trailing 'Z' or offset).
  // Append 'Z' so JavaScript parses them as UTC rather than local browser time.
  const hasZone = /([Zz]|[+-]\d{2}:?\d{2})$/.test(raw)
  const normalized = !hasZone && /^\d{4}-\d{2}-\d{2}T/.test(raw) ? `${raw}Z` : raw
  const d = new Date(normalized)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatMoney(value, currency = 'USD') {
  if (value === null || value === undefined || value === '') return '—'
  const num = Number(value)
  if (!Number.isFinite(num)) return String(value)

  const code = String(currency || 'USD').toUpperCase()
  const isIso = /^[A-Z]{3}$/.test(code)
  const zeroDec = ZERO_DECIMAL_CURRENCIES.has(code)
  try {
    return new Intl.NumberFormat('en-US', {
      style: isIso ? 'currency' : 'decimal',
      currency: isIso ? code : 'USD',
      minimumFractionDigits: zeroDec ? 0 : 2,
      maximumFractionDigits: zeroDec ? 0 : 2,
    }).format(num)
  } catch {
    return `${num.toFixed(zeroDec ? 0 : 2)}${currency ? ` ${currency}` : ''}`
  }
}

export function parseLocalizedNumber(raw) {
  const str = String(raw ?? '').trim()
  if (!str) return null
  const negative = (str.startsWith('(') && str.endsWith(')')) || str.startsWith('-')
  const cleaned = str.replace(/[^\d.,]/g, '')
  if (!cleaned || !/\d/.test(cleaned)) return NaN

  let normalized = cleaned
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized =
      cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '')
  } else if (cleaned.includes(',')) {
    const commaCount = (cleaned.match(/,/g) || []).length
    normalized =
      commaCount === 1 && /,\d{1,2}$/.test(cleaned)
        ? cleaned.replace(',', '.')
        : cleaned.replace(/,/g, '')
  } else if ((cleaned.match(/\./g) || []).length > 1) {
    normalized = cleaned.replace(/\./g, '')
  }

  const num = Number(normalized)
  if (!Number.isFinite(num)) return NaN
  return negative ? -num : num
}

export function escapeCsvCell(value) {
  const raw = value === null || value === undefined ? '' : String(value)
  // Neutralize spreadsheet formula injection (CWE-1236)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  return `"${neutralized.replace(/"/g, '""')}"`
}

export function formatShortDate(isoString) {
  if (!isoString) return '—'
  const d = parseServerDate(isoString)
  if (!d) return String(isoString)
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export function formatShortTime(isoString) {
  if (!isoString) return '—'
  const d = parseServerDate(isoString)
  if (!d) return String(isoString)
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDateTime(isoString) {
  if (!isoString) return '—'
  const d = parseServerDate(isoString)
  if (!d) return String(isoString)
  return `${formatShortDate(d)}, ${formatShortTime(d)}`
}

export function formatFileSize(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function formatPageCount(pageCount) {
  const n = Number(pageCount)
  if (!Number.isFinite(n) || n <= 0) return '—'
  return `${n} page${n === 1 ? '' : 's'}`
}

export function fileTypeLabel(mimeType, filename = '') {
  if (mimeType === 'application/pdf') return 'PDF'
  if (mimeType === 'image/png') return 'PNG'
  if (mimeType === 'image/jpeg') return 'JPG'
  const ext = filename.split('.').pop()
  return ext ? ext.toUpperCase() : 'FILE'
}

function truncateText(value, maxLen = 72) {
  if (!value) return ''
  const text = String(value).replace(/\s+/g, ' ').trim()
  if (text.length <= maxLen) return text
  return `${text.slice(0, maxLen - 1)}…`
}

const STALE_PROCESSING_MS = 2 * 60 * 1000

export function isStaleProcessing(invoice, thresholdMs = STALE_PROCESSING_MS) {
  if (!invoice || invoice.processing_status !== 'processing') return false
  const parsed = parseServerDate(invoice.updated_at || invoice.created_at)
  if (!parsed) return true
  return Date.now() - parsed.getTime() > thresholdMs
}

export function canRunExtraction(invoice) {
  if (!invoice) return false
  if (invoice.processing_status === 'uploaded') return true
  if (invoice.processing_status === 'failed') return true
  if (isStaleProcessing(invoice)) return true
  return false
}

export function getInvoiceDisplayStatus(invoice) {
  if (!invoice) {
    return { tone: 'pending', label: 'Pending', detail: '' }
  }

  const processing = invoice.processing_status
  const verification = invoice.verification_status
  const review = (invoice.review_status || 'pending_review').replaceAll('_', ' ')

  if (processing === 'failed') {
    return {
      tone: 'error',
      label: 'Failed',
      detail: truncateText(invoice.error_message) || 'Processing or extraction failed.',
    }
  }

  if (processing === 'processing') {
    if (isStaleProcessing(invoice)) {
      return {
        tone: 'warning',
        label: 'Stalled',
        detail: 'Previous extraction did not finish. Retry extraction.',
      }
    }
    return {
      tone: 'pending',
      label: 'Processing',
      detail: 'Extraction or preprocessing in progress…',
    }
  }

  if (processing === 'uploaded') {
    return {
      tone: 'pending',
      label: 'Uploaded',
      detail: 'Ready for Gemini extraction.',
    }
  }

  if (verification === 'duplicate') {
    return {
      tone: 'error',
      label: 'Duplicate detected',
      detail: invoice.duplicate_of_id
        ? `Linked to invoice #${invoice.duplicate_of_id}.`
        : 'Review duplicate match.',
    }
  }

  if (verification === 'verified') {
    return {
      tone: 'verified',
      label: 'Verified',
      detail: `Review: ${review}`,
    }
  }

  if (verification === 'needs_review') {
    return {
      tone: 'warning',
      label: 'Needs review',
      detail: `Review: ${review}`,
    }
  }

  if (verification === 'failed') {
    return {
      tone: 'error',
      label: 'Failed',
      detail: truncateText(invoice.error_message) || 'Verification failed.',
    }
  }

  return {
    tone: 'pending',
    label: 'Extracted',
    detail: 'Ready for verification.',
  }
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
