import {
  type FloorFeatureProperties,
  type FloorGeoJsonResponse,
  type GeoBbox,
  type LocationTreeNode,
  STATUS_TOKENS,
  type SpatialStatus,
  buildMapLibreStatusColorExpression,
  formatAreaSqm,
  formatPercent,
} from '@intiva/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2,
  Layers,
  Maximize2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AssetInspectorDrawer } from '@/components/map/AssetInspectorDrawer';
import { ImportSvgModal } from '@/components/map/ImportSvgModal';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION, cn } from '@/lib/utils';

// Pin MapLibre GL v6 WebWorker URL cleanly for both Vite dev and production builds
maplibregl.setWorkerUrl(maplibreWorkerUrl);

const OPENFREEMAP_POSITRON_STYLE = 'https://tiles.openfreemap.org/styles/positron';

const LEGEND_STATUSES: readonly SpatialStatus[] = [
  'AVAILABLE',
  'OCCUPIED',
  'EXPIRING_SOON',
  'MAINTENANCE',
  'RETIRED',
];

function readCssToken(varName: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return val || fallback;
}

interface HoverTooltipState {
  x: number;
  y: number;
  props: FloorFeatureProperties;
}

function collectBuildings(tree: LocationTreeNode[]): LocationTreeNode[] {
  const result: LocationTreeNode[] = [];
  const walk = (nodes: LocationTreeNode[]) => {
    for (const node of nodes) {
      if (node.type === 'BUILDING') {
        result.push(node);
      } else {
        walk(node.children);
      }
    }
  };
  walk(tree);
  return result;
}

function collectSiteAndBuildingFeatures(tree: LocationTreeNode[]) {
  const features: Array<{
    type: 'Feature';
    id: string;
    geometry: NonNullable<LocationTreeNode['geom']>;
    properties: { id: string; code: string; name: string; locationType: string };
  }> = [];

  const walk = (nodes: LocationTreeNode[]) => {
    for (const node of nodes) {
      if ((node.type === 'SITE' || node.type === 'BUILDING') && node.geom) {
        features.push({
          type: 'Feature',
          id: node.id,
          geometry: node.geom,
          properties: {
            id: node.id,
            code: node.code,
            name: node.name,
            locationType: node.type,
          },
        });
      }
      walk(node.children);
    }
  };
  walk(tree);

  return {
    type: 'FeatureCollection' as const,
    features,
  };
}

export function MapWorkspacePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [tree, setTree] = useState<LocationTreeNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(true);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [selectedFloorId, setSelectedFloorId] = useState<string | null>(null);

  const [floorGeoJson, setFloorGeoJson] = useState<FloorGeoJsonResponse | null>(null);
  const [floorLoading, setFloorLoading] = useState(false);

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<HoverTooltipState | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const buildings = useMemo(() => collectBuildings(tree), [tree]);
  const activeBuilding = useMemo(
    () => buildings.find((b) => b.id === selectedBuildingId) ?? buildings[0] ?? null,
    [buildings, selectedBuildingId],
  );
  const floors = useMemo(
    () =>
      (activeBuilding?.children ?? [])
        .filter((c) => c.type === 'FLOOR')
        .sort((a, b) => a.levelOrder - b.levelOrder),
    [activeBuilding],
  );
  const activeFloor = useMemo(
    () => floors.find((f) => f.id === selectedFloorId) ?? floors[0] ?? null,
    [floors, selectedFloorId],
  );

  const selectedFeaturePreview = useMemo(() => {
    if (!selectedAssetId || !floorGeoJson) return null;
    return floorGeoJson.features.find((f) => f.properties.id === selectedAssetId)?.properties ?? null;
  }, [selectedAssetId, floorGeoJson]);

  // 1. Load Location Tree & honor ?floorId=&assetId= deep links
  const loadTree = useCallback(async () => {
    setTreeLoading(true);
    try {
      const { tree: fetchedTree } = await api.getLocationsTree();
      setTree(fetchedTree);

      const bldgs = collectBuildings(fetchedTree);
      const paramFloorId = searchParams.get('floorId');
      const paramAssetId = searchParams.get('assetId');

      if (paramFloorId) {
        for (const b of bldgs) {
          const matchingFloor = b.children.find((f) => f.id === paramFloorId);
          if (matchingFloor) {
            setSelectedBuildingId(b.id);
            setSelectedFloorId(matchingFloor.id);
            if (paramAssetId) setSelectedAssetId(paramAssetId);
            return;
          }
        }
      }

      setSelectedBuildingId((prev) => prev ?? bldgs[0]?.id ?? null);
      setSelectedFloorId((prev) => {
        if (prev) return prev;
        const firstBuilding = bldgs[0];
        const firstFloors = (firstBuilding?.children ?? [])
          .filter((c) => c.type === 'FLOOR')
          .sort((a, b) => a.levelOrder - b.levelOrder);
        return firstFloors[0]?.id ?? null;
      });
      if (paramAssetId) setSelectedAssetId(paramAssetId);
    } finally {
      setTreeLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    void loadTree();
  }, [loadTree]);

  // 2. Load Floor GeoJSON when selected floor changes
  const loadFloorGeoJson = useCallback(async (floorId: string) => {
    setFloorLoading(true);
    try {
      const data = await api.getFloorGeoJson(floorId);
      setFloorGeoJson(data);
    } finally {
      setFloorLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeFloor?.id) {
      void loadFloorGeoJson(activeFloor.id);
    }
  }, [activeFloor?.id, loadFloorGeoJson]);

  // 3. Initialize MapLibre GL instance once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const borderStrong = readCssToken('--border-strong', 'rgb(203, 213, 225)');
    const textPrimary = readCssToken('--text-primary', 'rgb(15, 23, 42)');
    const bgSurface = readCssToken('--bg-surface', 'rgb(255, 255, 255)');
    const brandAccent = readCssToken('--brand-accent', 'rgb(37, 99, 235)');

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: OPENFREEMAP_POSITRON_STYLE,
      center: [106.8228, -6.2089],
      zoom: 18.2,
      maxZoom: 22,
      minZoom: 12,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    map.on('load', () => {
      // Footprints source (Site + Building polygons)
      map.addSource('footprints', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'site-fill',
        type: 'fill',
        source: 'footprints',
        filter: ['==', ['get', 'locationType'], 'SITE'],
        paint: {
          'fill-color': bgSurface,
          'fill-opacity': 0.28,
        },
      });

      map.addLayer({
        id: 'site-outline',
        type: 'line',
        source: 'footprints',
        filter: ['==', ['get', 'locationType'], 'SITE'],
        paint: {
          'line-color': borderStrong,
          'line-width': 1.5,
          'line-dasharray': [4, 3],
        },
      });

      map.addLayer({
        id: 'building-fill',
        type: 'fill',
        source: 'footprints',
        filter: ['==', ['get', 'locationType'], 'BUILDING'],
        paint: {
          'fill-color': bgSurface,
          'fill-opacity': 0.9,
        },
      });

      map.addLayer({
        id: 'building-outline',
        type: 'line',
        source: 'footprints',
        filter: ['==', ['get', 'locationType'], 'BUILDING'],
        paint: {
          'line-color': textPrimary,
          'line-width': 2,
          'line-opacity': 0.75,
        },
      });

      // Floor Room Polygons source (styled strictly via STATUS_TOKENS)
      map.addSource('floor-rooms', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      const fillExpr = buildMapLibreStatusColorExpression('fill', 'displayStatus');
      const strokeExpr = buildMapLibreStatusColorExpression('stroke', 'displayStatus');

      map.addLayer({
        id: 'rooms-fill',
        type: 'fill',
        source: 'floor-rooms',
        paint: {
          'fill-color': fillExpr as maplibregl.ExpressionSpecification,
          'fill-opacity': 0.35,
          'fill-opacity-transition': { duration: 220, delay: 0 },
        },
      });

      map.addLayer({
        id: 'rooms-stroke',
        type: 'line',
        source: 'floor-rooms',
        paint: {
          'line-color': strokeExpr as maplibregl.ExpressionSpecification,
          'line-width': 2,
        },
      });

      // Hover highlight overlay
      map.addLayer({
        id: 'rooms-hover-fill',
        type: 'fill',
        source: 'floor-rooms',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'fill-color': fillExpr as maplibregl.ExpressionSpecification,
          'fill-opacity': 0.25,
        },
      });

      // Active Selection Outline (--brand-accent)
      map.addLayer({
        id: 'rooms-selected-outline',
        type: 'line',
        source: 'floor-rooms',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'line-color': brandAccent,
          'line-width': 3.5,
        },
      });

      // Architectural Unit Code Labels
      map.addLayer({
        id: 'rooms-label',
        type: 'symbol',
        source: 'floor-rooms',
        layout: {
          'text-field': ['get', 'code'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11,
          'text-allow-overlap': true,
        },
        paint: {
          'text-color': textPrimary,
          'text-halo-color': bgSurface,
          'text-halo-width': 1.5,
        },
      });

      // Pointer interactions
      map.on('mousemove', 'rooms-fill', (e: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const feat = e.features?.[0];
        if (!feat || !feat.properties) return;

        const rawProps = feat.properties as Record<string, unknown>;
        const id = String(rawProps.id ?? '');
        setHoveredId(id);
        setTooltip({
          x: e.point.x,
          y: e.point.y,
          props: {
            id,
            locationId: String(rawProps.locationId ?? ''),
            code: String(rawProps.code ?? ''),
            name: String(rawProps.name ?? ''),
            category: (rawProps.category as FloorFeatureProperties['category']) ?? 'SPACE',
            subType: rawProps.subType ? String(rawProps.subType) : null,
            status: (rawProps.status as FloorFeatureProperties['status']) ?? 'AVAILABLE',
            displayStatus:
              (rawProps.displayStatus as FloorFeatureProperties['displayStatus']) ?? 'AVAILABLE',
            areaSqm: rawProps.areaSqm !== undefined && rawProps.areaSqm !== null ? Number(rawProps.areaSqm) : null,
            basePriceIdr: Number(rawProps.basePriceIdr ?? 0),
            svgPolygonId: rawProps.svgPolygonId ? String(rawProps.svgPolygonId) : null,
            specs: {},
            tenantId: rawProps.tenantId ? String(rawProps.tenantId) : null,
            tenantName: rawProps.tenantName ? String(rawProps.tenantName) : null,
            contractId: rawProps.contractId ? String(rawProps.contractId) : null,
            contractNumber: rawProps.contractNumber ? String(rawProps.contractNumber) : null,
            contractStartDate: rawProps.contractStartDate ? String(rawProps.contractStartDate) : null,
            contractEndDate: rawProps.contractEndDate ? String(rawProps.contractEndDate) : null,
            daysUntilExpiry:
              rawProps.daysUntilExpiry !== undefined && rawProps.daysUntilExpiry !== null
                ? Number(rawProps.daysUntilExpiry)
                : null,
          },
        });
      });

      map.on('mouseleave', 'rooms-fill', () => {
        map.getCanvas().style.cursor = '';
        setHoveredId(null);
        setTooltip(null);
      });

      map.on('click', 'rooms-fill', (e: MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        const clickedId = feat?.properties?.id ? String(feat.properties.id) : null;
        if (clickedId) {
          setSelectedAssetId(clickedId);
        }
      });

      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // 4. Sync Site + Building footprints into MapLibre
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('footprints') as GeoJSONSource | undefined;
    if (!src) return;
    src.setData(collectSiteAndBuildingFeatures(tree));
  }, [tree, mapReady]);

  // Helper to fit map bounds smoothly with Inspector Drawer padding
  const fitToBbox = useCallback(
    (bbox: GeoBbox | null, withDrawerOpen: boolean) => {
      const map = mapRef.current;
      if (!map || !bbox) return;
      map.fitBounds(
        [
          [bbox[0], bbox[1]],
          [bbox[2], bbox[3]],
        ],
        {
          padding: {
            top: 92,
            bottom: 112,
            left: 72,
            right: withDrawerOpen ? 464 : 72,
          },
          duration: 360,
          maxZoom: 19.5,
        },
      );
    },
    [],
  );

  // 5. Sync Floor GeoJSON with smooth opacity crossfade & bounds fit
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !floorGeoJson) return;

    const src = map.getSource('floor-rooms') as GeoJSONSource | undefined;
    if (!src) return;

    // Brief architectural crossfade when switching floor layers
    if (map.getLayer('rooms-fill')) {
      map.setPaintProperty('rooms-fill', 'fill-opacity', 0.08);
    }

    src.setData({
      type: 'FeatureCollection',
      features: floorGeoJson.features,
    });

    const timer = window.setTimeout(() => {
      if (map.getLayer('rooms-fill')) {
        map.setPaintProperty('rooms-fill', 'fill-opacity', 0.35);
      }
    }, 60);

    fitToBbox(floorGeoJson.floor.bbox ?? activeBuilding?.bbox ?? null, Boolean(selectedAssetId));

    return () => window.clearTimeout(timer);
  }, [floorGeoJson, mapReady, activeBuilding?.bbox, fitToBbox]);

  // 6. Sync hover & selection highlight filters + drawer padding re-fit
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (map.getLayer('rooms-hover-fill')) {
      map.setFilter('rooms-hover-fill', ['==', ['get', 'id'], hoveredId ?? '']);
    }
  }, [hoveredId, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (map.getLayer('rooms-selected-outline')) {
      map.setFilter('rooms-selected-outline', ['==', ['get', 'id'], selectedAssetId ?? '']);
    }
    if (floorGeoJson?.floor.bbox) {
      fitToBbox(floorGeoJson.floor.bbox, Boolean(selectedAssetId));
    }
  }, [selectedAssetId, mapReady, floorGeoJson?.floor.bbox, fitToBbox]);

  const handleSelectFloor = (floorId: string) => {
    setSelectedFloorId(floorId);
    setSelectedAssetId(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('floorId', floorId);
      next.delete('assetId');
      return next;
    });
  };

  const handleSelectBuilding = (buildingId: string) => {
    setSelectedBuildingId(buildingId);
    setSelectedAssetId(null);
    const targetBldg = buildings.find((b) => b.id === buildingId);
    const targetFloors = (targetBldg?.children ?? [])
      .filter((c) => c.type === 'FLOOR')
      .sort((a, b) => a.levelOrder - b.levelOrder);
    if (targetFloors[0]) {
      handleSelectFloor(targetFloors[0].id);
    }
  };

  const handleRefreshAfterMutation = () => {
    void loadTree();
    if (activeFloor?.id) {
      void loadFloorGeoJson(activeFloor.id);
    }
  };

  const stats = floorGeoJson?.floor.stats ?? activeFloor?.stats ?? null;

  // Count per status on the currently rendered floor for legend counters
  const statusCounts = useMemo(() => {
    const counts: Record<SpatialStatus, number> = {
      AVAILABLE: 0,
      OCCUPIED: 0,
      EXPIRING_SOON: 0,
      MAINTENANCE: 0,
      RETIRED: 0,
      INACTIVE: 0,
    };
    if (!floorGeoJson) return counts;
    for (const feat of floorGeoJson.features) {
      const ds = feat.properties.displayStatus;
      counts[ds] = (counts[ds] ?? 0) + 1;
    }
    return counts;
  }, [floorGeoJson]);

  const totalFloorFeatures = floorGeoJson?.features.length ?? 0;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* MapLibre GL Full-Viewport Canvas */}
      <div
        ref={mapContainerRef}
        data-testid="maplibre-canvas"
        className="h-full w-full"
      />

      {/* Floating Top-Left Building & Floor Switcher Pill */}
      <div
        className={cn(
          'pointer-events-none absolute left-4 top-4 z-10 flex flex-wrap items-center justify-between gap-2 transition-[right] duration-200',
          selectedAssetId ? 'right-[436px]' : 'right-4',
        )}
      >
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2.5 py-1.5 shadow-sm backdrop-blur-md">
          {/* Building Selector */}
          <div className="flex items-center gap-2 border-r border-[var(--border-subtle)] pr-2.5">
            <div className="flex size-7 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
              <Building2 className="size-3.5" />
            </div>
            {buildings.length > 1 ? (
              <select
                aria-label="Select building"
                value={activeBuilding?.id ?? ''}
                onChange={(e) => handleSelectBuilding(e.target.value)}
                className="bg-transparent text-[12px] font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
              >
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="leading-tight">
                <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                  {activeBuilding ? `${activeBuilding.code} · ${activeBuilding.name}` : 'Loading...'}
                </div>
                <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                  {activeBuilding
                    ? `${formatPercent(activeBuilding.stats.occupancyRate)} Bldg Occupancy · ${activeBuilding.stats.totalUnits} Units`
                    : 'Fetching spatial tree'}
                </div>
              </div>
            )}
          </div>

          {/* Floor Switcher Tabs with Framer Motion layoutId */}
          <div className="flex items-center gap-1" role="tablist" aria-label="Floor switcher">
            {floors.map((floor) => {
              const isActive = activeFloor?.id === floor.id;
              return (
                <button
                  key={floor.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectFloor(floor.id)}
                  className="relative flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium transition-colors cursor-pointer"
                >
                  {isActive && (
                    <motion.span
                      layoutId="active-floor-pill"
                      transition={ARCHITECTURAL_TRANSITION}
                      className="absolute inset-0 rounded-md border border-[var(--brand-primary)] bg-[var(--brand-primary)]"
                    />
                  )}
                  <span
                    className={`relative z-10 flex items-center gap-1.5 ${
                      isActive ? 'text-[var(--bg-surface)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Layers className="size-3" />
                    <span>{floor.name}</span>
                    <span
                      className={`font-mono-data text-[10px] ${
                        isActive ? 'text-[var(--bg-surface)]/80' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {floor.stats.occupiedUnits}/{floor.stats.totalUnits}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Utility Actions */}
          <div className="flex items-center gap-1 border-l border-[var(--border-subtle)] pl-2">
            <Button
              variant="ghost"
              size="compactIcon"
              onClick={() =>
                fitToBbox(
                  floorGeoJson?.floor.bbox ?? activeBuilding?.bbox ?? null,
                  Boolean(selectedAssetId),
                )
              }
              title="Fit floorplan to view"
              aria-label="Fit floorplan to view"
            >
              <Maximize2 className="size-3.5" />
            </Button>

            <Button
              variant="ghost"
              size="compactIcon"
              onClick={handleRefreshAfterMutation}
              title="Refresh spatial telemetry"
              aria-label="Refresh spatial telemetry"
            >
              <RefreshCw className={`size-3.5 ${floorLoading || treeLoading ? 'animate-spin' : ''}`} />
            </Button>

            {isAdmin && activeFloor && (
              <Button
                variant="outline"
                size="compact"
                onClick={() => setImportModalOpen(true)}
                className="ml-0.5"
              >
                <Upload className="size-3.5" />
                Import SVG
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Floating Bottom-Left Legend + Real-Time Floor Occupancy Micro-Bar */}
      <div className="pointer-events-auto absolute bottom-4 left-4 z-10 w-[330px] max-w-[calc(100vw-32px)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 p-3 shadow-sm backdrop-blur-md">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <div className="type-micro-label">
              {activeFloor ? `${activeFloor.code} · Floor Occupancy` : 'Floor Occupancy'}
            </div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="font-mono-data text-[18px] font-semibold text-[var(--text-primary)]">
                {stats ? formatPercent(stats.occupancyRate) : '0%'}
              </span>
              <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
                {stats ? `${stats.occupiedUnits}/${stats.totalUnits} units` : '0/0 units'}
              </span>
            </div>
          </div>
          <div className="text-right font-mono-data text-[11px] text-[var(--text-secondary)]">
            {stats ? formatAreaSqm(stats.occupiedAreaSqm) : '0.0 m²'}
            <div className="text-[10px] text-[var(--text-muted)]">
              of {stats ? formatAreaSqm(stats.totalAreaSqm) : '0.0 m²'}
            </div>
          </div>
        </div>

        {/* Segmented Micro-Bar synced to STATUS_TOKENS */}
        <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
          {totalFloorFeatures > 0 &&
            LEGEND_STATUSES.map((st) => {
              const count = statusCounts[st];
              if (count === 0) return null;
              const pct = (count / totalFloorFeatures) * 100;
              return (
                <div
                  key={st}
                  style={{
                    width: `${pct}%`,
                    backgroundColor: STATUS_TOKENS[st].map.fill,
                  }}
                  title={`${STATUS_TOKENS[st].label}: ${count}`}
                />
              );
            })}
        </div>

        {/* Compact Status Legend Grid */}
        <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-[var(--border-subtle)] pt-2">
          {LEGEND_STATUSES.map((st) => {
            const token = STATUS_TOKENS[st];
            const count = statusCounts[st];
            return (
              <div key={st} className="flex items-center gap-1.5 text-[11px]">
                <span
                  className="inline-block size-2 rounded-[2px] border"
                  style={{
                    backgroundColor: token.map.fill,
                    borderColor: token.map.stroke,
                  }}
                />
                <span className="text-[var(--text-secondary)]">{token.label}</span>
                <span className="font-mono-data font-medium text-[var(--text-primary)]">
                  {count}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Hover Cursor Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-30 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-3 py-2.5 shadow-md backdrop-blur-sm"
          style={{
            left: Math.min(tooltip.x + 14, (mapContainerRef.current?.clientWidth ?? 800) - 240),
            top: Math.max(tooltip.y - 12, 12),
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
              {tooltip.props.code}
            </span>
            <StatusBadge status={tooltip.props.displayStatus} />
          </div>
          <div className="mt-1 truncate text-[12px] text-[var(--text-secondary)]">
            {tooltip.props.name}
          </div>
          <div className="mt-1.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 font-mono-data text-[11px]">
            <span className="text-[var(--text-muted)]">Area</span>
            <span className="font-medium text-[var(--text-primary)]">
              {tooltip.props.areaSqm !== null ? formatAreaSqm(tooltip.props.areaSqm) : '—'}
            </span>
          </div>
          {tooltip.props.tenantName && (
            <div className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
              Tenant:{' '}
              <span className="font-medium text-[var(--text-primary)]">
                {tooltip.props.tenantName}
              </span>
            </div>
          )}
        </div>
      )}

      {/* 420px Right Slide-Over Inspector Drawer */}
      <AnimatePresence>
        {selectedAssetId && (
          <AssetInspectorDrawer
            assetId={selectedAssetId}
            previewFeature={selectedFeaturePreview}
            onClose={() => {
              setSelectedAssetId(null);
              setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.delete('assetId');
                return next;
              });
            }}
            onAssetUpdated={handleRefreshAfterMutation}
          />
        )}
      </AnimatePresence>

      {/* Admin-Only Import SVG Floorplan Modal */}
      {importModalOpen && isAdmin && activeFloor && (
        <ImportSvgModal
          floorId={activeFloor.id}
          floorCode={activeFloor.code}
          floorName={activeFloor.name}
          buildingCode={activeBuilding?.code ?? 'BLDG'}
          defaultBbox={floorGeoJson?.floor.bbox ?? activeBuilding?.bbox ?? null}
          onClose={() => setImportModalOpen(false)}
          onImported={() => {
            handleRefreshAfterMutation();
          }}
        />
      )}
    </div>
  );
}
