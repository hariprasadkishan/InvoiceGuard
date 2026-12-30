import { createContext, useContext, useMemo, useState } from 'react'
import {
  BASELINE_COUNTS,
  COST_CENTRES,
  INITIAL_ACTIVITY_TIMELINE,
  INITIAL_INVOICES,
  INITIAL_RECENT_UPLOADS,
  formatCurrency,
} from '../data/mockInvoices'

const InvoiceContext = createContext(null)

function formatNowShort() {
  const now = new Date()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function InvoiceProvider({ children }) {
  const [invoices, setInvoices] = useState(INITIAL_INVOICES)
  const [recentUploads, setRecentUploads] = useState(INITIAL_RECENT_UPLOADS)
  const [activity, setActivity] = useState(INITIAL_ACTIVITY_TIMELINE)
  const [counts, setCounts] = useState(BASELINE_COUNTS)
  const [selectedCostCentre, setSelectedCostCentre] = useState('all')

  const getInvoice = (id) => {
    return invoices.find((inv) => inv.id === id) || invoices[0]
  }

  const addUploadedFiles = (fileList) => {
    const files = Array.from(fileList || [])
    if (!files.length) return []

    const created = files.map((file, idx) => {
      const ext = (file.name.split('.').pop() || 'PDF').toUpperCase()
      const sizeMb = Math.max(0.1, file.size / (1024 * 1024)).toFixed(1)
      const seq = 1060 + recentUploads.length + idx
      const id = `INV-2026-${seq}`
      const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ')
      const timeStr = formatNowShort()

      return {
        uploadEntry: {
          id,
          title: `${cleanName} — ${id}`,
          fileType: ext,
          fileSize: `${sizeMb} MB`,
          timestamp: `Just now, ${timeStr}`,
          status: 'needs_review',
          statusLabel: 'Needs review',
          note: 'OCR extraction queued for review.',
          actionLabel: 'Review',
          targetRoute: `/invoices/${id}/review`,
        },
        invoiceRecord: {
          id,
          vendorName: cleanName.slice(0, 40) || 'New Supplier',
          vendorAddress: 'Address pending confirmation',
          vendorAddressShort: 'Address pending confirmation',
          vendorTaxId: 'Pending OCR',
          department: 'City Administration',
          costCentre: 'public-works',
          billTo: 'City Council Accounts Payable\n1221 SW 4th Ave, Rm 240',
          poNumber: `PO-2026-${8900 + idx}`,
          invoiceDate: '31 Dec 2026',
          invoiceDateFull: '31 December 2026',
          dueDate: '30 Jan 2027',
          dueDateFull: '30 January 2027',
          uploadDate: '31 Dec 2026',
          uploadTime: timeStr,
          filename: file.name,
          fileType: ext,
          fileSize: `${sizeMb} MB`,
          contractNote: 'Net 30 · Uploaded via workspace',
          subtotal: 1200.0,
          taxRate: 9.0,
          tax: 108.0,
          total: 1308.0,
          status: 'needs_review',
          statusLabel: 'Needs review',
          statusNote: 'Extraction queued for clerk check',
          reviewStatus: 'Pending review',
          duplicateOf: null,
          lastExtracted: `31 Dec 2026 at ${timeStr}`,
          checkedAt: `31 Dec 2026, ${timeStr}`,
          featuredInOverview: false,
          featuredInRecords: true,
          fieldStatuses: {
            vendorName: 'uncertain',
            vendorAddress: 'uncertain',
            vendorTaxId: 'uncertain',
            invoiceNumber: 'verified',
            poNumber: 'uncertain',
            invoiceDate: 'verified',
            dueDate: 'verified',
            subtotal: 'verified',
            tax: 'verified',
            total: 'verified',
          },
          lineItems: [
            {
              id: 'li-1',
              description: 'Extracted line item (verify against scan)',
              qty: '1',
              unitPrice: '$1,200.00',
              amount: '$1,200.00',
              status: 'uncertain',
            },
          ],
        },
      }
    })

    setRecentUploads((prev) => [...created.map((c) => c.uploadEntry), ...prev])
    setInvoices((prev) => [...created.map((c) => c.invoiceRecord), ...prev])
    setCounts((prev) => ({
      ...prev,
      totalProcessed: prev.totalProcessed + created.length,
      awaitingReview: prev.awaitingReview + created.length,
      overviewBadge: prev.overviewBadge + created.length,
    }))
    setActivity((prev) => [
      {
        id: `act-${Date.now()}`,
        time: formatNowShort(),
        title: `Uploaded ${created.length} invoice${created.length === 1 ? '' : 's'} for verification`,
        detail: created.map((c) => c.uploadEntry.id).join(', '),
        invoiceId: created[0]?.uploadEntry.id || null,
      },
      ...prev,
    ])

    return created.map((c) => c.uploadEntry)
  }

  const updateInvoice = (id, patch) => {
    setInvoices((prev) =>
      prev.map((inv) => (inv.id === id ? { ...inv, ...patch } : inv)),
    )
  }

  const setInvoiceDecision = (id, decision) => {
    const target = invoices.find((inv) => inv.id === id)
    if (!target) return

    const wasStatus = target.status
    const timeStr = formatNowShort()

    if (decision === 'approve') {
      updateInvoice(id, {
        status: 'verified',
        statusLabel: 'Verified',
        statusNote: 'Clerk-verified and cleared for posting.',
        reviewStatus: 'Approved',
      })
      setRecentUploads((prev) =>
        prev.map((u) =>
          u.id === id
            ? {
                ...u,
                status: 'verified',
                statusLabel: 'Verified',
                note: `Clerk-verified on ${id}.`,
                actionLabel: 'Inspect',
              }
            : u,
        ),
      )
      setCounts((prev) => ({
        ...prev,
        verified: wasStatus === 'verified' ? prev.verified : prev.verified + 1,
        awaitingReview:
          wasStatus === 'needs_review' ? Math.max(0, prev.awaitingReview - 1) : prev.awaitingReview,
        duplicates: wasStatus === 'duplicate' ? Math.max(0, prev.duplicates - 1) : prev.duplicates,
      }))
      setActivity((prev) => [
        {
          id: `act-${Date.now()}`,
          time: timeStr,
          title: `${id} verified by Accounts Team`,
          detail: `${target.vendorName} (${formatCurrency(target.total)})`,
          invoiceId: id,
        },
        ...prev,
      ])
    } else if (decision === 'duplicate') {
      updateInvoice(id, {
        status: 'duplicate',
        statusLabel: 'Duplicate detected',
        statusNote: `Held as duplicate of ${target.duplicateOf || 'prior invoice'}.`,
        reviewStatus: 'Held',
      })
      setRecentUploads((prev) =>
        prev.map((u) =>
          u.id === id
            ? {
                ...u,
                status: 'duplicate',
                statusLabel: 'Duplicate detected',
                note: `Flagged duplicate on ${id}.`,
              }
            : u,
        ),
      )
      setCounts((prev) => ({
        ...prev,
        duplicates: wasStatus === 'duplicate' ? prev.duplicates : prev.duplicates + 1,
        awaitingReview:
          wasStatus === 'needs_review' ? Math.max(0, prev.awaitingReview - 1) : prev.awaitingReview,
        verified: wasStatus === 'verified' ? Math.max(0, prev.verified - 1) : prev.verified,
      }))
      setActivity((prev) => [
        {
          id: `act-${Date.now()}`,
          time: timeStr,
          title: `Payment hold placed on ${id}`,
          detail: `Flagged as duplicate (${target.duplicateOf || 'manual flag'})`,
          invoiceId: id,
        },
        ...prev,
      ])
    }
  }

  const value = useMemo(
    () => ({
      invoices,
      recentUploads,
      activity,
      counts,
      costCentres: COST_CENTRES,
      selectedCostCentre,
      setSelectedCostCentre,
      getInvoice,
      addUploadedFiles,
      updateInvoice,
      setInvoiceDecision,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [invoices, recentUploads, activity, counts, selectedCostCentre],
  )

  return <InvoiceContext.Provider value={value}>{children}</InvoiceContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useInvoices() {
  const ctx = useContext(InvoiceContext)
  if (!ctx) throw new Error('useInvoices must be used inside InvoiceProvider')
  return ctx
}
