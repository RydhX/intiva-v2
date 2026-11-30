import type { UserRole } from '@intiva/shared';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: readonly UserRole[];
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)]">
        <div className="flex flex-col items-center gap-3">
          <div className="size-7 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--brand-primary)]" />
          <span className="font-mono-data text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
            Verifying Session
          </span>
        </div>
      </div>
    );
  }

  if (!user) {
    const redirectTo = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${redirectTo}`} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const fallback = user.role === 'client' ? '/portal' : '/';
    return <Navigate to={fallback} replace />;
  }

  return <>{children}</>;
}
