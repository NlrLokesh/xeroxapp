import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { SettingsProvider } from './contexts/SettingsContext';
import { DocumentProvider } from './contexts/DocumentContext';
import HomePage from './pages/HomePage';
import UploadPage from './pages/UploadPage';
import EnhancePage from './pages/EnhancePage';
import PrintSettingsPage from './pages/PrintSettingsPage';
import PrinterPage from './pages/PrinterPage';
import PrintPreviewPage from './pages/PrintPreviewPage';
import SettingsPage from './pages/SettingsPage';
import BottomNav from './components/layout/BottomNav';

export default function App() {
  return (
    <SettingsProvider>
      <DocumentProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <div className="min-h-screen bg-navy-900 text-white overflow-x-hidden">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/upload" element={<UploadPage />} />
              <Route path="/enhance" element={<EnhancePage />} />
              <Route path="/print-settings" element={<PrintSettingsPage />} />
              <Route path="/printer" element={<PrinterPage />} />
              <Route path="/print-preview" element={<PrintPreviewPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <BottomNav />
          </div>
        </BrowserRouter>
      </DocumentProvider>
    </SettingsProvider>
  );
}
