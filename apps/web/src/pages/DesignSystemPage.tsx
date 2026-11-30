import {
  SPATIAL_STATUSES,
  STATUS_TOKENS,
  type SpatialStatus,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
  formatPercent,
} from '@intiva/shared';
import {
  ArrowUpRight,
  Check,
  Download,
  Filter,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge, StatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface SpecimenRow {
  code: string;
  floor: string;
  subType: string;
  areaSqm: number;
  basePriceIdr: number;
  occupancyShare: number;
  leaseEnd: string | null;
  status: SpatialStatus;
}

const TABLE_SPECIMEN_ROWS: SpecimenRow[] = [
  {
    code: 'GKP-L1-01',
    floor: 'Lantai 1',
    subType: 'RETAIL',
    areaSqm: 98.5,
    basePriceIdr: 36_000_000,
    occupancyShare: 100,
    leaseEnd: '2026-12-12',
    status: 'EXPIRING_SOON',
  },
  {
    code: 'GKP-L1-02',
    floor: 'Lantai 1',
    subType: 'RETAIL',
    areaSqm: 112.0,
    basePriceIdr: 42_000_000,
    occupancyShare: 0,
    leaseEnd: null,
    status: 'AVAILABLE',
  },
  {
    code: 'GKP-L1-04',
    floor: 'Lantai 1',
    subType: 'RETAIL',
    areaSqm: 115.0,
    basePriceIdr: 37_000_000,
    occupancyShare: 0,
    leaseEnd: null,
    status: 'MAINTENANCE',
  },
  {
    code: 'GKP-L2-01',
    floor: 'Lantai 2',
    subType: 'OFFICE',
    areaSqm: 132.5,
    basePriceIdr: 45_000_000,
    occupancyShare: 100,
    leaseEnd: '2027-05-29',
    status: 'OCCUPIED',
  },
  {
    code: 'GKP-L3-04',
    floor: 'Lantai 3',
    subType: 'OFFICE',
    areaSqm: 102.0,
    basePriceIdr: 32_000_000,
    occupancyShare: 0,
    leaseEnd: null,
    status: 'RETIRED',
  },
];

const SURFACE_TOKENS = [
  { name: '--bg-canvas', role: 'App shell background', cssVar: 'var(--bg-canvas)' },
  { name: '--bg-surface', role: 'Cards, tables, sidebars, drawers', cssVar: 'var(--bg-surface)' },
  { name: '--bg-elevated', role: 'Hover rows, secondary pills, inputs', cssVar: 'var(--bg-elevated)' },
  { name: '--border-subtle', role: 'Default 1px structural dividers', cssVar: 'var(--border-subtle)' },
  { name: '--border-strong', role: 'Interactive inputs & active borders', cssVar: 'var(--border-strong)' },
  { name: '--text-primary', role: 'Primary architectural ink', cssVar: 'var(--text-primary)' },
  { name: '--text-secondary', role: 'Secondary UI labels & body', cssVar: 'var(--text-secondary)' },
  { name: '--text-muted', role: 'Micro labels & muted metadata', cssVar: 'var(--text-muted)' },
  { name: '--brand-primary', role: 'Primary action surface', cssVar: 'var(--brand-primary)' },
  { name: '--brand-accent', role: 'Selection, focus rings, map outline', cssVar: 'var(--brand-accent)' },
] as const;

export function DesignSystemPage() {
  const [statusFilter, setStatusFilter] = useState<'ALL' | SpatialStatus>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const filteredRows = TABLE_SPECIMEN_ROWS.filter((row) => {
    const matchesStatus = statusFilter === 'ALL' || row.status === statusFilter;
    const matchesQuery =
      searchTerm.trim() === '' ||
      row.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
      row.floor.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="type-micro-label">INTIVA v2 · Phase 0 Verification</span>
            <Badge variant="accent" className="font-mono-data">
              SWISS-OPERATIONAL
            </Badge>
          </div>
          <h1 className="type-page-title">Precision UI & Spatial Design System</h1>
          <p className="type-body max-w-2xl">
            Visual verification of 1px structural borders, Plus Jakarta Sans & JetBrains Mono
            tabular-nums discipline, and 1:1 status token parity between UI badges and MapLibre GL
            layers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline">
            <Download className="size-4" />
            Export Tokens
          </Button>
          <Button variant="default">
            <Plus className="size-4" />
            Primary Action
          </Button>
        </div>
      </div>

      {/* 1. Typography & Numeric Precision */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>1. Typography Scale & Numeric Discipline</CardTitle>
            <CardDescription>
              Plus Jakarta Sans for hierarchy · JetBrains Mono with tabular-nums for all data values
            </CardDescription>
          </div>
          <Badge variant="neutral" className="font-mono-data">
            4px Grid · tabular-nums
          </Badge>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3">
              <div>
                <div className="type-micro-label mb-1">Page Title · 20px / 600 / -0.02em</div>
                <div className="type-page-title">Gedung Kantor Pusat (GKP) — Floor Telemetry</div>
              </div>
              <div className="border-t border-[var(--border-subtle)] pt-3">
                <div className="type-micro-label mb-1">Section Header · 14px / 600 / -0.01em</div>
                <div className="type-section-header">Active Lease Allocations & Billing Schedule</div>
              </div>
              <div className="border-t border-[var(--border-subtle)] pt-3">
                <div className="type-micro-label mb-1">Body / Table Cell · 13px / leading-5</div>
                <div className="type-body">
                  Every container uses a crisp 1px solid border with high information density and
                  zero decorative gradients.
                </div>
              </div>
              <div className="border-t border-[var(--border-subtle)] pt-3">
                <div className="type-micro-label mb-1">
                  Micro Label / Table Header · 11px / 500 / uppercase / +0.06em
                </div>
                <div className="type-micro-label">NET LEASABLE AREA · CONTRACT VALUE (IDR)</div>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="type-micro-label">JetBrains Mono · Tabular Alignment Check</div>
            <div className="divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {[
                { label: 'Monthly Base Rate', value: formatIdr(45_000_000) },
                { label: 'Annual Contract Total', value: formatIdr(1_068_000_000) },
                { label: 'Net Leasable Area', value: formatAreaSqm(124.5) },
                { label: 'Unit Identifier', value: 'GKP-L2-04' },
                { label: 'Occupancy Ratio', value: formatPercent(83.3) },
                { label: 'Expiry Target Date', value: formatDateShort('2026-12-12') },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between px-4 py-2.5 text-[13px]"
                >
                  <span className="text-[var(--text-secondary)]">{item.label}</span>
                  <span className="font-mono-data font-medium text-[var(--text-primary)]">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Semantic Status Tokens (Synced 1:1 with MapLibre GL) */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>2. Semantic Status Tokens (UI Badge ↔ MapLibre GL Parity)</CardTitle>
            <CardDescription>
              Consumed directly from <code className="font-mono-data">@intiva/shared</code>{' '}
              <code className="font-mono-data">STATUS_TOKENS</code> — zero raw hex colors in React
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono-data">
            fillOpacity: 0.35 · stroke: 2px
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {SPATIAL_STATUSES.map((statusKey) => {
              const token = STATUS_TOKENS[statusKey];
              return (
                <div
                  key={statusKey}
                  className="flex flex-col justify-between gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge status={statusKey} />
                    <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
                      {statusKey}
                    </span>
                  </div>

                  {/* Live MapLibre Polygon Fill/Stroke Parity Preview */}
                  <div className="flex items-center gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <svg
                      width="52"
                      height="36"
                      viewBox="0 0 52 36"
                      aria-label={`${statusKey} map polygon preview`}
                      className="shrink-0"
                    >
                      <polygon
                        points="4,6 46,4 48,30 8,32"
                        fill={token.map.fill}
                        fillOpacity={token.map.fillOpacity}
                        stroke={token.map.stroke}
                        strokeWidth={token.map.strokeWidth}
                      />
                    </svg>
                    <div className="min-w-0 space-y-0.5 font-mono-data text-[11px] text-[var(--text-secondary)]">
                      <div>
                        Fill: <span className="text-[var(--text-primary)]">{token.map.fill}</span>
                      </div>
                      <div>
                        Stroke:{' '}
                        <span className="text-[var(--text-primary)]">{token.map.stroke}</span>
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        Badge: {token.badge.bg} / {token.badge.text}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 3. Surface Layering & Border Tokens */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>3. Surface Layering & 1px Border Tokens</CardTitle>
            <CardDescription>
              CSS custom properties defined in <code className="font-mono-data">globals.css</code>
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {SURFACE_TOKENS.map((item) => (
              <div
                key={item.name}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5"
              >
                <div
                  className="mb-2.5 h-10 w-full rounded border border-[var(--border-subtle)]"
                  style={{ backgroundColor: item.cssVar }}
                />
                <div className="font-mono-data text-[11px] font-medium text-[var(--text-primary)]">
                  {item.name}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{item.role}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* 4. Buttons & Form Controls */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>4. Buttons & Form Controls</CardTitle>
            <CardDescription>
              Strict heights: Standard <code className="font-mono-data">h-9 (36px)</code> ·
              Compact/Table <code className="font-mono-data">h-8 (32px)</code> · Radius{' '}
              <code className="font-mono-data">6px (rounded-md)</code>
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-3">
            <div className="type-micro-label">Standard Buttons (h-9 · 36px)</div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="default">
                <Check className="size-4" />
                Primary Ink
              </Button>
              <Button variant="accent">Accent Action</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">
                <Trash2 className="size-4" />
                Terminate
              </Button>
              <Button variant="default" disabled>
                Disabled
              </Button>
            </div>
          </div>

          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
            <div className="type-micro-label">Compact / Table Action Buttons (h-8 · 32px)</div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="default" size="compact">
                Approve
              </Button>
              <Button variant="outline" size="compact">
                <SlidersHorizontal className="size-3.5" />
                Inspect
              </Button>
              <Button variant="secondary" size="compact">
                Filter
              </Button>
              <Button variant="ghost" size="compact">
                View Log
                <ArrowUpRight className="size-3.5" />
              </Button>
            </div>
          </div>

          <div className="grid gap-4 border-t border-[var(--border-subtle)] pt-5 md:grid-cols-3">
            <div className="space-y-1.5">
              <label className="type-micro-label block" htmlFor="ds-unit-code">
                Unit Code (Monospace)
              </label>
              <Input
                id="ds-unit-code"
                defaultValue="GKP-L2-04"
                className="font-mono-data"
                placeholder="e.g. GKP-L2-04"
              />
            </div>

            <div className="space-y-1.5">
              <label className="type-micro-label block" htmlFor="ds-scheme">
                Payment Scheme
              </label>
              <Select id="ds-scheme" defaultValue="TERMIN">
                <option value="LUNAS">LUNAS (1 installment, 0% DP)</option>
                <option value="TERMIN">TERMIN (2–24 installments, 0% DP)</option>
                <option value="DP">DP (1–24 installments, &gt;0% DP)</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="type-micro-label block" htmlFor="ds-error">
                Validation Error State
              </label>
              <Input
                id="ds-error"
                hasError
                defaultValue="100"
                className="font-mono-data"
                aria-describedby="ds-error-hint"
              />
              <p id="ds-error-hint" className="text-[11px] text-[var(--brand-danger-text)]">
                DP percentage must be strictly between 0 and 100.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 5. Precision Data Table Specimen */}
      <Card>
        <CardHeader className="flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>5. Precision Data Table Specimen</CardTitle>
              <Badge variant="neutral">Static UI Specimen</Badge>
            </div>
            <CardDescription>
              Demonstrates vertical tabular-nums alignment across unit codes, area (m²), IDR rates,
              dates, and synced status badges.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter unit code..."
                className="h-8 pl-8 text-[12px]"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Filter className="size-3.5 text-[var(--text-muted)]" />
              <Select
                aria-label="Filter status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | SpatialStatus)}
                className="h-8 text-[12px] w-40"
              >
                <option value="ALL">All Statuses</option>
                {SPATIAL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_TOKENS[s].label}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Unit Code</TableHead>
              <TableHead>Floor / Type</TableHead>
              <TableHead className="text-right">Area</TableHead>
              <TableHead className="text-right">Base Rate / Mo</TableHead>
              <TableHead className="text-right">Allocation</TableHead>
              <TableHead>Lease End</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredRows.map((row) => (
              <TableRow key={row.code}>
                <TableCell className="font-mono-data font-medium text-[var(--text-primary)]">
                  {row.code}
                </TableCell>
                <TableCell>
                  <div className="text-[var(--text-primary)]">{row.floor}</div>
                  <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
                    {row.subType}
                  </div>
                </TableCell>
                <TableCell className="text-right font-mono-data">
                  {formatAreaSqm(row.areaSqm)}
                </TableCell>
                <TableCell className="text-right font-mono-data">
                  {formatIdr(row.basePriceIdr)}
                </TableCell>
                <TableCell className="text-right font-mono-data text-[var(--text-secondary)]">
                  {formatPercent(row.occupancyShare)}
                </TableCell>
                <TableCell className="font-mono-data text-[var(--text-secondary)]">
                  {formatDateShort(row.leaseEnd)}
                </TableCell>
                <TableCell>
                  <StatusBadge status={row.status} />
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="outline" size="compact">
                    Inspect
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
