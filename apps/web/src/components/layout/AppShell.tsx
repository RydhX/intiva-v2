import { motion } from 'framer-motion';
import {
  Building2,
  ClipboardCheck,
  FileText,
  Layers,
  LogOut,
  Map as MapIcon,
  Menu,
  Palette,
  Receipt,
  Settings,
  X,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/status-badge';
import { useAuth } from '@/contexts/AuthContext';
import { ARCHITECTURAL_TRANSITION, cn } from '@/lib/utils';

interface NavItem {
  label: string;
  to: string;
  icon: typeof Palette;
  phaseBadge?: string;
  disabled?: boolean;
}

const OPERATIONS_NAV: NavItem[] = [
  { label: 'Spatial Map', to: '/map', icon: MapIcon },
  { label: 'Assets & Units', to: '/assets', icon: Building2 },
];

const UPCOMING_NAV: NavItem[] = [
  { label: 'Contracts', to: '/contracts', icon: FileText, phaseBadge: 'P2', disabled: true },
  { label: 'Billing Ledger', to: '/billing', icon: Receipt, phaseBadge: 'P2', disabled: true },
  {
    label: 'Tenant Onboarding',
    to: '/onboarding',
    icon: ClipboardCheck,
    phaseBadge: 'P3',
    disabled: true,
  },
];

const SYSTEM_NAV: NavItem[] = [
  {
    label: 'Design System',
    to: '/design-system',
    icon: Palette,
    phaseBadge: 'UI',
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/map': 'Spatial Floorplan Workspace',
  '/assets': 'Polymorphic Asset Directory',
  '/design-system': 'Design System Reference',
};

interface AppShellProps {
  children: ReactNode;
  /** Full-viewport mode for `/map` (`h-[calc(100vh-56px)]` with no outer padding) */
  fullBleed?: boolean;
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function AppShell({ children, fullBleed = false }: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const pageBreadcrumb = ROUTE_TITLES[location.pathname] ?? 'Workspace';

  const renderNavSection = (title: string, items: NavItem[]) => (
    <div className="space-y-1">
      <div className="px-2.5 pb-1 type-micro-label">{title}</div>
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = location.pathname === item.to;

        if (item.disabled) {
          return (
            <div
              key={item.to}
              aria-disabled="true"
              className="flex h-8 items-center justify-between rounded-md px-2.5 text-[13px] text-[var(--text-muted)] opacity-60 select-none"
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="size-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.phaseBadge && (
                <span className="font-mono-data text-[10px] rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[var(--text-muted)]">
                  {item.phaseBadge}
                </span>
              )}
            </div>
          );
        }

        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => setMobileMenuOpen(false)}
            className={cn(
              'relative flex h-8 items-center justify-between rounded-md px-2.5 text-[13px] font-medium transition-colors',
              isActive
                ? 'text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
            )}
          >
            {isActive && (
              <motion.span
                layoutId="sidebar-active-pill"
                transition={ARCHITECTURAL_TRANSITION}
                className="absolute inset-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
              />
            )}
            <span className="relative z-10 flex items-center gap-2.5 truncate">
              <Icon
                className={cn(
                  'size-4 shrink-0',
                  isActive ? 'text-[var(--brand-accent)]' : 'text-[var(--text-muted)]',
                )}
              />
              <span className="truncate">{item.label}</span>
            </span>
            {item.phaseBadge && (
              <span className="relative z-10 font-mono-data text-[10px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                {item.phaseBadge}
              </span>
            )}
          </NavLink>
        );
      })}
    </div>
  );

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--bg-surface)]">
      {/* Brand Header (56px height matching Topbar) */}
      <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-md border border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--bg-surface)]">
            <Layers className="size-4" />
          </div>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              INTIVA <span className="font-mono-data text-[11px] text-[var(--text-muted)]">v2</span>
            </div>
            <div className="text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Spatial Asset OS
            </div>
          </div>
        </div>
        <Button
          variant="ghost"
          size="compactIcon"
          className="lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
        >
          <X className="size-4" />
        </Button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        {renderNavSection('Spatial & Assets', OPERATIONS_NAV)}
        {renderNavSection('Commercial (Scheduled)', UPCOMING_NAV)}
        {renderNavSection('System', SYSTEM_NAV)}
      </nav>

      {/* Sidebar Footer */}
      <div className="border-t border-[var(--border-subtle)] p-3">
        <div className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
          <div className="min-w-0">
            <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
              PT INTI · Bandung
            </div>
            <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
              SRID 4326 · PostGIS
            </div>
          </div>
          <Settings className="size-3.5 shrink-0 text-[var(--text-muted)]" />
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden w-[232px] shrink-0 border-r border-[var(--border-subtle)] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[var(--brand-primary)]/20 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-[256px] border-r border-[var(--border-subtle)] shadow-md">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar — Exact 56px (h-14) height matching DESIGN_SYSTEM.md §5 */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="outline"
              size="compactIcon"
              className="lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="size-4" />
            </Button>
            <div className="flex items-center gap-2 text-[13px] min-w-0">
              <span className="text-[var(--text-muted)] hidden sm:inline">INTIVA v2</span>
              <span className="text-[var(--border-strong)] hidden sm:inline">/</span>
              <span className="font-medium text-[var(--text-primary)] truncate">
                {pageBreadcrumb}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {user && (
              <Badge variant="outline" className="font-mono-data uppercase">
                {user.role}
              </Badge>
            )}

            {user && (
              <div className="flex items-center gap-2.5 border-l border-[var(--border-subtle)] pl-3">
                <div className="flex size-7 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] font-mono-data text-[11px] font-semibold text-[var(--text-primary)]">
                  {getInitials(user.fullName)}
                </div>
                <div className="hidden sm:block leading-tight">
                  <div className="text-[12px] font-medium text-[var(--text-primary)]">
                    {user.fullName}
                  </div>
                  <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                    {user.email}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="compactIcon"
                  onClick={() => void handleLogout()}
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="size-3.5" />
                </Button>
              </div>
            )}
          </div>
        </header>

        {/* Page Viewport */}
        {fullBleed ? (
          <main className="h-[calc(100vh-56px)] w-full overflow-hidden">{children}</main>
        ) : (
          <main className="flex-1 p-4 lg:p-6">
            <div className="mx-auto max-w-[1280px]">{children}</div>
          </main>
        )}
      </div>
    </div>
  );
}
