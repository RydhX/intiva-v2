import {
  type AssetListItem,
  type ContractListItem,
  type InvoiceListItem,
  type TenantListItem,
  formatIdr,
} from '@intiva/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Building2,
  ClipboardCheck,
  CornerDownLeft,
  FileText,
  Home,
  LayoutDashboard,
  Map as MapIcon,
  MapPin,
  Palette,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  type CommercialStatusKey,
  CommercialStatusBadge,
  StatusBadge,
} from '@/components/ui/status-badge';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION, cn } from '@/lib/utils';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface PaletteActionItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  monoCode?: string;
  icon: typeof Search;
  assetStatus?: AssetListItem['displayStatus'];
  commercialStatus?: CommercialStatusKey;
  actionHint?: string;
  onSelect: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isClient = user?.role === 'client';
  const isAdmin = user?.role === 'admin';

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(false);

  const [assets, setAssets] = useState<AssetListItem[]>([]);
  const [tenants, setTenants] = useState<TenantListItem[]>([]);
  const [contracts, setContracts] = useState<ContractListItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // Live role-scoped entity search
  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    const trimmed = query.trim();

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        if (isClient) {
          const [ctrRes, invRes] = await Promise.all([
            api.listContracts({ search: trimmed || undefined, pageSize: 4 }),
            api.listInvoices({ search: trimmed || undefined, pageSize: 4 }),
          ]);
          if (cancelled) return;
          setContracts(ctrRes.items);
          setInvoices(invRes.items);
          setAssets([]);
          setTenants([]);
        } else {
          const [assetRes, tenantRes, ctrRes] = await Promise.all([
            api.listAssets({ search: trimmed || undefined, pageSize: 5 }),
            api.listTenants({ search: trimmed || undefined, pageSize: 4 }),
            api.listContracts({ search: trimmed || undefined, pageSize: 4 }),
          ]);
          if (cancelled) return;
          setAssets(assetRes.items);
          setTenants(tenantRes.items);
          setContracts(ctrRes.items);
          setInvoices([]);
        }
      } catch {
        // Non-blocking search fallback
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, user, isClient]);

  const routeItems = useMemo<PaletteActionItem[]>(() => {
    const go = (to: string) => () => {
      onClose();
      navigate(to);
    };

    const baseRoutes: PaletteActionItem[] = isClient
      ? [
          {
            id: 'route-portal',
            group: 'Workspace Navigation',
            title: 'Client Portal',
            subtitle: 'Scoped leased units, active agreements & statements',
            icon: Home,
            actionHint: 'Jump',
            onSelect: go('/portal'),
          },
          {
            id: 'route-contracts',
            group: 'Workspace Navigation',
            title: 'My Contracts',
            subtitle: 'Active & historical lease agreements',
            icon: FileText,
            actionHint: 'Jump',
            onSelect: go('/contracts'),
          },
          {
            id: 'route-billing',
            group: 'Workspace Navigation',
            title: 'My Invoices',
            subtitle: 'Billing statements & payment history',
            icon: Receipt,
            actionHint: 'Jump',
            onSelect: go('/billing'),
          },
          {
            id: 'route-onboarding',
            group: 'Workspace Navigation',
            title: 'My Onboarding',
            subtitle: 'Track 5-stage space applications',
            icon: ClipboardCheck,
            actionHint: 'Jump',
            onSelect: go('/onboarding'),
          },
          {
            id: 'route-onboarding-new',
            group: 'Workspace Navigation',
            title: 'New Space Application',
            subtitle: 'Launch 5-stage encrypted onboarding wizard',
            icon: Plus,
            actionHint: 'Start',
            onSelect: go('/onboarding/new'),
          },
        ]
      : [
          {
            id: 'route-dashboard',
            group: 'Workspace Navigation',
            title: 'Executive Dashboard',
            subtitle: 'Portfolio occupancy, collected revenue & risk telemetry',
            icon: LayoutDashboard,
            actionHint: 'Jump',
            onSelect: go('/'),
          },
          {
            id: 'route-map',
            group: 'Workspace Navigation',
            title: 'Spatial Map Workspace',
            subtitle: 'Dual-mode PT INTI Bandung Kawasan & GKP indoor SVG floorplans',
            icon: MapIcon,
            actionHint: 'Open Map',
            onSelect: go('/map'),
          },
          {
            id: 'route-assets',
            group: 'Workspace Navigation',
            title: 'Assets & Units Directory',
            subtitle: 'Spaces, facilities & equipment registry',
            icon: Building2,
            actionHint: 'Jump',
            onSelect: go('/assets'),
          },
          {
            id: 'route-tenants',
            group: 'Workspace Navigation',
            title: 'Commercial Tenants',
            subtitle: 'Corporate lessees, PIC contacts & leased footprint',
            icon: Users,
            actionHint: 'Jump',
            onSelect: go('/tenants'),
          },
          {
            id: 'route-contracts',
            group: 'Workspace Navigation',
            title: 'Lease Contracts & Allocations',
            subtitle: 'Row-locked spatial contracts & IDR schedules',
            icon: FileText,
            actionHint: 'Jump',
            onSelect: go('/contracts'),
          },
          {
            id: 'route-billing',
            group: 'Workspace Navigation',
            title: 'Billing & Payment Ledger',
            subtitle: 'Invoices, settlements & overdue exposure',
            icon: Receipt,
            actionHint: 'Jump',
            onSelect: go('/billing'),
          },
          {
            id: 'route-onboarding',
            group: 'Workspace Navigation',
            title: 'Tenant Onboarding Queue',
            subtitle: '5-stage AES-256-GCM applications & MinIO documents',
            icon: ClipboardCheck,
            actionHint: 'Jump',
            onSelect: go('/onboarding'),
          },
          ...(isAdmin
            ? [
                {
                  id: 'route-accounts',
                  group: 'Workspace Navigation',
                  title: 'Accounts & Immutable Audit Logs',
                  subtitle: 'RBAC operators, session revocation & audit trail',
                  icon: ShieldCheck,
                  actionHint: 'Admin',
                  onSelect: go('/accounts'),
                },
              ]
            : []),
          {
            id: 'route-design-system',
            group: 'Workspace Navigation',
            title: 'Design System Reference',
            subtitle: 'Luxury soft-ambient tokens, typography & status parity',
            icon: Palette,
            actionHint: 'Inspect',
            onSelect: go('/design-system'),
          },
        ];

    const q = query.trim().toLowerCase();
    if (!q) return baseRoutes;
    return baseRoutes.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        (r.subtitle?.toLowerCase().includes(q) ?? false),
    );
  }, [isClient, isAdmin, navigate, onClose, query]);

  const entityItems = useMemo<PaletteActionItem[]>(() => {
    const items: PaletteActionItem[] = [];

    for (const asset of assets) {
      items.push({
        id: `asset-${asset.id}`,
        group: 'Spatial Assets & Rooms',
        monoCode: asset.code,
        title: asset.name,
        subtitle: `${asset.buildingCode ? `${asset.buildingCode} · ` : ''}${asset.locationName}${asset.tenantName ? ` · ${asset.tenantName}` : ''}`,
        icon: asset.hasGeometry ? MapPin : Building2,
        assetStatus: asset.displayStatus,
        actionHint: asset.hasGeometry ? 'Floorplan →' : 'Directory →',
        onSelect: () => {
          onClose();
          if (asset.hasGeometry) {
            const params = new URLSearchParams();
            if (asset.buildingId) params.set('buildingId', asset.buildingId);
            params.set('floorId', asset.locationId);
            params.set('assetId', asset.id);
            navigate(`/map?${params.toString()}`);
          } else {
            navigate('/assets');
          }
        },
      });
    }

    for (const tenant of tenants) {
      items.push({
        id: `tenant-${tenant.id}`,
        group: 'Commercial Tenants',
        monoCode: tenant.legalEntityType ?? undefined,
        title: tenant.name,
        subtitle: `PIC: ${tenant.picName} · ${tenant.leasedAssetCount} unit(s)`,
        icon: Users,
        actionHint: 'Profile →',
        onSelect: () => {
          onClose();
          navigate(`/tenants/${tenant.id}`);
        },
      });
    }

    for (const ctr of contracts) {
      items.push({
        id: `contract-${ctr.id}`,
        group: isClient ? 'My Lease Contracts' : 'Lease Contracts',
        monoCode: ctr.contractNumber,
        title: ctr.tenantName,
        subtitle: `${ctr.assetCodes.join(', ') || 'No units'} · ${formatIdr(ctr.totalValueIdr, { compact: true })}`,
        icon: FileText,
        commercialStatus: ctr.isExpiringSoon ? 'EXPIRING_SOON' : ctr.status,
        actionHint: 'Inspect →',
        onSelect: () => {
          onClose();
          navigate(`/contracts?contractId=${ctr.id}`);
        },
      });
    }

    for (const inv of invoices) {
      items.push({
        id: `invoice-${inv.id}`,
        group: 'My Invoices',
        monoCode: inv.invoiceNumber,
        title: `${inv.contractNumber} · #${inv.installmentNo}`,
        subtitle: `Total ${formatIdr(inv.totalIdr, { compact: true })}`,
        icon: Receipt,
        commercialStatus: inv.effectiveStatus,
        actionHint: 'Open →',
        onSelect: () => {
          onClose();
          navigate(`/billing?invoiceId=${inv.id}`);
        },
      });
    }

    return items;
  }, [assets, tenants, contracts, invoices, isClient, navigate, onClose]);

  const allItems = useMemo(() => {
    const q = query.trim();
    // When typing a query, show live entity matches first, then matching routes
    return q ? [...entityItems, ...routeItems] : [...routeItems, ...entityItems];
  }, [query, routeItems, entityItems]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, allItems.length]);

  useEffect(() => {
    const el = itemRefs.current[selectedIndex];
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const groupedSections = useMemo(() => {
    const groups: Array<{ name: string; entries: Array<{ item: PaletteActionItem; flatIdx: number }> }> = [];
    const byName = new Map<string, Array<{ item: PaletteActionItem; flatIdx: number }>>();

    allItems.forEach((item, flatIdx) => {
      let bucket = byName.get(item.group);
      if (!bucket) {
        bucket = [];
        byName.set(item.group, bucket);
        groups.push({ name: item.group, entries: bucket });
      }
      bucket.push({ item, flatIdx });
    });

    return groups;
  }, [allItems]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (allItems.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % allItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + allItems.length) % allItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = allItems[selectedIndex];
      if (chosen) chosen.onSelect();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Command Palette"
          data-testid="command-palette"
          onKeyDown={handleKeyDown}
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[11vh]"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-[#0E0F12]/28 backdrop-blur-[4px]"
            onClick={onClose}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={ARCHITECTURAL_TRANSITION}
            className="relative z-10 flex max-h-[72vh] w-full max-w-[620px] flex-col overflow-hidden rounded-[20px] border border-black/[0.08] bg-white/95 shadow-[0_28px_80px_rgba(14,15,18,0.22)] backdrop-blur-2xl"
          >
            {/* Search Input Header */}
            <div className="flex items-center gap-3 border-b border-black/[0.06] px-5 py-4">
              <Search className="size-4.5 shrink-0 text-[var(--cobalt)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  isClient
                    ? 'Jump to portal pages, contracts, or invoices...'
                    : 'Search units (e.g. GKP-L2), tenants, contracts, or jump to module...'
                }
                aria-label="Command palette search"
                className="w-full bg-transparent text-[15px] font-medium text-[var(--ink)] placeholder:font-normal placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear query"
                  className="flex size-6 items-center justify-center rounded-full bg-black/[0.05] text-[var(--text-muted)] hover:bg-black/[0.10] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
              <kbd className="font-mono-data hidden shrink-0 rounded-full border border-black/[0.10] bg-black/[0.03] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] sm:inline-block">
                ESC
              </kbd>
            </div>

            {/* Results List */}
            <div className="flex-1 overflow-y-auto p-2.5">
              {allItems.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-[14px] font-medium text-[var(--ink)]">
                    {loading ? 'Searching live spatial & commercial records...' : 'No matching commands or records'}
                  </p>
                  <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                    Try searching by unit code (GKP-L1), tenant name, or contract number.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {groupedSections.map((group) => (
                    <div key={group.name} className="space-y-1">
                      <div className="px-3 pt-1.5 pb-1 type-micro-label">{group.name}</div>
                      {group.entries.map(({ item, flatIdx }) => {
                        const Icon = item.icon;
                        const active = flatIdx === selectedIndex;
                        return (
                          <button
                            key={item.id}
                            ref={(el) => {
                              itemRefs.current[flatIdx] = el;
                            }}
                            type="button"
                            onMouseEnter={() => setSelectedIndex(flatIdx)}
                            onClick={item.onSelect}
                            className={cn(
                              'flex w-full items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                              active
                                ? 'bg-[var(--ink)] text-white shadow-[0_4px_14px_rgba(14,15,18,0.14)]'
                                : 'text-[var(--ink)] hover:bg-black/[0.04]',
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className={cn(
                                  'flex size-8 shrink-0 items-center justify-center rounded-full border',
                                  active
                                    ? 'border-white/15 bg-white/12 text-white'
                                    : 'border-black/[0.06] bg-black/[0.03] text-[var(--text-secondary)]',
                                )}
                              >
                                <Icon className="size-4" />
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  {item.monoCode && (
                                    <span
                                      className={cn(
                                        'font-mono-data rounded-full px-2 py-0.5 text-[11px] font-semibold',
                                        active
                                          ? 'bg-white/15 text-white'
                                          : 'bg-black/[0.05] text-[var(--ink)]',
                                      )}
                                    >
                                      {item.monoCode}
                                    </span>
                                  )}
                                  <span className="truncate text-[13.5px] font-medium">
                                    {item.title}
                                  </span>
                                </div>
                                {item.subtitle && (
                                  <div
                                    className={cn(
                                      'mt-0.5 truncate text-[12px]',
                                      active ? 'text-white/70' : 'text-[var(--text-muted)]',
                                    )}
                                  >
                                    {item.subtitle}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              {item.assetStatus && !active && (
                                <StatusBadge status={item.assetStatus} />
                              )}
                              {item.commercialStatus && !active && (
                                <CommercialStatusBadge status={item.commercialStatus} />
                              )}
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 font-mono-data text-[11px]',
                                  active ? 'text-white/90' : 'text-[var(--text-muted)]',
                                )}
                              >
                                {item.actionHint}
                                <ArrowUpRight className="size-3.5" />
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer Keyboard Hints */}
            <div className="flex items-center justify-between border-t border-black/[0.06] bg-black/[0.02] px-5 py-2.5 text-[11.5px] text-[var(--text-muted)]">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <kbd className="font-mono-data rounded-full border border-black/[0.10] bg-white px-2 py-0.5 text-[10px] text-[var(--ink)]">
                    ↑↓
                  </kbd>
                  Navigate
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <kbd className="font-mono-data inline-flex items-center gap-0.5 rounded-full border border-black/[0.10] bg-white px-2 py-0.5 text-[10px] text-[var(--ink)]">
                    <CornerDownLeft className="size-2.5" /> Enter
                  </kbd>
                  Open
                </span>
              </div>
              <span className="font-mono-data text-[10.5px]">
                {loading ? 'Syncing...' : `${allItems.length} result${allItems.length === 1 ? '' : 's'}`}
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
