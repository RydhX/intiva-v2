import {
  type TenantDetailResponse,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
} from '@intiva/shared';
import {
  ArrowLeft,
  Building2,
  Download,
  Mail,
  MapPin,
  Pencil,
  Phone,
  User,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { TenantFormDrawer } from '@/components/tenants/TenantFormDrawer';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, CommercialStatusBadge, StatusBadge } from '@/components/ui/status-badge';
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

export function TenantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [tenant, setTenant] = useState<TenantDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  const loadTenant = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTenant(id);
      setTenant(res.tenant);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load tenant profile');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadTenant();
  }, [loadTenant]);

  if (loading && !tenant) {
    return (
      <div className="space-y-4">
        <div className="h-7 w-48 animate-pulse rounded-md bg-[var(--bg-elevated)]" />
        <div className="h-36 animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
      </div>
    );
  }

  if (error || !tenant) {
    return (
      <div className="space-y-4">
        <Link
          to="/tenants"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="size-3.5" /> Back to Tenants
        </Link>
        <Card>
          <CardContent className="py-10 text-center text-[var(--text-muted)]">
            {error ?? 'Tenant not found'}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Breadcrumb & Header */}
      <div className="space-y-2">
        <Link
          to="/tenants"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="size-3.5" /> Commercial Tenants
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="type-page-title">{tenant.name}</h1>
            {tenant.legalEntityType && (
              <Badge variant="outline" className="font-mono-data">
                {tenant.legalEntityType}
              </Badge>
            )}
          </div>
          {isAdmin && (
            <Button variant="outline" size="compact" onClick={() => setEditOpen(true)}>
              <Pencil className="size-3.5" />
              Edit Tenant
            </Button>
          )}
        </div>
      </div>

      {/* Profile + KPI Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Tenant &amp; PIC Profile</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-[13px]">
            <div className="flex items-start gap-2.5">
              <User className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]" />
              <div>
                <div className="type-micro-label">Primary Contact</div>
                <div className="font-medium text-[var(--text-primary)]">{tenant.picName}</div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Mail className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]" />
              <div>
                <div className="type-micro-label">Email</div>
                <div className="font-mono-data text-[12px]">{tenant.picEmail}</div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Phone className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]" />
              <div>
                <div className="type-micro-label">Phone</div>
                <div className="font-mono-data text-[12px]">{tenant.picPhone}</div>
              </div>
            </div>
            {tenant.npwp && (
              <div className="flex items-start gap-2.5">
                <Building2 className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]" />
                <div>
                  <div className="type-micro-label">NPWP</div>
                  <div className="font-mono-data text-[12px]">{tenant.npwp}</div>
                </div>
              </div>
            )}
            {tenant.address && (
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]" />
                <div>
                  <div className="type-micro-label">Billing Address</div>
                  <div className="text-[12px] text-[var(--text-secondary)]">{tenant.address}</div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2">
          <Card>
            <CardContent className="p-4">
              <div className="type-micro-label">Total Leased Area</div>
              <div className="font-mono-data mt-1.5 text-[24px] font-semibold">
                {formatAreaSqm(tenant.totalLeasedAreaSqm)}
              </div>
              <div className="font-mono-data mt-1 text-[11px] text-[var(--text-muted)]">
                Across {tenant.leasedAssetCount} active leased unit(s)
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="type-micro-label">Active Contract Value</div>
              <div className="font-mono-data mt-1.5 text-[24px] font-semibold">
                {formatIdr(tenant.totalActiveContractValueIdr, { compact: true })}
              </div>
              <div className="font-mono-data mt-1 text-[11px] text-[var(--text-muted)]">
                {formatIdr(tenant.totalActiveContractValueIdr)}
              </div>
            </CardContent>
          </Card>
          <Card className="sm:col-span-2">
            <CardHeader>
              <div>
                <CardTitle>Active Leased Spatial Units</CardTitle>
                <CardDescription>
                  Rooms &amp; assets currently allocated under ACTIVE contracts
                </CardDescription>
              </div>
            </CardHeader>
            {tenant.leasedAssets.length === 0 ? (
              <CardContent className="py-8 text-center text-[13px] text-[var(--text-muted)]">
                No active space allocations for this tenant.
              </CardContent>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Unit Code</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Area</TableHead>
                    <TableHead className="text-right">Agreed Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tenant.leasedAssets.map((asset) => (
                    <TableRow key={`${asset.contractId}-${asset.assetId}`}>
                      <TableCell>
                        <div className="font-mono-data text-[12px] font-medium">{asset.code}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{asset.name}</div>
                      </TableCell>
                      <TableCell className="text-[12px] text-[var(--text-secondary)]">
                        {asset.buildingCode ? `${asset.buildingCode} · ` : ''}
                        {asset.locationName}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={asset.status} />
                      </TableCell>
                      <TableCell className="text-right font-mono-data">
                        {formatAreaSqm(asset.areaSqm)}
                      </TableCell>
                      <TableCell className="text-right font-mono-data">
                        {formatIdr(asset.agreedPriceIdr)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </div>
      </div>

      {/* Linked Contracts */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Linked Lease Contracts ({tenant.contracts.length})</CardTitle>
            <CardDescription>Complete contract history across active, draft, and closed agreements</CardDescription>
          </div>
          <Link to="/contracts">
            <Button variant="outline" size="compact">
              Manage Contracts
            </Button>
          </Link>
        </CardHeader>
        {tenant.contracts.length === 0 ? (
          <CardContent className="py-8 text-center text-[13px] text-[var(--text-muted)]">
            No contracts linked to this tenant yet.
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contract No.</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Lease Term</TableHead>
                <TableHead>Scheme</TableHead>
                <TableHead>Allocated Units</TableHead>
                <TableHead className="text-right">Total Value</TableHead>
                <TableHead className="text-right">PDF</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenant.contracts.map((ctr) => (
                <TableRow key={ctr.id}>
                  <TableCell className="font-mono-data font-medium">
                    {ctr.contractNumber}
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
                  <TableCell className="font-mono-data text-[12px]">
                    {formatDateShort(ctr.startDate)} → {formatDateShort(ctr.endDate)}
                  </TableCell>
                  <TableCell className="font-mono-data text-[12px]">
                    {ctr.scheme}
                    {ctr.scheme === 'DP'
                      ? ` (${ctr.dpPercentage}% + ${ctr.installmentCount}x)`
                      : ctr.scheme === 'TERMIN'
                        ? ` (${ctr.installmentCount}x)`
                        : ''}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {ctr.assetCodes.map((code) => (
                        <Badge key={code} variant="outline" className="font-mono-data text-[10px]">
                          {code}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono-data font-medium">
                    {formatIdr(ctr.totalValueIdr)}
                  </TableCell>
                  <TableCell className="text-right">
                    <a
                      href={api.getContractPdfUrl(ctr.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex"
                    >
                      <Button variant="outline" size="compact">
                        <Download className="size-3.5" />
                        PDF
                      </Button>
                    </a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {editOpen && (
        <TenantFormDrawer
          mode="edit"
          tenant={tenant}
          onClose={() => setEditOpen(false)}
          onSaved={() => void loadTenant()}
        />
      )}
    </div>
  );
}
