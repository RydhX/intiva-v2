import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { AppShell } from '@/components/layout/AppShell';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { AccountsPage } from '@/pages/AccountsPage';
import { AssetsDirectoryPage } from '@/pages/AssetsDirectoryPage';
import { BillingPage } from '@/pages/BillingPage';
import { ClientPortalPage } from '@/pages/ClientPortalPage';
import { ContractsPage } from '@/pages/ContractsPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { DesignSystemPage } from '@/pages/DesignSystemPage';
import { LoginPage } from '@/pages/LoginPage';
import { MapWorkspacePage } from '@/pages/MapWorkspacePage';
import { OnboardingDetailPage } from '@/pages/OnboardingDetailPage';
import { OnboardingPage } from '@/pages/OnboardingPage';
import { OnboardingWizardPage } from '@/pages/OnboardingWizardPage';
import { TenantDetailPage } from '@/pages/TenantDetailPage';
import { TenantsPage } from '@/pages/TenantsPage';

function RoleAwareHome() {
  const { user } = useAuth();
  if (user?.role === 'client') {
    return <ClientPortalPage />;
  }
  return <DashboardPage />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppShell>
                  <RoleAwareHome />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/portal"
            element={
              <ProtectedRoute allowedRoles={['client']}>
                <AppShell>
                  <ClientPortalPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/map"
            element={
              <ProtectedRoute allowedRoles={['admin', 'internal']}>
                <AppShell fullBleed>
                  <MapWorkspacePage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/assets"
            element={
              <ProtectedRoute allowedRoles={['admin', 'internal']}>
                <AppShell>
                  <AssetsDirectoryPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/tenants"
            element={
              <ProtectedRoute allowedRoles={['admin', 'internal']}>
                <AppShell>
                  <TenantsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/tenants/:id"
            element={
              <ProtectedRoute allowedRoles={['admin', 'internal']}>
                <AppShell>
                  <TenantDetailPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/contracts"
            element={
              <ProtectedRoute>
                <AppShell>
                  <ContractsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/billing"
            element={
              <ProtectedRoute>
                <AppShell>
                  <BillingPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/onboarding"
            element={
              <ProtectedRoute>
                <AppShell>
                  <OnboardingPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/onboarding/new"
            element={
              <ProtectedRoute allowedRoles={['admin', 'client']}>
                <AppShell>
                  <OnboardingWizardPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/onboarding/:id"
            element={
              <ProtectedRoute>
                <AppShell>
                  <OnboardingDetailPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/accounts"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AppShell>
                  <AccountsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/design-system"
            element={
              <ProtectedRoute allowedRoles={['admin', 'internal']}>
                <AppShell>
                  <DesignSystemPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
