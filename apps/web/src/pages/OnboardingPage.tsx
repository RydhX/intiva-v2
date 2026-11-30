import { type ApplicationListItem, formatDateShort } from '@intiva/shared';
import {
  ClipboardCheck,
  Eye,
  FileText,
  Lock,
  Plus,
  Search,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge, OnboardingStatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, type ApplicationListResponse, api } from '@/lib/api';

const STATUS_TABS = [
  { key: '', label: 'All' },
  { key: 'DRAFT', label: 'Draft' },
  { key: 'INQUIRY', label: 'Inquiry' },
  { key: 'CONTRACT_PENDING_SIGNATURE', label: 'Pending Signature' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'PAUSED', label: 'Paused' },
  { key: 'REJECTED', label: 'Rejected' },
] as const;

export function OnboardingPage() {
  const { user } = useAuth();
  const canCreate = user?.role === 'admin' || user?.role === 'client';
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get('status') ?? '';
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<ApplicationListItem[]>([]);
  const [summary, setSummary] = useState<ApplicationListResponse['summary']>({
    total: 0,
    draft: 0,
    inquiry: 0,
    contractPendingSignature: 0,
    active: 0,
    paused: 0,
    rejected: 0,
    cancelled: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listApplications({
        status: statusFilter || undefined,
        search: search.trim() || undefined,
        pageSize: 100,
      });
      setItems(res.items);
      setSummary(res.summary);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load onboarding applications',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadApplications();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadApplications]);

  const setStatusTab = (key: string) => {
    const next = new URLSearchParams(searchParams);
    if (key) next.set('status', key);
    else next.delete('status');
    setSearchParams(next, { replace: true });
  };

  const countForTab = (key: string): number => {
    if (key === '') return summary.total;
    if (key === 'DRAFT') return summary.draft;
    if (key === 'INQUIRY') return summary.inquiry;
    if (key === 'CONTRACT_PENDING_SIGNATURE') return summary.contractPendingSignature;
    if (key === 'ACTIVE') return summary.active;
    if (key === 'PAUSED') return summary.paused;
    if (key === 'REJECTED') return summary.rejected;
    return 0;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="type-page-title">
            {user?.role === 'client' ? 'My Onboarding Applications' : 'Tenant Onboarding Queue'}
          </h1>
          <p className="type-body mt-1">
            5-stage AES-256-GCM encrypted onboarding pipeline with MinIO document verification and
            contract activation.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Badge variant="outline" className="font-mono-data">
            <Lock className="size-3" />
            AES-256-GCM
          </Badge>
          {canCreate && (
            <Button asChild>
              <Link to="/onboarding/new">
                <Plus className="size-4" />
                New Application
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Awaiting Review</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--ink)]">
              {summary.inquiry}
            </div>
            <div className="mt-1 text-[12px] text-[var(--text-muted)]">
              Submitted inquiries in queue
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Pending Signature</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--status-expiring-text)]">
              {summary.contractPendingSignature}
            </div>
            <div className="mt-1 text-[12px] text-[var(--text-muted)]">
              Draft contracts ready to activate
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">Active Onboarded</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--status-available-text)]">
              {summary.active}
            </div>
            <div className="mt-1 text-[12px] text-[var(--text-muted)]">
              Units locked &amp; invoiced
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="type-micro-label">In-Progress Drafts</div>
            <div className="font-mono-data mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--ink)]">
              {summary.draft + summary.paused}
            </div>
            <div className="mt-1 text-[12px] text-[var(--text-muted)]">
              {summary.draft} draft · {summary.paused} paused
            </div>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div className="rounded-[18px] border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-5 py-3 text-[13px] text-[var(--brand-danger-text)]">
          {error}
        </div>
      )}

      {/* Filter Pill Bar + Queue Table */}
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
                  className={
                    active
                      ? 'inline-flex h-9 items-center gap-2 rounded-full border border-[var(--ink)] bg-[var(--ink)] px-4 text-[13px] font-medium text-white shadow-sm cursor-pointer'
                      : 'inline-flex h-9 items-center gap-2 rounded-full border border-black/[0.08] bg-white/80 px-4 text-[13px] font-medium text-[var(--text-secondary)] hover:border-black/[0.18] hover:text-[var(--ink)] cursor-pointer'
                  }
                >
                  <span>{tab.label}</span>
                  <span
                    className={
                      active
                        ? 'font-mono-data rounded-full bg-white/18 px-1.5 py-0.25 text-[10.5px]'
                        : 'font-mono-data rounded-full bg-black/[0.05] px-1.5 py-0.25 text-[10.5px] text-[var(--text-muted)]'
                    }
                  >
                    {countForTab(tab.key)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company, PIC, unit..."
              className="pl-10"
            />
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Applicant / Company</TableHead>
              <TableHead>Requested Units</TableHead>
              <TableHead>Stage &amp; Docs</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Contract</TableHead>
              <TableHead>Updated</TableHead>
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
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-14 text-center">
                  <ClipboardCheck className="mx-auto mb-2 size-7 text-[var(--text-muted)]" />
                  <div className="text-[14px] font-semibold text-[var(--ink)]">
                    No onboarding applications found
                  </div>
                  <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                    Start a new 5-stage onboarding application to lease available spaces.
                  </p>
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="font-semibold text-[var(--ink)]">
                      {item.companyName ?? 'Untitled Draft Application'}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
                      {item.legalEntityType && (
                        <Badge variant="outline" className="font-mono-data text-[10px]">
                          {item.legalEntityType}
                        </Badge>
                      )}
                      <span className="truncate">
                        {item.picName ?? item.createdByName ?? '—'}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    {item.requestedAssetCodes.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {item.requestedAssetCodes.slice(0, 3).map((code) => (
                          <Badge key={code} variant="neutral" className="font-mono-data text-[10.5px]">
                            {code}
                          </Badge>
                        ))}
                        {item.requestedAssetCodes.length > 3 && (
                          <Badge variant="outline" className="font-mono-data text-[10.5px]">
                            +{item.requestedAssetCodes.length - 3}
                          </Badge>
                        )}
                      </div>
                    ) : (
                      <span className="text-[13px] text-[var(--text-muted)]">Unassigned</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="font-mono-data text-[13px] font-semibold text-[var(--ink)]">
                      Stage {item.currentStage}/5
                    </div>
                    <div className="font-mono-data text-[11.5px] text-[var(--text-muted)]">
                      {item.validDocumentCount}/{item.documentCount} docs valid
                    </div>
                    {item.revisionDocumentCount > 0 && (
                      <div className="text-[11px] font-medium text-[var(--brand-danger-text)]">
                        {item.revisionDocumentCount} revision needed
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <OnboardingStatusBadge status={item.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {item.contractNumber ? (
                      <div className="flex items-center gap-1.5 font-mono-data text-[12.5px] text-[var(--ink)]">
                        <FileText className="size-3.5 text-[var(--text-muted)]" />
                        <span>{item.contractNumber}</span>
                      </div>
                    ) : (
                      <span className="text-[13px] text-[var(--text-muted)]">—</span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono-data text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">
                    {formatDateShort(item.updatedAt)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      {(item.status === 'DRAFT' || item.status === 'PAUSED') && canCreate && (
                        <Button asChild variant="outline" size="compact">
                          <Link to={`/onboarding/new?id=${item.id}`}>
                            <Wrench className="size-3.5" />
                            Resume
                          </Link>
                        </Button>
                      )}
                      <Button asChild variant="outline" size="compact">
                        <Link to={`/onboarding/${item.id}`}>
                          <Eye className="size-3.5" />
                          {user?.role === 'admin' ? 'Review' : 'View'}
                        </Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
