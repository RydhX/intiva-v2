import {
  type DashboardOverviewResponse,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
  formatPercent,
} from '@intiva/shared';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Clock,
  FileText,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, CommercialStatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiClientError, api } from '@/lib/api';

function formatAuditSummary(details: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof details.contractNumber === 'string') parts.push(details.contractNumber);
  if (typeof details.invoiceNumber === 'string') parts.push(details.invoiceNumber);
  if (typeof details.code === 'string') parts.push(details.code);
  if (typeof details.name === 'string') parts.push(details.name);
  if (typeof details.amountIdr === 'number') parts.push(formatIdr(details.amountIdr));
  if (Array.isArray(details.assetCodes) && details.assetCodes.length > 0) {
    parts.push(`${details.assetCodes.length} unit(s)`);
  }
  return parts.join(' · ') || 'State mutation recorded';
}

function formatRelativeTime(iso: string): string {
  const dt = new Date(iso);
  const diffMin = Math.floor((Date.now() - dt.getTime()) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return formatDateShort(iso);
}

const BILLING_BAR_FILL: Record<string, string> = {
  PAID: 'var(--status-available-fill)',
  PARTIAL: 'var(--status-expiring-fill)',
  ISSUED: 'var(--status-occupied-fill)',
  OVERDUE: 'var(--status-maintenance-fill)',
};

export function DashboardPage() {
  const [data, setData] = useState<DashboardOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overview = await api.getDashboardOverview();
      setData(overview);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load live dashboard metrics',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const floorChartData = useMemo(() => {
    if (!data) return [];
    return data.buildings.flatMap((b) =>
      b.floors
        .filter((f) => f.totalSpaces > 0)
        .map((f) => ({
          name: f.floorCode,
          floorName: `${b.buildingCode} · ${f.floorName}`,
          occupied: f.occupiedSpaces,
          available: f.availableSpaces,
          maintenance: f.maintenanceSpaces,
          occupancyRate: f.occupancyRate,
          totalAreaSqm: f.totalAreaSqm,
        })),
    );
  }, [data]);

  const billingChartData = useMemo(() => {
    if (!data) return [];
    return data.commercial.billingByStatus.map((bucket) => ({
      status: bucket.status,
      totalMillion: Math.round((bucket.totalIdr / 1_000_000) * 100) / 100,
      paidMillion: Math.round((bucket.paidIdr / 1_000_000) * 100) / 100,
      outstandingMillion: Math.round((bucket.outstandingIdr / 1_000_000) * 100) / 100,
      totalIdr: bucket.totalIdr,
      paidIdr: bucket.paidIdr,
      outstandingIdr: bucket.outstandingIdr,
      count: bucket.count,
    }));
  }, [data]);

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <div className="h-8 w-64 animate-pulse rounded-md bg-[var(--bg-elevated)]" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
          <div className="h-72 animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
          <AlertTriangle className="size-6 text-[var(--brand-danger)]" />
          <p className="text-[13px] text-[var(--text-secondary)]">
            {error ?? 'Dashboard data unavailable'}
          </p>
          <Button variant="outline" size="compact" onClick={() => void loadDashboard()}>
            <RefreshCw className="size-3.5" />
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { portfolio, commercial, buildings, expiringContracts, recentAuditLogs } = data;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-page-title">Executive Portfolio Dashboard</h1>
          <p className="type-body mt-0.5">
            Live PostgreSQL &amp; PostGIS telemetry across Kawasan Pusat PT INTI Bandung.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
            Synced {new Date(data.generatedAt).toLocaleTimeString('en-GB')}
          </span>
          <Button
            variant="outline"
            size="compact"
            onClick={() => void loadDashboard()}
            disabled={loading}
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Occupancy */}
        <Card>
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="type-micro-label">Portfolio Occupancy</span>
              <Building2 className="size-4 text-[var(--text-muted)]" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono-data text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {formatPercent(portfolio.occupancyRate)}
              </span>
              <span className="font-mono-data text-[12px] text-[var(--text-secondary)]">
                {portfolio.occupiedSpaces}/{portfolio.totalSpaces} units
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full bg-[var(--status-occupied-stroke)] transition-all"
                style={{ width: `${Math.min(100, portfolio.occupancyRate)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="font-mono-data">
                Occ: {formatAreaSqm(portfolio.occupiedAreaSqm)}
              </span>
              <span className="font-mono-data">
                Avail: {formatAreaSqm(portfolio.availableAreaSqm)}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* KPI 2: Active Contract Value */}
        <Card>
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="type-micro-label">Active Contract Value</span>
              <FileText className="size-4 text-[var(--text-muted)]" />
            </div>
            <div className="font-mono-data text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              {formatIdr(commercial.activeContractValueIdr, { compact: true })}
            </div>
            <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
              {formatIdr(commercial.activeContractValueIdr)}
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px]">
              <span className="font-mono-data text-[var(--text-secondary)]">
                {commercial.activeContractCount} Active · {commercial.draftContractCount} Draft
              </span>
              <span className="font-mono-data text-[var(--text-muted)]">
                {commercial.totalTenants} Tenants
              </span>
            </div>
          </CardContent>
        </Card>

        {/* KPI 3: Billing & Collection */}
        <Card>
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="type-micro-label">Collected vs Invoiced</span>
              <Receipt className="size-4 text-[var(--text-muted)]" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono-data text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {formatPercent(commercial.collectionRatePercent)}
              </span>
              <span className="font-mono-data text-[12px] text-[var(--status-available-text)]">
                {formatIdr(commercial.totalCollectedIdr, { compact: true })}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full bg-[var(--status-available-stroke)] transition-all"
                style={{ width: `${Math.min(100, commercial.collectionRatePercent)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="font-mono-data">
                Billed: {formatIdr(commercial.totalInvoicedIdr, { compact: true })}
              </span>
              <span className="font-mono-data">
                Due: {formatIdr(commercial.totalOutstandingIdr, { compact: true })}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* KPI 4: Risk Watch (Overdue + Expiring Soon) */}
        <Card>
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="type-micro-label">Risk &amp; Renewal Watch</span>
              <Clock className="size-4 text-[var(--status-expiring-stroke)]" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono-data text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {commercial.overdueInvoiceCount}
              </span>
              <span className="text-[12px] text-[var(--text-secondary)]">Overdue Invoices</span>
            </div>
            <div className="font-mono-data text-[11px] text-[var(--status-maintenance-text)]">
              Overdue: {formatIdr(commercial.overdueAmountIdr)}
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px]">
              <span className="text-[var(--text-secondary)]">Expiring (0–30d)</span>
              <span className="font-mono-data font-medium text-[var(--status-expiring-text)]">
                {commercial.expiringSoonCount} contract(s)
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row (Recharts styled strictly with CSS variables) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Chart 1: Occupancy by Floor */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Space Occupancy by Floor</CardTitle>
              <CardDescription>
                Live unit counts per floor (Occupied vs Available vs Maintenance)
              </CardDescription>
            </div>
            <Link
              to="/map"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--brand-accent)] hover:underline"
            >
              Open Map <ArrowUpRight className="size-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {floorChartData.length === 0 ? (
              <div className="flex h-60 items-center justify-center text-[13px] text-[var(--text-muted)]">
                No floor space records available.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={floorChartData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="var(--border-subtle)"
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                      axisLine={{ stroke: 'var(--border-subtle)' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      padding={{ top: 12 }}
                      tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--bg-elevated)' }}
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontFamily: 'var(--font-mono)',
                      }}
                    />
                    <Bar
                      dataKey="occupied"
                      name="Occupied"
                      stackId="a"
                      fill="var(--status-occupied-fill)"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="available"
                      name="Available"
                      stackId="a"
                      fill="var(--status-available-fill)"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="maintenance"
                      name="Maintenance"
                      stackId="a"
                      fill="var(--status-maintenance-fill)"
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-xs bg-[var(--status-occupied-fill)]" />
                Occupied ({portfolio.occupiedSpaces})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-xs bg-[var(--status-available-fill)]" />
                Available ({portfolio.availableSpaces})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-xs bg-[var(--status-maintenance-fill)]" />
                Maintenance ({portfolio.maintenanceSpaces})
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Chart 2: Billing & Collection Breakdown */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Billing Ledger by Status</CardTitle>
              <CardDescription>
                Invoiced amounts (IDR Millions) segmented by live settlement status
              </CardDescription>
            </div>
            <Link
              to="/billing"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--brand-accent)] hover:underline"
            >
              Billing Ledger <ArrowUpRight className="size-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={billingChartData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="var(--border-subtle)"
                  />
                  <XAxis
                    dataKey="status"
                    tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                    axisLine={{ stroke: 'var(--border-subtle)' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}M`}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--bg-elevated)' }}
                    formatter={(value: unknown) => [
                      `Rp ${Number(value).toLocaleString('id-ID')} jt`,
                      'Total Billed',
                    ]}
                    contentStyle={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontFamily: 'var(--font-mono)',
                    }}
                  />
                  <Bar dataKey="totalMillion" name="Invoiced (IDR M)" radius={[4, 4, 0, 0]}>
                    {billingChartData.map((entry) => (
                      <Cell
                        key={entry.status}
                        fill={BILLING_BAR_FILL[entry.status] ?? 'var(--brand-primary)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2 border-t border-[var(--border-subtle)] pt-3">
              {commercial.billingByStatus.map((b) => (
                <div key={b.status} className="space-y-0.5">
                  <div className="type-micro-label">{b.status}</div>
                  <div className="font-mono-data text-[12px] font-medium text-[var(--text-primary)]">
                    {formatIdr(b.totalIdr, { compact: true })}
                  </div>
                  <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                    {b.count} inv
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Building & Floor Breakdown Table */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Portfolio Breakdown by Building &amp; Floor</CardTitle>
            <CardDescription>
              Total spatial footprint: {formatAreaSqm(portfolio.totalAreaSqm)} across{' '}
              {buildings.length} building(s)
            </CardDescription>
          </div>
          <Link
            to="/assets"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--brand-accent)] hover:underline"
          >
            Asset Directory <ArrowUpRight className="size-3.5" />
          </Link>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Location</TableHead>
              <TableHead className="text-right">Total Units</TableHead>
              <TableHead className="text-right">Occupied</TableHead>
              <TableHead className="text-right">Available</TableHead>
              <TableHead className="text-right">Expiring (≤30d)</TableHead>
              <TableHead className="text-right">Total Area</TableHead>
              <TableHead className="text-right">Occupied Area</TableHead>
              <TableHead className="text-right">Occupancy</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {buildings.map((b) => (
              <BuildingRows key={b.buildingId} building={b} />
            ))}
          </TableBody>
        </Table>
      </Card>

      {/* Bottom Operational Row: Expiring Contracts + Recent Audit Logs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Expiring Soon Contracts */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Expiring Contracts Watch-List (0–30 Days)</CardTitle>
              <CardDescription>Active leases approaching expiration window</CardDescription>
            </div>
            <Link
              to="/contracts?status=EXPIRING_SOON"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--brand-accent)] hover:underline"
            >
              View All <ArrowUpRight className="size-3.5" />
            </Link>
          </CardHeader>
          {expiringContracts.length === 0 ? (
            <CardContent className="py-10 text-center text-[13px] text-[var(--text-muted)]">
              No active contracts expiring within the next 30 days.
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contract / Tenant</TableHead>
                  <TableHead>Units</TableHead>
                  <TableHead className="text-right">End Date</TableHead>
                  <TableHead className="text-right">Remaining</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expiringContracts.map((ec) => (
                  <TableRow key={ec.id}>
                    <TableCell>
                      <div className="font-mono-data text-[12px] font-medium text-[var(--text-primary)]">
                        {ec.contractNumber}
                      </div>
                      <Link
                        to={`/tenants/${ec.tenantId}`}
                        className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--brand-accent)] hover:underline"
                      >
                        {ec.tenantName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {ec.assetCodes.map((code) => (
                          <Badge key={code} variant="outline" className="font-mono-data text-[10px]">
                            {code}
                          </Badge>
                        ))}
                      </div>
                      <div className="font-mono-data text-[11px] text-[var(--text-muted)] mt-0.5">
                        {formatAreaSqm(ec.totalAreaSqm)} · {formatIdr(ec.totalValueIdr, { compact: true })}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono-data text-[12px]">
                      {formatDateShort(ec.endDate)}
                    </TableCell>
                    <TableCell className="text-right">
                      <CommercialStatusBadge
                        status="EXPIRING_SOON"
                        label={`${ec.daysUntilExpiry}d left`}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>

        {/* Recent Audit Logs */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Recent Audit Activity</CardTitle>
              <CardDescription>Immutable mutation trail across contracts, ledger &amp; assets</CardDescription>
            </div>
            <Activity className="size-4 text-[var(--text-muted)]" />
          </CardHeader>
          <CardContent className="p-0">
            {recentAuditLogs.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[var(--text-muted)]">
                No audit log events recorded yet.
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {recentAuditLogs.map((log) => (
                  <li
                    key={log.id}
                    className="flex items-start justify-between gap-3 px-4 py-2.5 text-[12px]"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="font-mono-data text-[10px]">
                          {log.entityType}
                        </Badge>
                        <Badge variant="neutral" className="font-mono-data text-[10px]">
                          {log.action}
                        </Badge>
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {formatAuditSummary(log.details)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        By {log.actorName ?? 'System'}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-data text-[11px] text-[var(--text-muted)]">
                      {formatRelativeTime(log.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function BuildingRows({
  building,
}: {
  building: DashboardOverviewResponse['buildings'][number];
}) {
  return (
    <>
      <TableRow className="bg-[var(--bg-canvas)]/70 font-medium">
        <TableCell>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono-data text-[10px]">
              {building.buildingCode}
            </Badge>
            <span className="font-semibold text-[var(--text-primary)]">
              {building.buildingName}
            </span>
          </div>
        </TableCell>
        <TableCell className="text-right font-mono-data">{building.totalSpaces}</TableCell>
        <TableCell className="text-right font-mono-data text-[var(--status-occupied-text)]">
          {building.occupiedSpaces}
        </TableCell>
        <TableCell className="text-right font-mono-data text-[var(--status-available-text)]">
          {building.availableSpaces}
        </TableCell>
        <TableCell className="text-right font-mono-data text-[var(--status-expiring-text)]">
          {building.expiringSoonSpaces}
        </TableCell>
        <TableCell className="text-right font-mono-data">
          {formatAreaSqm(building.totalAreaSqm)}
        </TableCell>
        <TableCell className="text-right font-mono-data">
          {formatAreaSqm(building.occupiedAreaSqm)}
        </TableCell>
        <TableCell className="text-right font-mono-data font-semibold">
          {formatPercent(building.occupancyRate)}
        </TableCell>
      </TableRow>
      {building.floors.map((floor) => (
        <TableRow key={floor.floorId}>
          <TableCell className="pl-8">
            <span className="font-mono-data text-[11px] text-[var(--text-muted)] mr-2">
              {floor.floorCode}
            </span>
            <span className="text-[var(--text-secondary)]">{floor.floorName}</span>
          </TableCell>
          <TableCell className="text-right font-mono-data">{floor.totalSpaces}</TableCell>
          <TableCell className="text-right font-mono-data">{floor.occupiedSpaces}</TableCell>
          <TableCell className="text-right font-mono-data">{floor.availableSpaces}</TableCell>
          <TableCell className="text-right font-mono-data">{floor.expiringSoonSpaces}</TableCell>
          <TableCell className="text-right font-mono-data">
            {formatAreaSqm(floor.totalAreaSqm)}
          </TableCell>
          <TableCell className="text-right font-mono-data">
            {formatAreaSqm(floor.occupiedAreaSqm)}
          </TableCell>
          <TableCell className="text-right font-mono-data">
            {formatPercent(floor.occupancyRate)}
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}
