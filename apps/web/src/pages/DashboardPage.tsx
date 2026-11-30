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
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, api } from '@/lib/api';

function getIndonesianGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) return 'Selamat pagi';
  if (hour >= 11 && hour < 15) return 'Selamat siang';
  if (hour >= 15 && hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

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

const BILLING_GRADIENT_IDS: Record<string, string> = {
  PAID: 'url(#gradPaid)',
  PARTIAL: 'url(#gradPartial)',
  ISSUED: 'url(#gradIssued)',
  OVERDUE: 'url(#gradOverdue)',
};

/** 1. Emerald Hero Micro-Viz: Dot-Matrix Bar Chart */
function DotMatrixMicroViz({ ratePercent }: { ratePercent: number }) {
  const cols = 18;
  const rows = 5;
  const clamped = Math.max(0, Math.min(100, ratePercent));
  const wave = [0.45, 0.62, 0.55, 0.78, 0.68, 0.85, 0.74, 0.92, 0.82, 0.96, 0.76, 0.88, 0.94, 0.72, 0.86, 0.98, 0.84, 1.0];
  const activeCols = Math.round((clamped / 100) * cols);

  return (
    <svg
      viewBox="0 0 232 42"
      className="h-[42px] w-full overflow-visible"
      aria-hidden="true"
      data-testid="microviz-dot-matrix"
    >
      {Array.from({ length: cols }).map((_, colIdx) => {
        const colHeight = Math.max(1, Math.round((wave[colIdx % wave.length] ?? 0.7) * rows));
        const isCollectedCol = colIdx < activeCols;
        return Array.from({ length: rows }).map((__, rowIdx) => {
          const fromBottom = rows - 1 - rowIdx;
          const lit = fromBottom < colHeight;
          const cx = 6 + colIdx * 13;
          const cy = 5 + rowIdx * 8;
          return (
            <circle
              key={`${colIdx}-${rowIdx}`}
              cx={cx}
              cy={cy}
              r={2.4}
              fill={
                lit && isCollectedCol
                  ? 'rgba(255, 255, 255, 0.94)'
                  : lit
                    ? 'rgba(255, 255, 255, 0.42)'
                    : 'rgba(255, 255, 255, 0.16)'
              }
            />
          );
        });
      })}
    </svg>
  );
}

/** 2. Cobalt Hero Micro-Viz: Spatial Waffle / Grid Matrix */
function WaffleGridMicroViz({ occupancyRate }: { occupancyRate: number }) {
  const cols = 16;
  const rows = 3;
  const totalCells = cols * rows;
  const occupiedCells = Math.round((Math.max(0, Math.min(100, occupancyRate)) / 100) * totalCells);

  return (
    <svg
      viewBox="0 0 236 42"
      className="h-[42px] w-full overflow-visible"
      aria-hidden="true"
      data-testid="microviz-waffle-grid"
    >
      {Array.from({ length: totalCells }).map((_, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const isOccupied = idx < occupiedCells;
        return (
          <rect
            key={idx}
            x={col * 14.8}
            y={row * 14}
            width={10.8}
            height={10.2}
            rx={3}
            fill={isOccupied ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.20)'}
          />
        );
      })}
    </svg>
  );
}

/** 3. Magenta Hero Micro-Viz: Radial Arc Gauge */
function RadialArcGaugeMicroViz({
  riskCount,
  totalContracts,
}: {
  riskCount: number;
  totalContracts: number;
}) {
  const ratio =
    totalContracts > 0
      ? Math.min(1, Math.max(0.12, riskCount / Math.max(4, totalContracts)))
      : riskCount > 0
        ? 0.45
        : 0.08;
  const arcLength = 176;
  const dashOffset = arcLength * (1 - ratio);

  return (
    <svg
      viewBox="0 0 236 46"
      className="h-[46px] w-full overflow-visible"
      aria-hidden="true"
      data-testid="microviz-radial-gauge"
    >
      {/* Subtle scale ticks */}
      {Array.from({ length: 13 }).map((_, idx) => {
        const angle = Math.PI + (idx / 12) * Math.PI;
        const x1 = 118 + Math.cos(angle) * 66;
        const y1 = 42 + Math.sin(angle) * 34;
        const x2 = 118 + Math.cos(angle) * 72;
        const y2 = 42 + Math.sin(angle) * 38;
        return (
          <line
            key={idx}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="rgba(255, 255, 255, 0.28)"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        );
      })}
      {/* Track Arc */}
      <path
        d="M 56 41 A 62 33 0 0 1 180 41"
        fill="none"
        stroke="rgba(255, 255, 255, 0.22)"
        strokeWidth={6}
        strokeLinecap="round"
      />
      {/* Active Exposure Arc */}
      <path
        d="M 56 41 A 62 33 0 0 1 180 41"
        fill="none"
        stroke="rgba(255, 255, 255, 0.96)"
        strokeWidth={6}
        strokeLinecap="round"
        strokeDasharray={arcLength}
        strokeDashoffset={dashOffset}
      />
      <text
        x="118"
        y="39"
        textAnchor="middle"
        fill="rgba(255, 255, 255, 0.88)"
        fontSize="10"
        fontFamily="var(--font-mono)"
        fontWeight="600"
      >
        {riskCount === 0 ? 'NOMINAL' : `${riskCount} WATCH`}
      </text>
    </svg>
  );
}

/** 4. Night Ink Hero Micro-Viz: Vertical Equalizer / Spark Bars */
function EqualizerSparkMicroViz({ activeCount }: { activeCount: number }) {
  const heights = [
    14, 22, 18, 28, 34, 24, 38, 29, 20, 32, 40, 26, 35, 22, 30, 39, 27, 36, 42, 31, 25, 37, 29, 34,
  ];
  const highlightThreshold = Math.max(4, Math.min(22, activeCount * 4));

  return (
    <svg
      viewBox="0 0 240 42"
      className="h-[42px] w-full overflow-visible"
      aria-hidden="true"
      data-testid="microviz-equalizer-bars"
    >
      {heights.map((h, idx) => {
        const x = idx * 10;
        const y = 42 - h;
        const isAccent = idx >= 24 - highlightThreshold;
        return (
          <rect
            key={idx}
            x={x}
            y={y}
            width={5.5}
            height={h}
            rx={2.75}
            fill={
              idx === 18 || idx === 21
                ? '#18C964'
                : isAccent
                  ? 'rgba(255, 255, 255, 0.88)'
                  : 'rgba(255, 255, 255, 0.24)'
            }
          />
        );
      })}
    </svg>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const firstName = useMemo(() => {
    const raw = user?.fullName?.trim();
    if (!raw) return 'Operator';
    return raw.split(/\s+/)[0] ?? 'Operator';
  }, [user?.fullName]);

  const greeting = useMemo(() => getIndonesianGreeting(), []);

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

  // Geometry-matched skeleton loader
  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-9 w-72 animate-pulse rounded-full bg-black/[0.06]" />
            <div className="h-4 w-96 animate-pulse rounded-full bg-black/[0.04]" />
          </div>
          <div className="h-10 w-48 animate-pulse rounded-full bg-white/80" />
        </div>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-[224px] animate-pulse rounded-[20px] border border-black/[0.05] bg-white/75"
            />
          ))}
        </div>
        <div className="grid grid-cols-12 gap-6">
          <div className="col-span-12 xl:col-span-7 h-80 animate-pulse rounded-[20px] bg-white/75" />
          <div className="col-span-12 xl:col-span-5 h-80 animate-pulse rounded-[20px] bg-white/75" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-4 py-16 text-center">
          <AlertTriangle className="size-7 text-[var(--brand-danger)]" />
          <p className="text-[14px] text-[var(--text-secondary)]">
            {error ?? 'Dashboard telemetry currently unavailable'}
          </p>
          <Button variant="default" onClick={() => void loadDashboard()}>
            <RefreshCw className="size-4" />
            Retry Telemetry Sync
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { portfolio, commercial, buildings, expiringContracts, recentAuditLogs } = data;
  const totalRiskCount = commercial.expiringSoonCount + commercial.overdueInvoiceCount;
  const syncedTime = new Date(data.generatedAt).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="space-y-6">
      {/* =====================================================================
          GREETING HEADER: Plus Jakarta Sans 30px + Status Pill & Refresh Pill
          ===================================================================== */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] lg:text-[32px] font-semibold tracking-[-0.03em] leading-[1.18] text-[var(--ink)]">
            {greeting}, {firstName}
          </h1>
          <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
            Kawasan Pusat PT INTI Bandung · Live PostgreSQL &amp; PostGIS spatial portfolio telemetry
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex h-10 items-center gap-2 rounded-full border border-black/[0.06] bg-white/85 px-4 shadow-[0_4px_16px_rgba(14,15,18,0.04)] backdrop-blur-md">
            <span className="size-2 rounded-full bg-[var(--emerald)]" />
            <span className="font-mono-data text-[12px] font-medium text-[var(--text-secondary)]">
              Synced {syncedTime}
            </span>
          </div>
          <Button
            variant="default"
            onClick={() => void loadDashboard()}
            disabled={loading}
          >
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* =====================================================================
          4 HERO GRADIENT KPI TILES (rounded-[20px], JetBrains Mono 32px, SVG Micro-Viz)
          ===================================================================== */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. EMERALD CARD — Collected Revenue / Collection Rate */}
        <div
          className="relative flex flex-col justify-between overflow-hidden rounded-[20px] border border-white/20 p-6 text-white shadow-[0_14px_34px_rgba(16,169,82,0.24)]"
          style={{
            background:
              'radial-gradient(120% 100% at 100% 0%, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0) 55%), linear-gradient(145deg, #18CE66 0%, #10A952 48%, #096E35 100%)',
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-white/95">
                Collected Revenue
              </span>
              <span className="flex size-8 items-center justify-center rounded-full border border-white/15 bg-black/15 backdrop-blur-sm">
                <Receipt className="size-4 text-white" />
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span className="font-mono-data text-[32px] leading-none font-bold tracking-[-0.03em] drop-shadow-[0_1px_1px_rgba(0,0,0,0.12)]">
                {formatPercent(commercial.collectionRatePercent)}
              </span>
              <span className="font-mono-data rounded-full border border-white/15 bg-black/15 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                {formatIdr(commercial.totalCollectedIdr, { compact: true })}
              </span>
            </div>

            <div className="font-mono-data mt-2 flex items-center justify-between text-[11.5px] text-white/95">
              <span>Billed {formatIdr(commercial.totalInvoicedIdr, { compact: true })}</span>
              <span>Due {formatIdr(commercial.totalOutstandingIdr, { compact: true })}</span>
            </div>
          </div>

          <div className="mt-5 border-t border-white/20 pt-3.5">
            <DotMatrixMicroViz ratePercent={commercial.collectionRatePercent} />
          </div>
        </div>

        {/* 2. COBALT CARD — Portfolio Occupancy */}
        <div
          className="relative flex flex-col justify-between overflow-hidden rounded-[20px] border border-white/20 p-6 text-white shadow-[0_14px_34px_rgba(46,91,255,0.22)]"
          style={{
            background:
              'radial-gradient(120% 100% at 100% 0%, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 55%), linear-gradient(145deg, #4B73FF 0%, #2E5BFF 55%, #1B3FD1 100%)',
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-white/85">
                Portfolio Occupancy
              </span>
              <span className="flex size-8 items-center justify-center rounded-full bg-white/18 backdrop-blur-sm">
                <Building2 className="size-4 text-white" />
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span className="font-mono-data text-[32px] leading-none font-bold tracking-[-0.03em]">
                {formatPercent(portfolio.occupancyRate)}
              </span>
              <span className="font-mono-data rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm">
                {portfolio.occupiedSpaces}/{portfolio.totalSpaces} units
              </span>
            </div>

            <div className="font-mono-data mt-2 flex items-center justify-between text-[11.5px] text-white/85">
              <span>Occ {formatAreaSqm(portfolio.occupiedAreaSqm)}</span>
              <span>Avail {formatAreaSqm(portfolio.availableAreaSqm)}</span>
            </div>
          </div>

          <div className="mt-5 border-t border-white/18 pt-3.5">
            <WaffleGridMicroViz occupancyRate={portfolio.occupancyRate} />
          </div>
        </div>

        {/* 3. MAGENTA CARD — Risk & Renewal Watch */}
        <div
          className="relative flex flex-col justify-between overflow-hidden rounded-[20px] border border-white/20 p-6 text-white shadow-[0_14px_34px_rgba(172,34,196,0.24)]"
          style={{
            background:
              'radial-gradient(120% 100% at 100% 0%, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0) 55%), linear-gradient(145deg, #CA3BE2 0%, #AC22C4 50%, #6E1183 100%)',
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-white/95">
                Risk &amp; Renewal Watch
              </span>
              <span className="flex size-8 items-center justify-center rounded-full border border-white/15 bg-black/15 backdrop-blur-sm">
                <Clock className="size-4 text-white" />
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span className="font-mono-data text-[32px] leading-none font-bold tracking-[-0.03em] drop-shadow-[0_1px_1px_rgba(0,0,0,0.12)]">
                {totalRiskCount}
              </span>
              <span className="font-mono-data rounded-full border border-white/15 bg-black/15 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                {commercial.expiringSoonCount} exp · {commercial.overdueInvoiceCount} ovd
              </span>
            </div>

            <div className="font-mono-data mt-2 flex items-center justify-between text-[11.5px] text-white/95">
              <span>0–30d window</span>
              <span>Overdue {formatIdr(commercial.overdueAmountIdr, { compact: true })}</span>
            </div>
          </div>

          <div className="mt-4 border-t border-white/20 pt-3">
            <RadialArcGaugeMicroViz
              riskCount={totalRiskCount}
              totalContracts={commercial.activeContractCount + commercial.overdueInvoiceCount}
            />
          </div>
        </div>

        {/* 4. NIGHT INK CARD — Active Contract Value */}
        <div
          className="relative flex flex-col justify-between overflow-hidden rounded-[20px] border border-white/10 p-6 text-white shadow-[0_16px_38px_rgba(14,15,18,0.24)]"
          style={{
            background:
              'radial-gradient(120% 100% at 100% 0%, rgba(46,91,255,0.24) 0%, rgba(46,91,255,0) 58%), linear-gradient(145deg, #1E212B 0%, #12141A 52%, #0E0F12 100%)',
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-white/75">
                Active Contract Value
              </span>
              <span className="flex size-8 items-center justify-center rounded-full bg-white/12 backdrop-blur-sm">
                <FileText className="size-4 text-white" />
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span className="font-mono-data text-[32px] leading-none font-bold tracking-[-0.03em]">
                {formatIdr(commercial.activeContractValueIdr, { compact: true })}
              </span>
              <span className="font-mono-data rounded-full bg-white/14 px-2.5 py-1 text-[11px] font-semibold text-white/90">
                {commercial.activeContractCount} active
              </span>
            </div>

            <div className="font-mono-data mt-2 flex items-center justify-between text-[11.5px] text-white/70">
              <span className="truncate">{formatIdr(commercial.activeContractValueIdr)}</span>
              <span className="shrink-0">{commercial.totalTenants} tenants</span>
            </div>
          </div>

          <div className="mt-5 border-t border-white/12 pt-3.5">
            <EqualizerSparkMicroViz activeCount={commercial.activeContractCount} />
          </div>
        </div>
      </div>

      {/* =====================================================================
          12-COLUMN BENTO ANALYTICS GRID (gap-6)
          ===================================================================== */}
      <div className="grid grid-cols-12 gap-6">
        {/* Chart 1: Space Occupancy by Floor (7 cols) */}
        <Card className="col-span-12 xl:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Space Occupancy by Floor</CardTitle>
              <CardDescription>
                Live unit distribution across floors (Occupied, Available &amp; Maintenance)
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="compact">
              <Link to="/map">
                Spatial Map <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {floorChartData.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-[14px] text-[var(--text-muted)]">
                No floor space records available.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={floorChartData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                    barSize={56}
                  >
                    <CartesianGrid
                      strokeDasharray="4 4"
                      vertical={false}
                      stroke="rgba(14, 15, 18, 0.06)"
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11.5, fill: '#747A8A', fontFamily: 'var(--font-mono)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      padding={{ top: 12 }}
                      tick={{ fontSize: 11.5, fill: '#747A8A', fontFamily: 'var(--font-mono)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(14, 15, 18, 0.03)', radius: 10 }}
                      contentStyle={{
                        backgroundColor: 'rgba(255, 255, 255, 0.96)',
                        borderColor: 'rgba(14, 15, 18, 0.08)',
                        borderRadius: '14px',
                        boxShadow: '0 12px 32px rgba(14, 15, 18, 0.10)',
                        fontSize: '12px',
                        fontFamily: 'var(--font-mono)',
                      }}
                    />
                    <Bar
                      dataKey="occupied"
                      name="Occupied"
                      stackId="a"
                      fill="#2E5BFF"
                      radius={[0, 0, 4, 4]}
                    />
                    <Bar
                      dataKey="available"
                      name="Available"
                      stackId="a"
                      fill="#18C964"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="maintenance"
                      name="Maintenance"
                      stackId="a"
                      fill="#C02FD8"
                      radius={[8, 8, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-black/[0.05] pt-4 text-[12px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-2 rounded-full bg-black/[0.03] px-3 py-1">
                <span className="size-2 rounded-full bg-[#2E5BFF]" />
                Occupied <span className="font-mono-data font-semibold">{portfolio.occupiedSpaces}</span>
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-black/[0.03] px-3 py-1">
                <span className="size-2 rounded-full bg-[#18C964]" />
                Available <span className="font-mono-data font-semibold">{portfolio.availableSpaces}</span>
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-black/[0.03] px-3 py-1">
                <span className="size-2 rounded-full bg-[#C02FD8]" />
                Maintenance <span className="font-mono-data font-semibold">{portfolio.maintenanceSpaces}</span>
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Chart 2: Billing Ledger by Status (5 cols) */}
        <Card className="col-span-12 xl:col-span-5">
          <CardHeader>
            <div>
              <CardTitle>Billing Ledger by Status</CardTitle>
              <CardDescription>
                Invoiced volume (IDR Millions) by live settlement bucket
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="compact">
              <Link to="/billing">
                Ledger <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={billingChartData}
                  margin={{ top: 8, right: 8, left: -6, bottom: 4 }}
                  barSize={56}
                >
                  <defs>
                    <linearGradient id="gradPaid" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#18C964" stopOpacity={0.95} />
                      <stop offset="100%" stopColor="#18C964" stopOpacity={0.55} />
                    </linearGradient>
                    <linearGradient id="gradPartial" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#F59E0B" stopOpacity={0.95} />
                      <stop offset="100%" stopColor="#F59E0B" stopOpacity={0.55} />
                    </linearGradient>
                    <linearGradient id="gradIssued" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2E5BFF" stopOpacity={0.95} />
                      <stop offset="100%" stopColor="#2E5BFF" stopOpacity={0.55} />
                    </linearGradient>
                    <linearGradient id="gradOverdue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#EF4444" stopOpacity={0.95} />
                      <stop offset="100%" stopColor="#EF4444" stopOpacity={0.55} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="4 4"
                    vertical={false}
                    stroke="rgba(14, 15, 18, 0.06)"
                  />
                  <XAxis
                    dataKey="status"
                    tick={{ fontSize: 11, fill: '#747A8A', fontFamily: 'var(--font-mono)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#747A8A', fontFamily: 'var(--font-mono)' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}M`}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(14, 15, 18, 0.03)', radius: 10 }}
                    formatter={(value: unknown) => [
                      `Rp ${Number(value).toLocaleString('id-ID')} jt`,
                      'Total Billed',
                    ]}
                    contentStyle={{
                      backgroundColor: 'rgba(255, 255, 255, 0.96)',
                      borderColor: 'rgba(14, 15, 18, 0.08)',
                      borderRadius: '14px',
                      boxShadow: '0 12px 32px rgba(14, 15, 18, 0.10)',
                      fontSize: '12px',
                      fontFamily: 'var(--font-mono)',
                    }}
                  />
                  <Bar dataKey="totalMillion" name="Invoiced (IDR M)" radius={[10, 10, 4, 4]}>
                    {billingChartData.map((entry) => (
                      <Cell
                        key={entry.status}
                        fill={BILLING_GRADIENT_IDS[entry.status] ?? 'var(--ink)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-black/[0.05] pt-4 sm:grid-cols-4">
              {commercial.billingByStatus.map((b) => (
                <div key={b.status} className="rounded-[14px] bg-black/[0.025] px-3 py-2">
                  <div className="type-micro-label text-[10px]">{b.status}</div>
                  <div className="font-mono-data mt-0.5 text-[12.5px] font-semibold text-[var(--ink)]">
                    {formatIdr(b.totalIdr, { compact: true })}
                  </div>
                  <div className="font-mono-data text-[10.5px] text-[var(--text-muted)]">
                    {b.count} inv
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Building & Floor Portfolio Breakdown Table (12 cols) */}
        <Card className="col-span-12 overflow-hidden">
          <CardHeader>
            <div>
              <CardTitle>Portfolio Breakdown by Building &amp; Floor</CardTitle>
              <CardDescription>
                Total spatial footprint: {formatAreaSqm(portfolio.totalAreaSqm)} across{' '}
                {buildings.length} building(s)
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="compact">
              <Link to="/assets">
                Asset Directory <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>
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

        {/* Expiring Contracts Watch-List (7 cols) */}
        <Card className="col-span-12 lg:col-span-7 overflow-hidden">
          <CardHeader>
            <div>
              <CardTitle>Expiring Contracts Watch-List (0–30 Days)</CardTitle>
              <CardDescription>Active leases approaching renewal or release window</CardDescription>
            </div>
            <Button asChild variant="outline" size="compact">
              <Link to="/contracts?status=EXPIRING_SOON">
                View All <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          {expiringContracts.length === 0 ? (
            <CardContent className="py-12 text-center text-[14px] text-[var(--text-muted)]">
              No active contracts expiring within the next 30 days.
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contract &amp; Lessee</TableHead>
                  <TableHead>Units &amp; Area</TableHead>
                  <TableHead className="text-right">End Date</TableHead>
                  <TableHead className="text-right">Countdown</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expiringContracts.map((ec) => (
                  <TableRow key={ec.id}>
                    <TableCell>
                      <div className="font-mono-data text-[13px] font-semibold text-[var(--ink)]">
                        {ec.contractNumber}
                      </div>
                      <Link
                        to={`/tenants/${ec.tenantId}`}
                        className="text-[13px] text-[var(--text-secondary)] hover:text-[var(--cobalt)] hover:underline"
                      >
                        {ec.tenantName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {ec.assetCodes.map((code) => (
                          <Badge key={code} variant="outline" className="font-mono-data text-[10.5px]">
                            {code}
                          </Badge>
                        ))}
                      </div>
                      <div className="font-mono-data mt-1 text-[11.5px] text-[var(--text-muted)]">
                        {formatAreaSqm(ec.totalAreaSqm)} · {formatIdr(ec.totalValueIdr, { compact: true })}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono-data text-[13px]">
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

        {/* Recent Audit Activity (5 cols) */}
        <Card className="col-span-12 lg:col-span-5 overflow-hidden">
          <CardHeader>
            <div>
              <CardTitle>Recent Audit Activity</CardTitle>
              <CardDescription>Immutable mutation log across contracts &amp; assets</CardDescription>
            </div>
            <span className="flex size-9 items-center justify-center rounded-full bg-black/[0.04] text-[var(--text-secondary)]">
              <Activity className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="p-0">
            {recentAuditLogs.length === 0 ? (
              <div className="py-12 text-center text-[14px] text-[var(--text-muted)]">
                No audit log events recorded yet.
              </div>
            ) : (
              <ul className="divide-y divide-black/[0.05]">
                {recentAuditLogs.map((log) => (
                  <li
                    key={log.id}
                    className="flex items-start justify-between gap-3 px-6 py-3.5 text-[13px] transition-colors hover:bg-black/[0.015]"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className="font-mono-data text-[10px]">
                          {log.entityType}
                        </Badge>
                        <Badge variant="neutral" className="font-mono-data text-[10px]">
                          {log.action}
                        </Badge>
                      </div>
                      <div className="truncate font-medium text-[var(--ink)]">
                        {formatAuditSummary(log.details)}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)]">
                        By {log.actorName ?? 'System'}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-data text-[11.5px] text-[var(--text-muted)]">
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
      <TableRow className="bg-black/[0.02] font-medium">
        <TableCell>
          <div className="flex items-center gap-2.5">
            <Badge variant="outline" className="font-mono-data text-[11px] font-semibold">
              {building.buildingCode}
            </Badge>
            <span className="font-semibold text-[var(--ink)]">{building.buildingName}</span>
          </div>
        </TableCell>
        <TableCell className="text-right font-mono-data font-semibold">
          {building.totalSpaces}
        </TableCell>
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
        <TableCell className="text-right">
          <div className="inline-flex items-center justify-end gap-2.5">
            <div className="hidden sm:block h-1.5 w-16 overflow-hidden rounded-full bg-black/[0.06]">
              <div
                className="h-full rounded-full bg-[var(--cobalt)]"
                style={{ width: `${Math.min(100, building.occupancyRate)}%` }}
              />
            </div>
            <span className="font-mono-data font-semibold text-[var(--ink)]">
              {formatPercent(building.occupancyRate)}
            </span>
          </div>
        </TableCell>
      </TableRow>
      {building.floors.map((floor) => (
        <TableRow key={floor.floorId}>
          <TableCell className="pl-10">
            <span className="font-mono-data mr-2 rounded-full bg-black/[0.04] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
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
