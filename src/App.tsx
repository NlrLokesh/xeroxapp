import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { SettingsProvider } from './contexts/SettingsContext';
import { DocumentProvider } from './contexts/DocumentContext';
import HomePage from './pages/HomePage';
import EnhancePage from './pages/EnhancePage';
import CopiesPage from './pages/CopiesPage';
import PrinterPage from './pages/PrinterPage';
import PrintPreviewPage from './pages/PrintPreviewPage';
import SettingsPage from './pages/SettingsPage';
import CustomerPortalPage from './pages/CustomerPortalPage';
import BottomNav from './components/layout/BottomNav';

export default function App() {
  return (
    <SettingsProvider>
      <DocumentProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <div className="min-h-screen bg-navy-900 text-white overflow-x-clip">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/edit" element={<EnhancePage />} />
              <Route path="/copies" element={<CopiesPage />} />
              <Route path="/connect" element={<PrinterPage />} />
              <Route path="/print" element={<PrintPreviewPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/send" element={<CustomerPortalPage />} />
              {/* Legacy redirects */}
              <Route path="/upload" element={<Navigate to="/" replace />} />
              <Route path="/enhance" element={<Navigate to="/edit" replace />} />
              <Route path="/print-settings" element={<Navigate to="/copies" replace />} />
              <Route path="/printer" element={<Navigate to="/connect" replace />} />
              <Route path="/print-preview" element={<Navigate to="/print" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <BottomNav />
          </div>
        </BrowserRouter>
      </DocumentProvider>
    </SettingsProvider>
  );
}
