import {
  ASSET_CATEGORIES,
  type AssetListItem,
  type LocationTreeNode,
  type SpatialStatus,
  formatAreaSqm,
  formatIdr,
} from '@intiva/shared';
import { AnimatePresence } from 'framer-motion';
import {
  Building2,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AssetFormDrawer } from '@/components/assets/AssetFormDrawer';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { useAuth } from '@/contexts/AuthContext';
import { type AssetListResponse, api } from '@/lib/api';

const FILTER_STATUSES: readonly SpatialStatus[] = [
  'AVAILABLE',
  'OCCUPIED',
  'EXPIRING_SOON',
  'MAINTENANCE',
  'RETIRED',
];

function extractBuildings(tree: LocationTreeNode[]): LocationTreeNode[] {
  const result: LocationTreeNode[] = [];
  const walk = (nodes: LocationTreeNode[]) => {
    for (const node of nodes) {
      if (node.type === 'BUILDING') result.push(node);
      else walk(node.children);
    }
  };
  walk(tree);
  return result;
}

export function AssetsDirectoryPage() {
  const { user } = useAuth();
  const canEdit = user?.role === 'admin' || user?.role === 'internal';
  const navigate = useNavigate();

  const [tree, setTree] = useState<LocationTreeNode[]>([]);
  const [data, setData] = useState<AssetListResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [buildingId, setBuildingId] = useState('');
  const [floorId, setFloorId] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');

  // Create / Edit drawer state
  const [drawerState, setDrawerState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    asset: AssetListItem | null;
  }>({ open: false, mode: 'create', asset: null });

  const buildings = useMemo(() => extractBuildings(tree), [tree]);
  const floors = useMemo(() => {
    const selectedBuildings = buildingId
      ? buildings.filter((b) => b.id === buildingId)
      : buildings;
    return selectedBuildings
      .flatMap((b) =>
        b.children
          .filter((c) => c.type === 'FLOOR')
          .map((f) => ({ ...f, buildingCode: b.code })),
      )
      .sort((a, b) => a.levelOrder - b.levelOrder);
  }, [buildings, buildingId]);

  useEffect(() => {
    api
      .getLocationsTree()
      .then(({ tree: fetched }) => setTree(fetched))
      .catch(() => setTree([]));
  }, []);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listAssets({
        buildingId: buildingId || undefined,
        floorId: floorId || undefined,
        category: category || undefined,
        status: status || undefined,
        search: search.trim() || undefined,
        page: 1,
        pageSize: 100,
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [buildingId, floorId, category, status, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAssets();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadAssets]);

  const hasActiveFilters = Boolean(search || buildingId || floorId || category || status);

  const resetFilters = () => {
    setSearch('');
    setBuildingId('');
    setFloorId('');
    setCategory('');
    setStatus('');
  };

  const handleLocateOnMap = (asset: AssetListItem) => {
    const params = new URLSearchParams();
    if (asset.buildingId) params.set('buildingId', asset.buildingId);
    params.set('floorId', asset.locationId);
    params.set('assetId', asset.id);
    navigate(`/map?${params.toString()}`);
  };

  const summary = data?.summary;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-page-title">Assets & Units</h1>
          <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
            Polymorphic registry of leasable spaces, building facilities, and equipment synced with
            PostGIS.
          </p>
        </div>

        {canEdit && (
          <Button
            onClick={() =>
              setDrawerState({ open: true, mode: 'create', asset: null })
            }
          >
            <Plus className="size-4" />
            Register Asset
          </Button>
        )}
      </div>

      {/* KPI Telemetry Strip (100% live from PostgreSQL summary) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="px-4 py-3">
          <div className="type-micro-label">Matching Assets</div>
          <div className="mt-1 font-mono-data text-[20px] font-semibold text-[var(--text-primary)]">
            {summary ? summary.total : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            Across filtered scope
          </div>
        </Card>

        <Card className="px-4 py-3">
          <div className="type-micro-label">Total Net Area</div>
          <div className="mt-1 font-mono-data text-[20px] font-semibold text-[var(--text-primary)]">
            {summary ? formatAreaSqm(summary.totalAreaSqm) : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            Spatial inventory
          </div>
        </Card>

        <Card className="px-4 py-3">
          <div className="type-micro-label">Available / Vacant</div>
          <div className="mt-1 font-mono-data text-[20px] font-semibold text-[var(--text-primary)]">
            {summary ? summary.available : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            Ready for allocation
          </div>
        </Card>

        <Card className="px-4 py-3">
          <div className="type-micro-label">Occupied · Expiring ≤30d</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono-data">
            <span className="text-[20px] font-semibold text-[var(--text-primary)]">
              {summary ? summary.occupied : '—'}
            </span>
            <span className="text-[12px] text-[var(--text-muted)]">
              ({summary ? summary.expiringSoon : 0} expiring)
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            {summary ? `${summary.maintenance} in maintenance` : 'Live contract state'}
          </div>
        </Card>
      </div>

      {/* Filter Bar */}
      <Card className="p-3.5">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_0.9fr_1fr_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, name, sub-type, tenant..."
              className="pl-9"
            />
          </div>

          <Select
            aria-label="Filter by Building"
            value={buildingId}
            onChange={(e) => {
              setBuildingId(e.target.value);
              setFloorId('');
            }}
          >
            <option value="">All Buildings</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by Floor"
            value={floorId}
            onChange={(e) => setFloorId(e.target.value)}
          >
            <option value="">All Floors</option>
            {floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.buildingCode} · {f.name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All Categories</option>
            {ASSET_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by Status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            {FILTER_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st.replace('_', ' ')}
              </option>
            ))}
          </Select>

          {hasActiveFilters && (
            <Button variant="outline" onClick={resetFilters} title="Clear all filters">
              <RotateCcw className="size-3.5" />
              Reset
            </Button>
          )}
        </div>
      </Card>

      {/* High-Density Asset Data Table */}
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Asset Name</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Area</TableHead>
              <TableHead className="text-right">Base Rate / Mo</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Tenant / Expiry</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && !data ? (
              Array.from({ length: 6 }).map((_, idx) => (
                <TableRow key={idx}>
                  <TableCell colSpan={9}>
                    <div className="h-5 w-full animate-pulse rounded bg-[var(--bg-elevated)]" />
                  </TableCell>
                </TableRow>
              ))
            ) : !data || data.items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-[var(--text-muted)]">
                  No assets matched the current filter criteria.
                </TableCell>
              </TableRow>
            ) : (
              data.items.map((asset) => (
                <TableRow key={asset.id}>
                  <TableCell className="font-mono-data font-semibold whitespace-nowrap">
                    {asset.code}
                  </TableCell>
                  <TableCell className="max-w-[180px]">
                    <div className="truncate font-medium text-[var(--text-primary)]">
                      {asset.name}
                    </div>
                    {asset.subType && (
                      <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                        {asset.subType}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
                      <Building2 className="size-3 shrink-0 text-[var(--text-muted)]" />
                      <span className="font-mono-data text-[11px] font-medium text-[var(--text-primary)]">
                        {asset.locationCode}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="neutral" className="font-mono-data text-[10px]">
                      {asset.category}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono-data whitespace-nowrap">
                    {asset.areaSqm !== null ? formatAreaSqm(asset.areaSqm) : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono-data whitespace-nowrap">
                    {asset.basePriceIdr > 0 ? formatIdr(asset.basePriceIdr) : '—'}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={asset.displayStatus} />
                  </TableCell>
                  <TableCell className="max-w-[200px]">
                    {asset.tenantName ? (
                      <div>
                        <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                          {asset.tenantName}
                        </div>
                        {asset.daysUntilExpiry !== null && (
                          <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                            {asset.daysUntilExpiry >= 0
                              ? `${asset.daysUntilExpiry}d remaining`
                              : `${Math.abs(asset.daysUntilExpiry)}d past end`}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-[12px] text-[var(--text-muted)]">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {asset.hasGeometry && (
                        <Button
                          variant="outline"
                          size="compact"
                          onClick={() => handleLocateOnMap(asset)}
                          title="Locate polygon on Spatial Map"
                        >
                          <MapPin className="size-3.5 text-[var(--brand-accent)]" />
                          Locate
                        </Button>
                      )}
                      {canEdit && (
                        <Button
                          variant="ghost"
                          size="compactIcon"
                          onClick={() =>
                            setDrawerState({ open: true, mode: 'edit', asset })
                          }
                          title="Edit asset"
                          aria-label={`Edit ${asset.code}`}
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

      {/* Create / Edit Asset Drawer */}
      <AnimatePresence>
        {drawerState.open && (
          <AssetFormDrawer
            mode={drawerState.mode}
            asset={drawerState.asset}
            locationsTree={tree}
            onClose={() =>
              setDrawerState({ open: false, mode: 'create', asset: null })
            }
            onSaved={() => void loadAssets()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
