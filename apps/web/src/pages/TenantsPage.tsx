import {
  LEGAL_ENTITY_TYPES,
  type TenantListItem,
  formatAreaSqm,
  formatIdr,
} from '@intiva/shared';
import { AnimatePresence } from 'framer-motion';
import { Building, Eye, Pencil, Plus, Search, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TenantFormDrawer } from '@/components/tenants/TenantFormDrawer';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, api } from '@/lib/api';

export function TenantsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [tenants, setTenants] = useState<TenantListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('');

  const [drawerMode, setDrawerMode] = useState<'create' | 'edit' | null>(null);
  const [editingTenant, setEditingTenant] = useState<TenantListItem | null>(null);

  const loadTenants = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listTenants({
        search: search.trim() || undefined,
        legalEntityType: entityFilter || undefined,
        pageSize: 100,
      });
      setTenants(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load tenants');
    } finally {
      setLoading(false);
    }
  }, [search, entityFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTenants();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadTenants]);

  const metrics = useMemo(() => {
    const totalArea = tenants.reduce((s, t) => s + t.totalLeasedAreaSqm, 0);
    const totalActiveContracts = tenants.reduce((s, t) => s + t.activeContractCount, 0);
    const totalValue = tenants.reduce((s, t) => s + t.totalActiveContractValueIdr, 0);
    return { totalArea, totalActiveContracts, totalValue };
  }, [tenants]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="type-page-title">Commercial Tenants</h1>
          <p className="type-body mt-1">
            Active corporate &amp; commercial lessees with live leased area and portfolio value.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {!isAdmin && (
            <Badge variant="outline" className="font-mono-data">
              Read-only ({user?.role})
            </Badge>
          )}
          {isAdmin && (
            <Button
              onClick={() => {
                setEditingTenant(null);
                setDrawerMode('create');
              }}
            >
              <Plus className="size-4" />
              New Tenant
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <div className="type-micro-label">Registered Tenants</div>
              <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em]">
                {tenants.length}
              </div>
            </div>
            <span className="flex size-10 items-center justify-center rounded-full bg-black/[0.04] text-[var(--text-secondary)]">
              <Users className="size-4.5" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <div className="type-micro-label">Total Leased Space</div>
              <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em]">
                {formatAreaSqm(metrics.totalArea)}
              </div>
            </div>
            <span className="flex size-10 items-center justify-center rounded-full bg-black/[0.04] text-[var(--text-secondary)]">
              <Building className="size-4.5" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <div className="type-micro-label">Active Portfolio Value</div>
              <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em]">
                {formatIdr(metrics.totalValue, { compact: true })}
              </div>
              <div className="font-mono-data mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                {metrics.totalActiveContracts} active contract(s)
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters & Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-black/[0.05] p-5">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tenant name, PIC, email, or NPWP..."
              className="pl-10"
            />
          </div>
          <Select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="w-52"
            aria-label="Filter by legal entity type"
          >
            <option value="">All Legal Entities</option>
            {LEGAL_ENTITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>

        {error && (
          <div className="border-b border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-5 py-3 text-[13px] text-[var(--brand-danger-text)]">
            {error}
          </div>
        )}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tenant &amp; Entity</TableHead>
              <TableHead>Primary Contact (PIC)</TableHead>
              <TableHead className="text-right">Contracts · Units</TableHead>
              <TableHead className="text-right">Leased Area</TableHead>
              <TableHead className="text-right">Active Value (IDR)</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <TableRow key={idx}>
                  <TableCell colSpan={6}>
                    <div className="h-6 w-full animate-pulse rounded-full bg-black/[0.04]" />
                  </TableCell>
                </TableRow>
              ))
            ) : tenants.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-12 text-center text-[var(--text-muted)]">
                  No tenants match the current filter.
                </TableCell>
              </TableRow>
            ) : (
              tenants.map((tenant) => (
                <TableRow key={tenant.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/tenants/${tenant.id}`}
                        className="font-semibold text-[var(--ink)] hover:text-[var(--cobalt)] hover:underline"
                      >
                        {tenant.name}
                      </Link>
                      {tenant.legalEntityType && (
                        <Badge variant="outline" className="font-mono-data text-[10.5px]">
                          {tenant.legalEntityType}
                        </Badge>
                      )}
                    </div>
                    {tenant.npwp && (
                      <div className="font-mono-data text-[11.5px] text-[var(--text-muted)] mt-0.5">
                        NPWP {tenant.npwp}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium text-[var(--ink)]">{tenant.picName}</div>
                    <div className="font-mono-data text-[11.5px] text-[var(--text-muted)]">
                      {tenant.picEmail} · {tenant.picPhone}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono-data whitespace-nowrap">
                    <span className="font-semibold text-[var(--ink)]">
                      {tenant.activeContractCount}
                    </span>
                    <span className="text-[var(--text-muted)]">/{tenant.totalContractCount} ctr</span>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      {tenant.leasedAssetCount} unit(s)
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono-data whitespace-nowrap">
                    {formatAreaSqm(tenant.totalLeasedAreaSqm)}
                  </TableCell>
                  <TableCell className="text-right font-mono-data font-semibold whitespace-nowrap">
                    {formatIdr(tenant.totalActiveContractValueIdr)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <Button asChild variant="outline" size="compact">
                        <Link to={`/tenants/${tenant.id}`}>
                          <Eye className="size-3.5" />
                          Detail
                        </Link>
                      </Button>
                      {isAdmin && (
                        <Button
                          variant="ghost"
                          size="compactIcon"
                          aria-label={`Edit ${tenant.name}`}
                          onClick={() => {
                            setEditingTenant(tenant);
                            setDrawerMode('edit');
                          }}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <AnimatePresence>
        {drawerMode && (
          <TenantFormDrawer
            mode={drawerMode}
            tenant={editingTenant}
            onClose={() => setDrawerMode(null)}
            onSaved={() => void loadTenants()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
