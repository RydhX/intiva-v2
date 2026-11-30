import {
  type ContractDetailResponse,
  type ContractListItem,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
} from '@intiva/shared';
import { AnimatePresence } from 'framer-motion';
import { Download, Eye, FileText, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ContractDetailDrawer } from '@/components/contracts/ContractDetailDrawer';
import { ContractFormDrawer } from '@/components/contracts/ContractFormDrawer';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge, CommercialStatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, type ContractListResponse, api } from '@/lib/api';

const STATUS_TABS = [
  { key: '', label: 'All' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'EXPIRING_SOON', label: 'Expiring Soon' },
  { key: 'DRAFT', label: 'Draft' },
  { key: 'TERMINATED', label: 'Terminated' },
  { key: 'COMPLETED', label: 'Completed' },
] as const;

export function ContractsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get('status') ?? '';
  const [search, setSearch] = useState('');
  const [contracts, setContracts] = useState<ContractListItem[]>([]);
  const [summary, setSummary] = useState<ContractListResponse['summary']>({
    total: 0,
    active: 0,
    expiringSoon: 0,
    draft: 0,
    completed: 0,
    terminated: 0,
    activeValueIdr: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingContract, setEditingContract] = useState<ContractDetailResponse | null>(null);
  const [preselectedAssetIds, setPreselectedAssetIds] = useState<string[]>([]);
  const [inspectContractId, setInspectContractId] = useState<string | null>(
    searchParams.get('contractId'),
  );

  useEffect(() => {
    const paramId = searchParams.get('contractId');
    if (paramId) {
      setInspectContractId(paramId);
    }
  }, [searchParams]);

  // Consume spatial cart handoff (?newContract=1&assetIds=id1,id2,...) cleanly
  useEffect(() => {
    const isNewContract = searchParams.get('newContract') === '1';
    const rawAssetIds = searchParams.get('assetIds');
    if (!isNewContract && !rawAssetIds) return;

    const parsedAssetIds = (rawAssetIds ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);

    if (isAdmin && isNewContract) {
      setInspectContractId(null);
      setEditingContract(null);
      setPreselectedAssetIds(parsedAssetIds);
      setFormMode('create');
    }

    const next = new URLSearchParams(searchParams);
    next.delete('newContract');
    next.delete('assetIds');
    setSearchParams(next, { replace: true });
  }, [isAdmin, searchParams, setSearchParams]);

  const loadContracts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listContracts({
        status: statusFilter || undefined,
        search: search.trim() || undefined,
        pageSize: 100,
      });
      setContracts(res.items);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load contracts');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadContracts();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadContracts]);

  const setStatusTab = (key: string) => {
    const next = new URLSearchParams(searchParams);
    if (key) next.set('status', key);
    else next.delete('status');
    setSearchParams(next, { replace: true });
  };

  const countForTab = (key: string): number => {
    if (key === '') return summary.total;
    if (key === 'ACTIVE') return summary.active;
    if (key === 'EXPIRING_SOON') return summary.expiringSoon;
    if (key === 'DRAFT') return summary.draft;
    if (key === 'TERMINATED') return summary.terminated;
    if (key === 'COMPLETED') return summary.completed;
    return 0;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="type-page-title">Lease Contracts &amp; Allocations</h1>
          <p className="type-body mt-1">
            PostgreSQL row-locked spatial allocations with automatic exact-IDR installment scheduling.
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
                setPreselectedAssetIds([]);
                setEditingContract(null);
                setFormMode('create');
              }}
            >
              <Plus className="size-4" />
              New Contract
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Active Portfolio Value</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em]">
              {formatIdr(summary.activeValueIdr, { compact: true })}
            </div>
            <div className="font-mono-data mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {formatIdr(summary.activeValueIdr)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Active Contracts</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--status-occupied-text)]">
              {summary.active}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Expiring Soon (0–30d)</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--status-expiring-text)]">
              {summary.expiringSoon}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Draft Pending Activation</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em]">
              {summary.draft}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Pill Filter Bar & Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.05] p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key || 'all'}
                  type="button"
                  onClick={() => setStatusTab(tab.key)}
                  className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[13px] font-medium transition-all cursor-pointer ${
                    active
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-white shadow-sm'
                      : 'border-black/[0.08] bg-white/80 text-[var(--text-secondary)] hover:border-black/[0.18] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono-data rounded-full px-1.5 py-0.25 text-[10.5px] ${
                      active ? 'bg-white/18 text-white' : 'bg-black/[0.05] text-[var(--text-muted)]'
                    }`}
                  >
                    {countForTab(tab.key)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-76">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search contract no., tenant, unit..."
              className="pl-10"
            />
          </div>
        </div>

        {error && (
          <div className="border-b border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-5 py-3 text-[13px] text-[var(--brand-danger-text)]">
            {error}
          </div>
        )}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Contract No. &amp; Tenant</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Lease Term</TableHead>
              <TableHead>Allocated Rooms</TableHead>
              <TableHead>Scheme</TableHead>
              <TableHead className="text-right">Total Value</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <TableRow key={idx}>
                  <TableCell colSpan={7}>
                    <div className="h-6 w-full animate-pulse rounded-full bg-black/[0.04]" />
                  </TableCell>
                </TableRow>
              ))
            ) : contracts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-[var(--text-muted)]">
                  <div className="flex flex-col items-center gap-2">
                    <FileText className="size-5 opacity-50" />
                    <span>No contracts found matching the active filter.</span>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              contracts.map((ctr) => (
                <TableRow key={ctr.id}>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => setInspectContractId(ctr.id)}
                      className="font-mono-data text-left text-[13px] font-semibold text-[var(--ink)] hover:text-[var(--cobalt)] hover:underline cursor-pointer"
                    >
                      {ctr.contractNumber}
                    </button>
                    <div>
                      {user?.role === 'client' ? (
                        <span className="text-[13px] text-[var(--text-secondary)]">
                          {ctr.tenantName}
                        </span>
                      ) : (
                        <Link
                          to={`/tenants/${ctr.tenantId}`}
                          className="text-[13px] text-[var(--text-secondary)] hover:text-[var(--cobalt)] hover:underline"
                        >
                          {ctr.tenantName}
                        </Link>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <CommercialStatusBadge
                      status={ctr.isExpiringSoon ? 'EXPIRING_SOON' : ctr.status}
                      label={
                        ctr.isExpiringSoon
                          ? `Expiring (${ctr.daysUntilExpiry}d)`
                          : undefined
                      }
                    />
                  </TableCell>
                  <TableCell className="font-mono-data text-[12.5px] whitespace-nowrap">
                    <div>{formatDateShort(ctr.startDate)}</div>
                    <div className="text-[var(--text-muted)]">
                      → {formatDateShort(ctr.endDate)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {ctr.assetCodes.slice(0, 3).map((code) => (
                        <Badge key={code} variant="outline" className="font-mono-data text-[10.5px]">
                          {code}
                        </Badge>
                      ))}
                      {ctr.assetCodes.length > 3 && (
                        <Badge variant="neutral" className="font-mono-data text-[10.5px]">
                          +{ctr.assetCodes.length - 3}
                        </Badge>
                      )}
                    </div>
                    <div className="font-mono-data mt-1 text-[11.5px] text-[var(--text-muted)]">
                      {formatAreaSqm(ctr.totalAreaSqm)}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono-data text-[12.5px] whitespace-nowrap">
                    <Badge variant="neutral" className="font-mono-data">
                      {ctr.scheme}
                    </Badge>
                    <div className="mt-1 text-[11.5px] text-[var(--text-muted)]">
                      {ctr.scheme === 'DP'
                        ? `DP ${ctr.dpPercentage}% + ${ctr.installmentCount}x`
                        : ctr.scheme === 'TERMIN'
                          ? `${ctr.installmentCount}x termin`
                          : 'Single payment'}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono-data whitespace-nowrap">
                    <div className="font-semibold text-[var(--ink)]">
                      {formatIdr(ctr.totalValueIdr)}
                    </div>
                    {ctr.invoicedTotalIdr > 0 && (
                      <div className="text-[11.5px] text-[var(--text-muted)]">
                        Paid {formatIdr(ctr.paidTotalIdr, { compact: true })}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <Button
                        variant="outline"
                        size="compact"
                        onClick={() => setInspectContractId(ctr.id)}
                      >
                        <Eye className="size-3.5" />
                        Inspect
                      </Button>
                      <Button
                        asChild
                        variant="ghost"
                        size="compactIcon"
                        aria-label={`Download PDF ${ctr.contractNumber}`}
                      >
                        <a
                          href={api.getContractPdfUrl(ctr.id)}
                          target="_blank"
                          rel="noreferrer"
                          title="Download Contract PDF"
                        >
                          <Download className="size-3.5" />
                        </a>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <AnimatePresence>
        {formMode && (
          <ContractFormDrawer
            mode={formMode}
            contract={editingContract}
            initialAssetIds={preselectedAssetIds}
            onClose={() => {
              setFormMode(null);
              setPreselectedAssetIds([]);
            }}
            onSaved={() => void loadContracts()}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {inspectContractId && (
          <ContractDetailDrawer
            contractId={inspectContractId}
            onClose={() => setInspectContractId(null)}
            onUpdated={() => void loadContracts()}
            onEditDraft={(detail) => {
              setInspectContractId(null);
              setEditingContract(detail);
              setFormMode('edit');
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
