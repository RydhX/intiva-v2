import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { DesignSystemPage } from '@/pages/DesignSystemPage';

export function App() {
  return (
    <BrowserRouter>
      <AppShell>
        <Routes>
          <Route path="/design-system" element={<DesignSystemPage />} />
          <Route path="*" element={<Navigate to="/design-system" replace />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}
