import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { AppShell } from '@/components/layout/AppShell';
import { AuthProvider } from '@/contexts/AuthContext';
import { AssetsDirectoryPage } from '@/pages/AssetsDirectoryPage';
import { DesignSystemPage } from '@/pages/DesignSystemPage';
import { LoginPage } from '@/pages/LoginPage';
import { MapWorkspacePage } from '@/pages/MapWorkspacePage';

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/map"
            element={
              <ProtectedRoute>
                <AppShell fullBleed>
                  <MapWorkspacePage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/assets"
            element={
              <ProtectedRoute>
                <AppShell>
                  <AssetsDirectoryPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/design-system"
            element={
              <ProtectedRoute>
                <AppShell>
                  <DesignSystemPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/map" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
