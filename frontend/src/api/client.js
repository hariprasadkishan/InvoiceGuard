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

async function request(path, options = {}) {
  let res
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...(options.body && !(options.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(options.headers || {}),
      },
    })
  } catch {
    throw new ApiError(
      `Backend unavailable at ${API_BASE}. Start the FastAPI server and try again.`,
      { status: 0, isNetworkError: true },
    )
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
  return request('/api/health')
}

export function listInvoices(params = {}) {
  const qs = new URLSearchParams()
  if (params.verification_status && params.verification_status !== 'all') {
    qs.set('verification_status', params.verification_status)
  }
  if (params.review_status && params.review_status !== 'all') {
    qs.set('review_status', params.review_status)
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

export function getInvoice(invoiceId) {
  return request(`/api/invoices/${invoiceId}`)
}

export function uploadInvoice(file, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}/api/invoices/upload`)

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((evt.loaded / evt.total) * 100))
      }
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
  return request(`/api/invoices/${invoiceId}/extract`, { method: 'POST' })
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
