import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  BadgeCheck,
  Copy,
  FileSearch,
  FileUp,
  History,
  LayoutGrid,
  Menu,
  PanelLeft,
  Plus,
  ReceiptText,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useInvoices } from '../context/InvoiceContext'

export function AppShell({ children }) {
  const { pathname, search } = useLocation()
  const {
    counts,
    costCentres,
    selectedCostCentre,
    setSelectedCostCentre,
    backendOnline,
    error: backendError,
    refresh,
  } = useInvoices()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [batchFilter, setBatchFilter] = useState('')

  const isReviewOrReport =
    pathname.includes('/review') || pathname.includes('/report')

  const activeKey = useMemo(() => {
    if (pathname === '/') return 'overview'
    if (pathname === '/upload') return 'upload'
    if (isReviewOrReport) return 'records'
    if (pathname === '/invoices') {
      const params = new URLSearchParams(search)
      const st = params.get('status')
      if (st === 'duplicate') return 'duplicates'
      if (st === 'verified') return 'verified'
      if (st === 'needs_review') return 'needs-review'
      return 'records'
    }
    if (pathname === '/activity') return 'activity'
    if (pathname === '/settings') return 'settings'
    return 'overview'
  }, [pathname, search, isReviewOrReport])

  const filteredCentres = useMemo(() => {
    const q = batchFilter.trim().toLowerCase()
    if (!q) return costCentres
    return costCentres.filter((c) => c.name.toLowerCase().includes(q))
  }, [batchFilter, costCentres])

  const navGroups = useMemo(
    () => ({
      workspace: [
        {
          key: 'overview',
          label: 'Overview',
          to: '/',
          icon: LayoutGrid,
          count: counts.overviewBadge,
          countTone: 'text-dark-on-surface-variant',
          activeCountTone: 'text-on-rail-surface',
        },
        {
          key: 'records',
          label: 'All Invoices',
          to: '/invoices',
          icon: ReceiptText,
          count: counts.totalProcessed,
          countTone: 'text-dark-on-surface-variant',
          activeCountTone: 'text-on-rail-surface',
        },
        {
          key: 'upload',
          label: 'Upload Invoice',
          to: '/upload',
          icon: FileUp,
        },
      ],
      verification: [
        {
          key: 'needs-review',
          label: 'Needs Review',
          to: '/invoices?status=needs_review',
          icon: FileSearch,
          count: counts.needsReviewStrict,
          countTone: 'text-[#E5B567]',
          activeCountTone: 'text-[#E5B567]',
        },
        {
          key: 'duplicates',
          label: 'Duplicates',
          to: '/invoices?status=duplicate',
          icon: Copy,
          count: counts.duplicates,
          countTone: 'text-[#E08B8B]',
          activeCountTone: 'text-[#E08B8B]',
        },
        {
          key: 'verified',
          label: 'Verified',
          to: '/invoices?status=verified',
          icon: BadgeCheck,
          count: counts.verified,
          countTone: 'text-[#6CC4A1]',
          activeCountTone: 'text-[#6CC4A1]',
        },
      ],
      audit: [
        {
          key: 'activity',
          label: 'Activity History',
          to: '/activity',
          icon: History,
        },
        {
          key: 'settings',
          label: 'Settings',
          to: '/settings',
          icon: Settings,
        },
      ],
    }),
    [counts],
  )

  const renderNavLink = (item) => {
    const Icon = item.icon
    const active = activeKey === item.key
    return (
      <Link
        key={item.key}
        to={item.to}
        onClick={() => setMobileMenuOpen(false)}
        aria-current={active ? 'page' : undefined}
        className={`flex items-center justify-between px-gutter-sm py-gutter-xs rounded-md transition-colors duration-state-change ease-state-change ${
          active
            ? 'bg-rail-active border border-[#3E424A] text-on-rail-surface'
            : 'text-[#D8D6CF] hover:bg-rail-active/60 hover:text-on-rail-surface border border-transparent'
        }`}
      >
        <span className="flex items-center gap-gutter-sm min-w-0">
          <Icon className="w-[15px] h-[15px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-label text-label-lg truncate">{item.label}</span>
        </span>
        {typeof item.count === 'number' ? (
          <span
            className={`font-label text-label-sm tabular-nums ${
              active ? item.activeCountTone : item.countTone
            }`}
          >
            {item.count}
          </span>
        ) : null}
      </Link>
    )
  }

  const renderSidebar = (isMobileDrawer = false) => (
    <aside
      aria-label="Workspace navigation"
      className="w-60 shrink-0 m-0 bg-rail-surface text-on-rail-surface border-r border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md h-screen overflow-y-auto"
    >
      {/* Brand Identity */}
      <div className="flex items-center justify-between gap-gutter-sm px-gutter-xs py-gutter-xs">
        <Link
          to="/"
          onClick={() => {
            if (isMobileDrawer) setMobileMenuOpen(false)
          }}
          className="flex items-center gap-gutter-sm min-w-0"
        >
          <div className="w-8 h-8 rounded-md bg-rail-active border border-[#3E424A] text-on-rail-surface flex items-center justify-center shrink-0">
            <ShieldCheck className="w-[16px] h-[16px]" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="font-title text-title-md text-on-rail-surface truncate">
              InvoiceGuard
            </div>
            <p className="font-body text-label-sm text-dark-on-surface-variant truncate">
              City Council AP
            </p>
          </div>
        </Link>
        <button
          type="button"
          aria-label="Toggle navigation panel"
          onClick={() => {
            if (isMobileDrawer) setMobileMenuOpen(false)
            else setSidebarOpen(false)
          }}
          className="w-7 h-7 rounded-sm text-dark-on-surface-variant hover:bg-rail-active hover:text-on-rail-surface flex items-center justify-center transition-colors duration-state-change ease-state-change shrink-0"
        >
          {isMobileDrawer ? (
            <X className="w-[15px] h-[15px]" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <PanelLeft className="w-[15px] h-[15px]" strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="border-t border-dark-outline-variant" />

      {/* Navigation Groups */}
      <nav aria-label="InvoiceGuard sections" className="flex flex-col gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <span className="px-gutter-sm font-label text-label-sm text-dark-on-surface-variant">
            Workspace
          </span>
          {navGroups.workspace.map(renderNavLink)}
        </div>

        <div className="border-t border-dark-outline-variant" />

        <div className="flex flex-col gap-gutter-xs">
          <span className="px-gutter-sm font-label text-label-sm text-dark-on-surface-variant">
            Verification
          </span>
          {navGroups.verification.map(renderNavLink)}
        </div>

        <div className="border-t border-dark-outline-variant" />

        <div className="flex flex-col gap-gutter-xs">
          <span className="px-gutter-sm font-label text-label-sm text-dark-on-surface-variant">
            Audit &amp; System
          </span>
          {navGroups.audit.map(renderNavLink)}
        </div>
      </nav>

      <div className="border-t border-dark-outline-variant" />

      {/* Cost Centres */}
      <div className="flex flex-col gap-gutter-sm mt-auto">
        <div className="flex items-center justify-between px-gutter-xs">
          <span className="font-label text-label-sm text-dark-on-surface-variant">
            Cost Centres
          </span>
          <button
            type="button"
            disabled
            aria-label="Add cost centre"
            title="Cost centres are populated automatically from invoice metadata"
            className="w-6 h-6 rounded-sm text-dark-on-surface-variant/50 cursor-not-allowed flex items-center justify-center"
          >
            <Plus className="w-[14px] h-[14px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <form
          role="search"
          onSubmit={(e) => e.preventDefault()}
          className="flex items-center rounded-md bg-[#25282D] border border-dark-outline-variant px-gutter-sm py-gutter-xs focus-within:border-[#5D6370] transition-colors duration-state-change ease-state-change"
        >
          <Search
            className="w-[14px] h-[14px] text-dark-on-surface-variant mr-gutter-xs shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="search"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            aria-label="Filter cost centres"
            placeholder="Filter batches..."
            className="w-full bg-transparent border-0 p-0 font-body text-body-md text-on-rail-surface placeholder:text-dark-on-surface-variant"
          />
        </form>

        <div className="flex flex-col divide-y divide-dark-outline-variant border-t border-dark-outline-variant">
          {filteredCentres.map((centre) => {
            const selected = selectedCostCentre === centre.id
            return (
              <button
                key={centre.id}
                type="button"
                onClick={() => setSelectedCostCentre(centre.id)}
                className={`flex items-center justify-between py-gutter-xs text-left transition-colors duration-state-change ease-state-change ${
                  selected
                    ? 'text-on-rail-surface font-medium'
                    : 'text-dark-on-surface-variant hover:text-on-rail-surface'
                }`}
              >
                <span
                  className={
                    centre.id === 'all' ? 'font-label text-label-sm' : 'font-body text-body-md'
                  }
                >
                  {centre.name}
                </span>
                <span
                  className={`font-body text-label-sm tabular-nums ${
                    centre.id === 'all' ? 'text-dark-on-surface-variant' : ''
                  }`}
                >
                  {centre.id === 'all' ? counts.totalProcessed : centre.count}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </aside>
  )

  return (
    <div className="min-h-screen w-full flex items-stretch gap-0 m-0 p-0 bg-light-background text-light-on-background">
      {/* Desktop: Warm light sidebar only, positioned at far left edge */}
      {sidebarOpen ? (
        <div className="hidden md:flex shrink-0 sticky top-0 h-screen">
          {renderSidebar(false)}
        </div>
      ) : null}

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-30 bg-[#1A1A1A]/30 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      {/* Mobile Drawer: Warm light sidebar only */}
      {mobileMenuOpen ? (
        <div className="fixed inset-y-0 left-0 z-40 flex md:hidden h-screen">
          {renderSidebar(true)}
        </div>
      ) : null}

      {/* Main Fluid Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact mobile header */}
        <div className="md:hidden flex items-center justify-between px-gutter-md py-gutter-sm bg-rail-surface text-on-rail-surface border-b border-dark-outline-variant">
          <Link to="/" className="flex items-center gap-gutter-sm">
            <div className="w-7 h-7 rounded-md bg-rail-active border border-[#3E424A] text-on-rail-surface flex items-center justify-center shrink-0">
              <ShieldCheck className="w-[15px] h-[15px]" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <span className="font-title text-title-md">InvoiceGuard</span>
          </Link>
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setMobileMenuOpen(true)}
            className="w-8 h-8 rounded-md flex items-center justify-center text-dark-on-surface-variant hover:bg-rail-active hover:text-on-rail-surface"
          >
            <Menu className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {!sidebarOpen ? (
          <div className="hidden md:flex items-center px-gutter-lg pt-gutter-md">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface transition-colors duration-state-change ease-state-change"
            >
              <PanelLeft className="w-[14px] h-[14px]" strokeWidth={1.75} aria-hidden="true" />
              <span>Show navigation</span>
            </button>
          </div>
        ) : null}

        <main className="flex-1 bg-light-background p-gutter-lg lg:p-gutter-xl flex flex-col gap-gutter-lg min-w-0">
          {backendOnline === false ? (
            <div
              role="alert"
              className="rounded-md bg-light-error-container border border-light-outline-variant border-l-2 border-l-light-error px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm"
            >
              <span className="font-body text-body-md text-light-on-error-container">
                {backendError || 'Backend API is unavailable. Start FastAPI on port 8000.'}
              </span>
              <button
                type="button"
                onClick={refresh}
                className="px-gutter-sm py-gutter-xs rounded-md bg-light-surface-container-highest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container transition-colors duration-state-change ease-state-change"
              >
                Retry connection
              </button>
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  )
}
