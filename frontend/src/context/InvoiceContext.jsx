import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { checkHealth, listInvoices } from '../api/client'

const InvoiceContext = createContext(null)

export function InvoiceProvider({ children }) {
  const [invoices, setInvoices] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [health, setHealth] = useState(null)
  const [backendOnline, setBackendOnline] = useState(null) // null = checking, true/false
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedCostCentre, setSelectedCostCentre] = useState('all')

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [healthData, listData] = await Promise.all([
        checkHealth(),
        listInvoices({ skip: 0, limit: 200 }),
      ])
      setHealth(healthData)
      setBackendOnline(true)
      setInvoices(listData.items || [])
      setTotalCount(listData.total ?? (listData.items || []).length)
    } catch (err) {
      setBackendOnline(false)
      setHealth(null)
      setError(err?.message || 'Unable to connect to the InvoiceGuard backend.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([checkHealth(), listInvoices({ skip: 0, limit: 200 })])
      .then(([healthData, listData]) => {
        if (!active) return
        setHealth(healthData)
        setBackendOnline(true)
        setInvoices(listData.items || [])
        setTotalCount(listData.total ?? (listData.items || []).length)
        setError('')
      })
      .catch((err) => {
        if (!active) return
        setBackendOnline(false)
        setHealth(null)
        setError(err?.message || 'Unable to connect to the InvoiceGuard backend.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const counts = useMemo(() => {
    const total = totalCount
    const uploadedCount = invoices.filter((inv) => inv.processing_status === 'uploaded').length
    const processingCount = invoices.filter((inv) => inv.processing_status === 'processing').length
    const failed = invoices.filter(
      (inv) => inv.processing_status === 'failed' || inv.verification_status === 'failed',
    ).length
    const duplicateInvoices = invoices.filter(
      (inv) => inv.verification_status === 'duplicate' || inv.duplicate_of_id !== null,
    )
    const duplicates = duplicateInvoices.length
    const verified = invoices.filter((inv) => inv.verification_status === 'verified').length
    const needsReviewStrict = invoices.filter(
      (inv) =>
        inv.verification_status === 'needs_review' &&
        inv.processing_status !== 'failed' &&
        inv.processing_status !== 'uploaded',
    ).length
    const awaitingReview = invoices.filter(
      (inv) =>
        inv.processing_status === 'uploaded' ||
        inv.processing_status === 'processing' ||
        inv.processing_status === 'failed' ||
        inv.verification_status === 'needs_review' ||
        (inv.verification_status === 'pending' && inv.review_status === 'pending_review'),
    ).length

    const summarizeAmounts = (list) => {
      const currencies = new Set()
      let sum = 0
      list.forEach((inv) => {
        const val = Number(inv.total ?? inv.corrected_total ?? inv.extracted_total)
        if (!Number.isFinite(val)) return
        sum += val
        const cur = (inv.corrected_currency || inv.extracted_currency || '').toUpperCase().trim()
        if (cur) currencies.add(cur)
      })
      const mixed = currencies.size > 1
      return {
        amount: mixed ? 0 : sum,
        currency: currencies.size === 1 ? [...currencies][0] : 'USD',
        mixed,
      }
    }

    const totalSummary = summarizeAmounts(invoices)
    const dupSummary = summarizeAmounts(duplicateInvoices)

    const pct = (part) => (total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%')

    return {
      totalProcessed: total,
      totalAmount: totalSummary.amount,
      totalCurrency: totalSummary.currency,
      hasMixedCurrencies: totalSummary.mixed,
      uploadedCount,
      processingCount,
      awaitingReview,
      needsReviewStrict,
      awaitingReviewPct: pct(awaitingReview),
      duplicates,
      duplicateAmount: dupSummary.amount,
      duplicateCurrency: dupSummary.currency,
      hasMixedDuplicateCurrencies: dupSummary.mixed,
      verified,
      verifiedPct: pct(verified),
      failed,
      overviewBadge: needsReviewStrict + duplicates + failed,
    }
  }, [invoices, totalCount])

  const costCentres = useMemo(() => {
    const groups = new Map()
    invoices.forEach((inv) => {
      const label = inv.cost_centre || inv.department
      if (!label) return
      groups.set(label, (groups.get(label) || 0) + 1)
    })
    return [
      { id: 'all', name: 'All Uploaded', count: totalCount },
      ...Array.from(groups.entries()).map(([name, count]) => ({
        id: name,
        name,
        count,
      })),
    ]
  }, [invoices, totalCount])

  const value = useMemo(
    () => ({
      invoices,
      totalCount,
      health,
      backendOnline,
      loading,
      error,
      counts,
      costCentres,
      selectedCostCentre,
      setSelectedCostCentre,
      refresh,
    }),
    [
      invoices,
      totalCount,
      health,
      backendOnline,
      loading,
      error,
      counts,
      costCentres,
      selectedCostCentre,
      refresh,
    ],
  )

  return <InvoiceContext.Provider value={value}>{children}</InvoiceContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useInvoices() {
  const ctx = useContext(InvoiceContext)
  if (!ctx) throw new Error('useInvoices must be used inside InvoiceProvider')
  return ctx
}
