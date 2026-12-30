import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { InvoiceProvider } from './context/InvoiceContext'
import { AppShell } from './components/AppShell'
import { OverviewPage } from './pages/OverviewPage'
import { UploadPage } from './pages/UploadPage'
import { RecordsPage } from './pages/RecordsPage'
import { ReviewPage } from './pages/ReviewPage'
import { ReportPage } from './pages/ReportPage'
import { ActivityPage } from './pages/ActivityPage'
import { SettingsPage } from './pages/SettingsPage'

export default function App() {
  return (
    <InvoiceProvider>
      <BrowserRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/invoices" element={<RecordsPage />} />
            <Route path="/invoices/:id/review" element={<ReviewPage />} />
            <Route path="/invoices/:id/report" element={<ReportPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </BrowserRouter>
    </InvoiceProvider>
  )
}
