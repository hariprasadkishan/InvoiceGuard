import { formatCurrency } from '../data/mockInvoices'

export function InvoiceDocumentSheet({ invoice, zoom = 100, rotation = 0, excerpt = false, flaggedCropNote }) {
  if (!invoice) return null

  const addressLines = (invoice.vendorAddressShort || invoice.vendorAddress || '').split('\n')
  const billToLines = (invoice.billTo || 'City Council Accounts Payable\n1221 SW 4th Ave, Rm 240').split('\n')
  const isPoFlagged =
    invoice.status === 'needs_review' ||
    invoice.fieldStatuses?.poNumber === 'uncertain'

  if (excerpt) {
    return (
      <div className="rounded-sm bg-light-surface-container-lowest border border-light-outline-variant document-sheet p-gutter-md flex flex-col gap-gutter-sm">
        <div className="flex items-start justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
          <div>
            <div className="font-title text-title-md text-light-on-surface">{invoice.vendorName}</div>
            <div className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
              TIN: {invoice.vendorTaxId}
            </div>
          </div>
          <div className="text-right">
            <div className="font-body text-label-sm text-light-on-surface tabular-nums">
              {invoice.id}
            </div>
            <div className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
              {invoice.invoiceDate}
            </div>
          </div>
        </div>

        <div
          className={`flex items-center justify-between gap-gutter-sm py-gutter-xs px-gutter-sm rounded-sm border ${
            isPoFlagged
              ? 'bg-warning-container border-warning text-on-warning-container'
              : 'bg-verified-container border-verified text-on-verified-container'
          }`}
        >
          <span className="font-label text-label-sm">
            {flaggedCropNote || (isPoFlagged ? 'Flagged crop · Faint stamp' : 'Verified crop · Clear print')}
          </span>
          <span className="font-body text-label-sm tabular-nums">{invoice.poNumber}</span>
        </div>

        <div className="flex items-center justify-between pt-gutter-xs border-t border-light-outline-variant">
          <span className="font-label text-label-sm text-light-on-surface-variant">
            Total due (document)
          </span>
          <span className="font-title text-title-md text-light-on-surface tabular-nums">
            {formatCurrency(invoice.total)}
          </span>
        </div>
      </div>
    )
  }

  return (
    <article
      aria-label="Supplier invoice document"
      style={{
        transform: `scale(${zoom / 100}) rotate(${rotation}deg)`,
      }}
      className="w-full rounded-sm bg-light-surface-container-lowest border border-light-outline-variant document-sheet p-gutter-lg flex flex-col gap-gutter-md transition-transform duration-state-change ease-state-change origin-top"
    >
      {/* Document Header */}
      <div className="flex items-start justify-between gap-gutter-md border-b border-light-outline-variant pb-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <div className="font-title text-title-md text-light-on-surface">{invoice.vendorName}</div>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            {addressLines.map((line, i) => (
              <span key={i}>
                {line}
                {i < addressLines.length - 1 ? <br /> : null}
              </span>
            ))}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant tabular-nums">
            TIN: {invoice.vendorTaxId}
          </p>
        </div>
        <div className="text-right flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">Tax invoice</span>
          <span className="font-title text-title-md text-light-on-surface tabular-nums">
            {invoice.id}
          </span>
        </div>
      </div>

      {/* Bill To & Dates */}
      <div className="grid grid-cols-12 gap-gutter-sm">
        <div className="col-span-5 flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">Bill to</span>
          <p className="font-body text-label-sm text-light-on-surface text-balance">
            {billToLines.map((line, i) => (
              <span key={i}>
                {line}
                {i < billToLines.length - 1 ? <br /> : null}
              </span>
            ))}
          </p>
        </div>
        <div className="col-span-7 flex flex-col gap-gutter-xs text-right">
          <div className="flex justify-end items-center gap-gutter-xs whitespace-nowrap">
            <span className="font-label text-label-sm text-light-on-surface-variant">
              Invoice date:
            </span>
            <span className="font-body text-label-sm text-light-on-surface tabular-nums">
              {invoice.invoiceDate}
            </span>
          </div>
          <div className="flex justify-end items-center gap-gutter-xs whitespace-nowrap">
            <span className="font-label text-label-sm text-light-on-surface-variant">
              Due date:
            </span>
            <span className="font-body text-label-sm text-light-on-surface tabular-nums">
              {invoice.dueDate}
            </span>
          </div>
          <div className="flex justify-end items-center gap-gutter-xs whitespace-nowrap">
            <span className="font-label text-label-sm text-light-on-surface-variant">PO ref:</span>
            <span
              className={`font-body text-label-sm tabular-nums px-gutter-xs rounded-sm ${
                isPoFlagged
                  ? 'text-on-warning-container bg-warning-container'
                  : 'text-light-on-surface bg-light-surface-container'
              }`}
            >
              {invoice.poNumber}
            </span>
          </div>
        </div>
      </div>

      {/* Line Items Table */}
      <div className="rounded-sm border border-light-outline-variant overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-light-surface-container border-b border-light-outline-variant">
              <th className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                Item description
              </th>
              <th className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right">
                Qty
              </th>
              <th className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right">
                Unit
              </th>
              <th className="py-gutter-sm px-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right">
                Amount
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant">
            {invoice.lineItems.map((item) => (
              <tr key={item.id}>
                <td className="py-gutter-sm px-gutter-sm font-body text-label-sm text-light-on-surface">
                  {item.description}
                </td>
                <td className="py-gutter-sm px-gutter-sm font-body text-label-sm text-light-on-surface text-right tabular-nums">
                  {item.qty}
                </td>
                <td className="py-gutter-sm px-gutter-sm font-body text-label-sm text-light-on-surface text-right tabular-nums">
                  {item.unitPrice}
                </td>
                <td className="py-gutter-sm px-gutter-sm font-body text-label-sm text-light-on-surface text-right tabular-nums">
                  {item.amount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Document Totals */}
      <div className="flex justify-end pt-gutter-xs">
        <div className="w-56 flex flex-col gap-gutter-xs">
          <div className="flex justify-between">
            <span className="font-body text-label-sm text-light-on-surface-variant">Subtotal</span>
            <span className="font-body text-label-sm text-light-on-surface tabular-nums">
              {formatCurrency(invoice.subtotal)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="font-body text-label-sm text-light-on-surface-variant">
              Tax ({invoice.taxRate.toFixed(1)}%)
            </span>
            <span className="font-body text-label-sm text-light-on-surface tabular-nums">
              {formatCurrency(invoice.tax)}
            </span>
          </div>
          <div className="border-t border-light-outline-variant pt-gutter-xs flex justify-between">
            <span className="font-label text-label-lg text-light-on-surface">Total due</span>
            <span className="font-title text-title-md text-light-on-surface tabular-nums">
              {formatCurrency(invoice.total)}
            </span>
          </div>
        </div>
      </div>

      {/* Remittance Note */}
      <div className="border-t border-light-outline-variant pt-gutter-sm flex items-center justify-between text-light-on-surface-variant">
        <span className="font-body text-label-sm">{invoice.contractNote}</span>
        <span className="font-body text-label-sm tabular-nums">Page 1 of 1</span>
      </div>
    </article>
  )
}
