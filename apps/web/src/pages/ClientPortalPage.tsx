import {
  type ApplicationListItem,
  type ContractListItem,
  type InvoiceListItem,
  type TenantDetailResponse,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
} from '@intiva/shared';
import {
  Building2,
  ClipboardCheck,
  Download,
  FileText,
  Plus,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Badge,
  CommercialStatusBadge,
  OnboardingStatusBadge,
} from '@/components/ui/status-badge';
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

export function ClientPortalPage() {
  const { user } = useAuth();
  const [tenant, setTenant] = useState<TenantDetailResponse | null>(null);
  const [contracts, setContracts] = useState<ContractListItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([]);
  const [applications, setApplications] = useState<ApplicationListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [tenantRes, contractsRes, invoicesRes, appsRes] = await Promise.all([
          user?.tenantId ? api.getTenant(user.tenantId) : Promise.resolve({ tenant: null }),
          api.listContracts({ pageSize: 50 }),
          api.listInvoices({ pageSize: 50 }),
          api.listApplications({ pageSize: 50 }),
        ]);
        if (!active) return;
        setTenant(tenantRes.tenant);
        setContracts(contractsRes.items);
        setInvoices(invoicesRes.items);
        setApplications(appsRes.items);
      } catch (err) {
        if (!active) return;
        setError(err instanceof ApiClientError ? err.message : 'Failed to load client portal');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [user?.tenantId]);

  if (loading) {
    return (
      <div className="py-16 text-center font-mono-data text-[12px] text-[var(--text-muted)]">
        Loading your tenant workspace...
      </div>
    );
  }

  const totalOutstandingIdr = invoices
    .filter((i) => i.status !== 'VOID' && i.status !== 'PAID')
    .reduce((sum, i) => sum + i.remainingIdr, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="type-page-title">{tenant?.name ?? user?.fullName ?? 'Client Portal'}</h1>
            {tenant?.legalEntityType && (
              <Badge variant="outline" className="font-mono-data">
                {tenant.legalEntityType}
              </Badge>
            )}
          </div>
          <p className="type-body mt-1">
            Scoped tenant portal showing your leased spaces, active agreements, billing statements,
            and onboarding applications.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Badge variant="neutral" className="font-mono-data">
            <ShieldCheck className="size-3.5" />
            Tenant Isolated
          </Badge>
          <Button asChild>
            <Link to="/onboarding/new">
              <Plus className="size-4" />
              New Space Application
            </Link>
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-4 py-3 text-[12px] text-[var(--brand-danger-text)]">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="type-micro-label">Leased Units</div>
            <div className="font-mono-data mt-1 text-[22px] font-semibold">
              {tenant?.leasedAssetCount ?? 0}
            </div>
            <div className="font-mono-data mt-0.5 text-[11px] text-[var(--text-muted)]">
              {formatAreaSqm(tenant?.totalLeasedAreaSqm ?? 0)} total area
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="type-micro-label">Active Contracts</div>
            <div className="font-mono-data mt-1 text-[22px] font-semibold">
              {contracts.filter((c) => c.status === 'ACTIVE').length}
            </div>
            <div className="font-mono-data mt-0.5 text-[11px] text-[var(--text-muted)]">
              {formatIdr(tenant?.totalActiveContractValueIdr ?? 0)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="type-micro-label">Outstanding Balance</div>
            <div className="font-mono-data mt-1 text-[22px] font-semibold">
              {formatIdr(totalOutstandingIdr)}
            </div>
            <div className="font-mono-data mt-0.5 text-[11px] text-[var(--text-muted)]">
              {invoices.length} invoice(s) on record
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="type-micro-label">Onboarding Requests</div>
            <div className="font-mono-data mt-1 text-[22px] font-semibold">
              {applications.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Active &amp; historical inquiries
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Leased Spaces */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Building2 className="size-4 text-[var(--brand-accent)]" />
            My Leased Units ({tenant?.leasedAssets.length ?? 0})
          </CardTitle>
          {tenant && (
            <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
              PIC: {tenant.picName} · {tenant.picPhone}
            </span>
          )}
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Unit Code</TableHead>
                <TableHead>Space &amp; Building</TableHead>
                <TableHead>Area</TableHead>
                <TableHead>Contract</TableHead>
                <TableHead>Lease End</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!tenant || tenant.leasedAssets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                    No active leased units yet.
                  </TableCell>
                </TableRow>
              ) : (
                tenant.leasedAssets.map((unit) => (
                  <TableRow key={`${unit.contractId}-${unit.assetId}`}>
                    <TableCell className="font-mono-data font-semibold text-[var(--text-primary)]">
                      {unit.code}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-[var(--text-primary)]">{unit.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {unit.buildingName ? `${unit.buildingName} · ` : ''}
                        {unit.locationName}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono-data">{formatAreaSqm(unit.areaSqm)}</TableCell>
                    <TableCell className="font-mono-data text-[12px]">
                      {unit.contractNumber}
                    </TableCell>
                    <TableCell className="font-mono-data text-[12px]">
                      {formatDateShort(unit.contractEndDate)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Active Contracts & Invoices Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <FileText className="size-4 text-[var(--brand-accent)]" />
              My Contracts ({contracts.length})
            </CardTitle>
            <Button asChild variant="outline" size="compact">
              <Link to="/contracts">View All</Link>
            </Button>
          </CardHeader>
          <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
            {contracts.length === 0 ? (
              <div className="py-8 text-center text-[12px] text-[var(--text-muted)]">
                No contracts linked to your account.
              </div>
            ) : (
              contracts.slice(0, 5).map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
                        {c.contractNumber}
                      </span>
                      <CommercialStatusBadge
                        status={c.isExpiringSoon ? 'EXPIRING_SOON' : c.status}
                      />
                    </div>
                    <div className="font-mono-data mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {formatDateShort(c.startDate)} → {formatDateShort(c.endDate)} ·{' '}
                      {formatIdr(c.totalValueIdr)}
                    </div>
                  </div>
                  <Button asChild variant="outline" size="compact">
                    <a
                      href={api.getContractPdfUrl(c.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Download className="size-3.5" />
                      PDF
                    </a>
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Receipt className="size-4 text-[var(--brand-accent)]" />
              My Invoices &amp; Statements ({invoices.length})
            </CardTitle>
            <Button asChild variant="outline" size="compact">
              <Link to="/billing">View All</Link>
            </Button>
          </CardHeader>
          <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
            {invoices.length === 0 ? (
              <div className="py-8 text-center text-[12px] text-[var(--text-muted)]">
                No invoices issued yet.
              </div>
            ) : (
              invoices.slice(0, 5).map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
                        {inv.invoiceNumber}
                      </span>
                      <CommercialStatusBadge status={inv.effectiveStatus} />
                    </div>
                    <div className="font-mono-data mt-0.5 text-[11px] text-[var(--text-muted)]">
                      Total {formatIdr(inv.totalIdr)} · Paid {formatIdr(inv.paidIdr)} · Due{' '}
                      {formatDateShort(inv.dueDate)}
                    </div>
                  </div>
                  <Button asChild variant="outline" size="compact">
                    <a
                      href={api.getInvoicePdfUrl(inv.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Download className="size-3.5" />
                      PDF
                    </a>
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Onboarding Applications */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <ClipboardCheck className="size-4 text-[var(--brand-accent)]" />
            My Onboarding Applications &amp; Documents ({applications.length})
          </CardTitle>
          <Button asChild variant="outline" size="compact">
            <Link to="/onboarding">Manage All</Link>
          </Button>
        </CardHeader>
        <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
          {applications.length === 0 ? (
            <div className="py-8 text-center text-[12px] text-[var(--text-muted)]">
              No onboarding applications submitted yet.
            </div>
          ) : (
            applications.map((app) => (
              <div
                key={app.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-[var(--text-primary)]">
                      {app.companyName ?? 'Draft Application'}
                    </span>
                    <OnboardingStatusBadge status={app.status} />
                  </div>
                  <div className="font-mono-data mt-0.5 text-[11px] text-[var(--text-muted)]">
                    Stage {app.currentStage}/5 · Units:{' '}
                    {app.requestedAssetCodes.join(', ') || 'None'} · Docs: {app.validDocumentCount}/
                    {app.documentCount} valid
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {(app.status === 'DRAFT' || app.status === 'PAUSED') && (
                    <Button asChild variant="outline" size="compact">
                      <Link to={`/onboarding/new?id=${app.id}`}>Resume</Link>
                    </Button>
                  )}
                  <Button asChild variant="outline" size="compact">
                    <Link to={`/onboarding/${app.id}`}>Open</Link>
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
