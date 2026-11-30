import { motion } from 'framer-motion';
import {
  Building2,
  ClipboardCheck,
  FileText,
  Layers,
  Map as MapIcon,
  Palette,
  Receipt,
  Search,
  Settings,
  Menu,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Badge } from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { ARCHITECTURAL_TRANSITION, cn } from '@/lib/utils';

interface NavItem {
  label: string;
  to: string;
  icon: typeof Palette;
  phaseBadge?: string;
  disabled?: boolean;
}

const FOUNDATION_NAV: NavItem[] = [
  {
    label: 'Design System',
    to: '/design-system',
    icon: Palette,
    phaseBadge: 'P0',
  },
];

const UPCOMING_NAV: NavItem[] = [
  { label: 'Spatial Map', to: '/map', icon: MapIcon, phaseBadge: 'P2', disabled: true },
  { label: 'Assets & Units', to: '/assets', icon: Building2, phaseBadge: 'P1', disabled: true },
  { label: 'Contracts', to: '/contracts', icon: FileText, phaseBadge: 'P3', disabled: true },
  { label: 'Billing Ledger', to: '/billing', icon: Receipt, phaseBadge: 'P3', disabled: true },
  {
    label: 'Tenant Onboarding',
    to: '/onboarding',
    icon: ClipboardCheck,
    phaseBadge: 'P4',
    disabled: true,
  },
];

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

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
              className="flex h-8 items-center justify-between rounded-md px-2.5 text-[13px] text-[var(--text-muted)] opacity-65 select-none"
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
        {renderNavSection('Foundation', FOUNDATION_NAV)}
        {renderNavSection('Operations (Scheduled)', UPCOMING_NAV)}
      </nav>

      {/* Sidebar Footer */}
      <div className="border-t border-[var(--border-subtle)] p-3">
        <div className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
          <div className="min-w-0">
            <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
              GKP · Sudirman
            </div>
            <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
              SRID 4326 · Phase 0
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
      <aside className="hidden w-[240px] shrink-0 border-r border-[var(--border-subtle)] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[var(--brand-primary)]/20 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-[260px] border-r border-[var(--border-subtle)] shadow-md">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar — Exact 56px (h-14) height matching DESIGN_SYSTEM.md §5 */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 lg:px-6">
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
                Design System Verification
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative hidden md:block w-60">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                readOnly
                value=""
                placeholder="Quick jump (Phase 1)..."
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-8 pr-11 text-[12px] text-[var(--text-secondary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 font-mono-data text-[10px] text-[var(--text-muted)]">
                ⌘K
              </kbd>
            </div>

            <Badge variant="outline" className="font-mono-data">
              PHASE 0
            </Badge>

            <div className="flex items-center gap-2 border-l border-[var(--border-subtle)] pl-3">
              <div className="flex size-7 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] font-mono-data text-[11px] font-semibold text-[var(--text-primary)]">
                BS
              </div>
              <div className="hidden sm:block leading-tight">
                <div className="text-[12px] font-medium text-[var(--text-primary)]">
                  Budi Santoso
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">Admin</div>
              </div>
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 lg:p-6">
          <div className="mx-auto max-w-[1200px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
