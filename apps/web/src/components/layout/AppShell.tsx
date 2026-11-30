import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2,
  ChevronDown,
  ClipboardCheck,
  FileText,
  Home,
  Layers,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Palette,
  Receipt,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { NotificationsBell } from '@/components/layout/NotificationsBell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/status-badge';
import { useAuth } from '@/contexts/AuthContext';
import { ARCHITECTURAL_TRANSITION, cn } from '@/lib/utils';

interface NavItem {
  label: string;
  to: string;
  icon: typeof Palette;
  description?: string;
}

const COMMERCIAL_SUBNAV: NavItem[] = [
  {
    label: 'Tenants',
    to: '/tenants',
    icon: Users,
    description: 'Corporate lessees & PIC directory',
  },
  {
    label: 'Contracts',
    to: '/contracts',
    icon: FileText,
    description: 'Row-locked spatial lease allocations',
  },
  {
    label: 'Billing',
    to: '/billing',
    icon: Receipt,
    description: 'IDR invoices & payment ledger',
  },
];

const CLIENT_NAV: NavItem[] = [
  { label: 'Portal', to: '/portal', icon: Home },
  { label: 'Contracts', to: '/contracts', icon: FileText },
  { label: 'Billing', to: '/billing', icon: Receipt },
  { label: 'Onboarding', to: '/onboarding', icon: ClipboardCheck },
];

interface AppShellProps {
  children: ReactNode;
  /** Framed full-viewport mode for `/map` (`h-[calc(100vh-88px)]`) */
  fullBleed?: boolean;
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function isRouteMatch(pathname: string, target: string): boolean {
  if (target === '/') return pathname === '/';
  if (target === '/portal') return pathname === '/portal' || pathname === '/';
  return pathname === target || pathname.startsWith(`${target}/`);
}

export function AppShell({ children, fullBleed = false }: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commercialOpen, setCommercialOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  const commercialRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);

  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const isClient = user?.role === 'client';
  const isAdmin = user?.role === 'admin';

  // Global Cmd+K / Ctrl+K listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close popovers on route change or outside click
  useEffect(() => {
    setCommercialOpen(false);
    setProfileOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (commercialRef.current && !commercialRef.current.contains(e.target as Node)) {
        setCommercialOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const activeCommercialItem = COMMERCIAL_SUBNAV.find((item) =>
    isRouteMatch(location.pathname, item.to),
  );
  const isCommercialActive = !isClient && Boolean(activeCommercialItem);

  const railItems: NavItem[] = isClient
    ? CLIENT_NAV
    : [
        { label: 'Dashboard', to: '/', icon: LayoutDashboard },
        { label: 'Spatial Map', to: '/map', icon: MapIcon },
        { label: 'Assets', to: '/assets', icon: Building2 },
        { label: 'Tenants', to: '/tenants', icon: Users },
        { label: 'Contracts', to: '/contracts', icon: FileText },
        { label: 'Billing', to: '/billing', icon: Receipt },
        { label: 'Onboarding', to: '/onboarding', icon: ClipboardCheck },
        ...(isAdmin ? [{ label: 'Accounts', to: '/accounts', icon: ShieldCheck }] : []),
        { label: 'Design System', to: '/design-system', icon: Palette },
      ];

  const renderTopPillLink = (item: NavItem) => {
    const active = isRouteMatch(location.pathname, item.to);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        className={cn(
          'relative inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 xl:px-4 text-[13.5px] font-medium transition-colors',
          active ? 'text-white' : 'text-[var(--text-secondary)] hover:text-[var(--ink)]',
        )}
      >
        {active && (
          <motion.span
            layoutId="topbar-active-pill"
            transition={ARCHITECTURAL_TRANSITION}
            className="absolute inset-0 rounded-full bg-[var(--ink)] shadow-[0_4px_12px_rgba(14,15,18,0.18)]"
          />
        )}
        <span className="relative z-10 whitespace-nowrap">{item.label}</span>
      </NavLink>
    );
  };

  return (
    <div className="flex min-h-screen w-full flex-col text-[var(--ink)]">
      {/* =====================================================================
          TOP BAR (72px): Brand Mark | Floating Pill Navbar | Cmd+K + Bell + Profile
          ===================================================================== */}
      <header className="sticky top-0 z-40 flex h-[72px] shrink-0 items-center justify-between gap-3 px-4 lg:px-8">
        {/* Left: Mobile Trigger + Brand Mark */}
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="icon"
            className="lg:hidden border-black/[0.08] bg-white/88 backdrop-blur-md"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="size-4" />
          </Button>

          <Link
            to={isClient ? '/portal' : '/'}
            className="group flex items-center gap-2.5 rounded-full border border-black/[0.06] bg-white/85 py-1.5 pl-2 pr-3.5 shadow-[0_4px_18px_rgba(14,15,18,0.04)] backdrop-blur-md transition-all hover:bg-white"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-[var(--ink)] text-white">
              <Layers className="size-4" />
            </span>
            <span className="text-[14.5px] font-semibold tracking-[-0.03em] text-[var(--ink)]">
              INTIVA
            </span>
            <span className="font-mono-data rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
              v2
            </span>
          </Link>
        </div>

        {/* Center: Floating Pill Navigation Bar (Scoped strictly by RBAC role) */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-1 rounded-full border border-black/[0.06] bg-white/88 p-1.5 shadow-[0_8px_28px_rgba(14,15,18,0.05)] backdrop-blur-xl"
        >
          {isClient ? (
            CLIENT_NAV.map((item) => renderTopPillLink(item))
          ) : (
            <>
              {renderTopPillLink({ label: 'Dashboard', to: '/', icon: LayoutDashboard })}
              {renderTopPillLink({ label: 'Spatial Map', to: '/map', icon: MapIcon })}
              {renderTopPillLink({ label: 'Assets', to: '/assets', icon: Building2 })}

              {/* Commercial Pill Dropdown (Tenants / Contracts / Billing) */}
              <div ref={commercialRef} className="relative">
                <button
                  type="button"
                  onClick={() => setCommercialOpen((v) => !v)}
                  aria-expanded={commercialOpen}
                  aria-haspopup="menu"
                  className={cn(
                    'relative inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 xl:px-4 text-[13.5px] font-medium transition-colors cursor-pointer',
                    isCommercialActive
                      ? 'text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--ink)]',
                  )}
                >
                  {isCommercialActive && (
                    <motion.span
                      layoutId="topbar-active-pill"
                      transition={ARCHITECTURAL_TRANSITION}
                      className="absolute inset-0 rounded-full bg-[var(--ink)] shadow-[0_4px_12px_rgba(14,15,18,0.18)]"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5 whitespace-nowrap">
                    <span>
                      {activeCommercialItem
                        ? `Commercial · ${activeCommercialItem.label}`
                        : 'Commercial'}
                    </span>
                    <ChevronDown
                      className={cn(
                        'size-3.5 shrink-0 transition-transform duration-150',
                        commercialOpen && 'rotate-180',
                      )}
                    />
                  </span>
                </button>

                <AnimatePresence>
                  {commercialOpen && (
                    <motion.div
                      role="menu"
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.98 }}
                      transition={ARCHITECTURAL_TRANSITION}
                      className="absolute left-1/2 top-12 z-50 w-[320px] -translate-x-1/2 rounded-[20px] border border-black/[0.08] bg-white/95 p-2 shadow-[0_20px_50px_rgba(14,15,18,0.14)] backdrop-blur-2xl"
                    >
                      {COMMERCIAL_SUBNAV.map((sub) => {
                        const SubIcon = sub.icon;
                        const subActive = isRouteMatch(location.pathname, sub.to);
                        return (
                          <Link
                            key={sub.to}
                            to={sub.to}
                            role="menuitem"
                            className={cn(
                              'flex items-center gap-3 rounded-[14px] px-3 py-2.5 transition-colors',
                              subActive
                                ? 'bg-[var(--ink)] text-white'
                                : 'text-[var(--ink)] hover:bg-black/[0.04]',
                            )}
                          >
                            <span
                              className={cn(
                                'flex size-8 shrink-0 items-center justify-center rounded-full',
                                subActive
                                  ? 'bg-white/15 text-white'
                                  : 'bg-black/[0.04] text-[var(--text-secondary)]',
                              )}
                            >
                              <SubIcon className="size-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-semibold leading-tight">
                                {sub.label}
                              </div>
                              <div
                                className={cn(
                                  'mt-0.5 truncate text-[11.5px]',
                                  subActive ? 'text-white/75' : 'text-[var(--text-muted)]',
                                )}
                              >
                                {sub.description}
                              </div>
                            </div>
                          </Link>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {renderTopPillLink({
                label: 'Onboarding',
                to: '/onboarding',
                icon: ClipboardCheck,
              })}

              {isAdmin &&
                renderTopPillLink({
                  label: 'Accounts',
                  to: '/accounts',
                  icon: ShieldCheck,
                })}
            </>
          )}
        </nav>

        {/* Right: Search ⌘K Pill Trigger + Circular Bell + Profile / Sign-out */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="cmdk-trigger"
            onClick={() => setCommandOpen(true)}
            aria-label="Search or jump (Command+K)"
            className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-black/[0.08] bg-white/88 px-3.5 text-[13px] text-[var(--text-secondary)] shadow-[0_4px_16px_rgba(14,15,18,0.04)] backdrop-blur-md transition-all hover:border-black/[0.18] hover:bg-white hover:text-[var(--ink)] cursor-pointer"
          >
            <Search className="size-3.5 shrink-0 text-[var(--text-muted)]" />
            <span className="hidden xl:inline">Search or jump...</span>
            <span className="hidden md:inline xl:hidden">Search...</span>
            <kbd className="font-mono-data rounded-full border border-black/[0.08] bg-black/[0.04] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--ink)]">
              ⌘K
            </kbd>
          </button>

          {user && <NotificationsBell />}

          {user && (
            <div ref={profileRef} className="relative flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                aria-expanded={profileOpen}
                aria-label="Account profile menu"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-black/[0.08] bg-white/88 py-1 pl-1.5 pr-3 shadow-[0_4px_16px_rgba(14,15,18,0.04)] backdrop-blur-md transition-all hover:border-black/[0.18] hover:bg-white cursor-pointer"
              >
                <span className="relative flex size-7 items-center justify-center rounded-full bg-[var(--ink)] font-mono-data text-[11px] font-semibold text-white">
                  {getInitials(user.fullName)}
                  <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-white bg-[var(--emerald)]" />
                </span>
                <span className="hidden sm:block max-w-[116px] truncate text-[13px] font-medium text-[var(--ink)]">
                  {user.fullName.split(' ')[0]}
                </span>
                <span className="hidden sm:inline-block font-mono-data rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-secondary)]">
                  {user.role}
                </span>
                <ChevronDown className="size-3.5 text-[var(--text-muted)]" />
              </button>

              <Button
                variant="outline"
                size="icon"
                onClick={() => void handleLogout()}
                title="Sign out"
                aria-label="Sign out"
                className="border-black/[0.08] bg-white/88 shadow-[0_4px_16px_rgba(14,15,18,0.04)] backdrop-blur-md"
              >
                <LogOut className="size-4" />
              </Button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.98 }}
                    transition={ARCHITECTURAL_TRANSITION}
                    className="absolute right-0 top-12 z-50 w-[264px] rounded-[20px] border border-black/[0.08] bg-white/95 p-4 shadow-[0_20px_50px_rgba(14,15,18,0.14)] backdrop-blur-2xl"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[14px] font-semibold text-[var(--ink)]">
                          {user.fullName}
                        </div>
                        <div className="font-mono-data truncate text-[11.5px] text-[var(--text-muted)]">
                          {user.email}
                        </div>
                      </div>
                      <Badge variant="accent" className="font-mono-data uppercase">
                        {user.role}
                      </Badge>
                    </div>

                    <div className="mt-3 space-y-1 border-t border-black/[0.06] pt-3">
                      {!isClient && (
                        <Link
                          to="/design-system"
                          className="flex items-center gap-2.5 rounded-full px-3 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--ink)]"
                        >
                          <Palette className="size-4" />
                          Design System Tokens
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleLogout()}
                        className="flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-[13px] font-medium text-[var(--brand-danger-text)] hover:bg-[var(--brand-danger-surface)] cursor-pointer"
                      >
                        <LogOut className="size-4" />
                        Sign out of workspace
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-[#0E0F12]/25 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={ARCHITECTURAL_TRANSITION}
              className="relative z-10 m-3 flex w-[280px] flex-col rounded-[20px] border border-black/[0.08] bg-white/95 p-5 shadow-[0_24px_60px_rgba(14,15,18,0.18)] backdrop-blur-2xl"
            >
              <div className="flex items-center justify-between pb-4 border-b border-black/[0.06]">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-full bg-[var(--ink)] text-white">
                    <Layers className="size-4" />
                  </span>
                  <span className="text-[15px] font-semibold tracking-[-0.03em]">INTIVA v2</span>
                </div>
                <Button
                  variant="ghost"
                  size="compactIcon"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation"
                >
                  <X className="size-4" />
                </Button>
              </div>
              <nav className="mt-4 flex-1 space-y-1.5 overflow-y-auto">
                {railItems.map((item) => {
                  const Icon = item.icon;
                  const active = isRouteMatch(location.pathname, item.to);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={cn(
                        'flex h-10 items-center gap-3 rounded-full px-4 text-[14px] font-medium transition-colors',
                        active
                          ? 'bg-[var(--ink)] text-white'
                          : 'text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--ink)]',
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          BODY WORKSPACE: Slim Floating Left Icon Rail + Page / Map Canvas
          ===================================================================== */}
      <div className="flex min-w-0 flex-1">
        {/* Slim Left Floating Icon Rail (w-14, hidden on mobile) */}
        <aside
          aria-label="Quick module rail"
          className="relative z-40 hidden lg:flex w-[80px] shrink-0 justify-center overflow-visible pl-4 pr-2 pt-2 pb-6"
        >
          <div className="sticky top-[88px] z-40 flex h-fit w-14 flex-col items-center gap-1.5 overflow-visible rounded-full border border-black/[0.06] bg-white/85 p-2 shadow-[0_8px_30px_rgba(14,15,18,0.05)] backdrop-blur-md">
            {railItems.map((item) => {
              const Icon = item.icon;
              const active = isRouteMatch(location.pathname, item.to);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  aria-label={item.label}
                  className={cn(
                    'group relative flex size-10 items-center justify-center rounded-full transition-colors hover:z-50 focus-visible:z-50',
                    active
                      ? 'text-white'
                      : 'text-[var(--text-muted)] hover:bg-black/[0.05] hover:text-[var(--ink)]',
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="rail-active-circle"
                      transition={ARCHITECTURAL_TRANSITION}
                      className="absolute inset-0 rounded-full bg-[var(--ink)] shadow-[0_4px_12px_rgba(14,15,18,0.2)]"
                    />
                  )}
                  <Icon className="relative z-10 size-4" />
                  <span className="pointer-events-none absolute left-[54px] top-1/2 z-50 hidden -translate-y-1/2 whitespace-nowrap rounded-full bg-[var(--ink)] px-3 py-1 text-[11.5px] font-medium text-white shadow-[0_8px_20px_rgba(14,15,18,0.22)] group-hover:block group-focus-visible:block">
                    {item.label}
                  </span>
                </NavLink>
              );
            })}
          </div>
        </aside>

        {/* Main Viewport */}
        {fullBleed ? (
          <main className="relative z-0 h-[calc(100vh-88px)] min-w-0 flex-1 px-4 pb-4 lg:pl-2 lg:pr-8">
            <div className="relative z-10 h-full w-full overflow-hidden rounded-[20px] border border-black/[0.08] bg-white/75 shadow-[0_12px_40px_rgba(14,15,18,0.06)]">
              {children}
            </div>
          </main>
        ) : (
          <main className="relative z-0 min-w-0 flex-1 p-6 lg:py-8 lg:pr-8 lg:pl-4">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={ARCHITECTURAL_TRANSITION}
              className="mx-auto max-w-[1400px]"
            >
              {children}
            </motion.div>
          </main>
        )}
      </div>

      {/* Global Cmd+K / Ctrl+K Command Palette */}
      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </div>
  );
}
