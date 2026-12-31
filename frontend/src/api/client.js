const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

export class ApiError extends Error {
  constructor(message, { status = 0, isNetworkError = false, payload = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.isNetworkError = isNetworkError
    this.payload = payload
  }
}

async function parseErrorResponse(res) {
  let payload = null
  let message = `Request failed (${res.status})`
  try {
    payload = await res.json()
    if (typeof payload?.detail === 'string') {
      message = payload.detail
    } else if (Array.isArray(payload?.detail)) {
      message = payload.detail.map((d) => d.msg || String(d)).join('; ')
    }
  } catch {
    // Non-JSON error body
  }
  return new ApiError(message, { status: res.status, payload })
}

async function request(path, options = {}, { timeoutMs = 0 } = {}) {
  const controller = timeoutMs > 0 ? new AbortController() : null
  const timerId =
    controller !== null ? window.setTimeout(() => controller.abort(), timeoutMs) : null

  let res
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller ? controller.signal : options.signal,
      headers: {
        ...(options.body && !(options.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(options.headers || {}),
      },
    })
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ApiError(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s. Check the backend server and retry.`,
        { status: 504, isNetworkError: true },
      )
    }
    throw new ApiError(
      `Backend unavailable at ${API_BASE}. Start the FastAPI server and try again.`,
      { status: 0, isNetworkError: true },
    )
  } finally {
    if (timerId !== null) {
      window.clearTimeout(timerId)
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res)
  }
  return res.json()
}

export function getApiBaseUrl() {
  return API_BASE
}

export function checkHealth() {
  return request('/api/health', {}, { timeoutMs: 15000 })
}

export function listInvoices(params = {}) {
  const qs = new URLSearchParams()
  if (params.verification_status && params.verification_status !== 'all') {
    qs.set('verification_status', params.verification_status)
  }
  if (params.review_status && params.review_status !== 'all') {
    qs.set('review_status', params.review_status)
  }
  if (params.processing_status && params.processing_status !== 'all') {
    qs.set('processing_status', params.processing_status)
  }
  if (params.search && params.search.trim()) {
    qs.set('search', params.search.trim())
  }
  if (typeof params.skip === 'number') {
    qs.set('skip', String(params.skip))
  }
  if (typeof params.limit === 'number') {
    qs.set('limit', String(params.limit))
  }
  const query = qs.toString()
  return request(`/api/invoices${query ? `?${query}` : ''}`)
}

export function listAuditEvents(params = {}) {
  const qs = new URLSearchParams()
  if (typeof params.skip === 'number') {
    qs.set('skip', String(params.skip))
  }
  if (typeof params.limit === 'number') {
    qs.set('limit', String(params.limit))
  }
  const query = qs.toString()
  return request(`/api/invoices/events${query ? `?${query}` : ''}`)
}

export function getInvoice(invoiceId) {
  return request(`/api/invoices/${invoiceId}`)
}

export function uploadInvoice(file, { onProgress, timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}/api/invoices/upload`)
    xhr.timeout = timeoutMs

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((evt.loaded / evt.total) * 100))
      }
    }

    xhr.ontimeout = () => {
      reject(
        new ApiError(
          `Upload timed out after ${Math.round(timeoutMs / 1000)}s. Please check the backend server and retry.`,
          { status: 504, isNetworkError: true },
        ),
      )
    }

    xhr.onabort = () => {
      reject(new ApiError('Upload was cancelled.', { status: 0, isNetworkError: true }))
    }

    xhr.onerror = () => {
      reject(
        new ApiError(
          `Backend unavailable at ${API_BASE}. Start the FastAPI server and try again.`,
          { status: 0, isNetworkError: true },
        ),
      )
    }

    xhr.onload = () => {
      let data
      try {
        data = JSON.parse(xhr.responseText || '{}')
      } catch {
        data = null
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === 'function') onProgress(100)
        resolve(data)
      } else {
        const msg =
          typeof data?.detail === 'string' ? data.detail : `Upload failed (${xhr.status})`
        reject(new ApiError(msg, { status: xhr.status, payload: data }))
      }
    }

    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}

export function extractInvoice(invoiceId) {
  return request(`/api/invoices/${invoiceId}/extract`, { method: 'POST' }, { timeoutMs: 120000 })
}

export function verifyInvoice(invoiceId) {
  return request(`/api/invoices/${invoiceId}/verify`, { method: 'POST' })
}

export function updateInvoice(invoiceId, payload) {
  return request(`/api/invoices/${invoiceId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function submitDecision(invoiceId, payload) {
  return request(`/api/invoices/${invoiceId}/decision`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function getInvoiceFileUrl(invoiceId) {
  return `${API_BASE}/api/invoices/${invoiceId}/file`
}

export function getInvoicePageUrl(invoiceId, pageNum = 1) {
  return `${API_BASE}/api/invoices/${invoiceId}/pages/${pageNum}`
}
