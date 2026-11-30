import {
  type FloorplanResponse,
  type GeoBbox,
  type LocationTreeNode,
  STATUS_TOKENS,
  type SpatialStatus,
  formatAreaSqm,
  formatPercent,
} from '@intiva/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Building2,
  Layers,
  Map as MapIcon,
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
import { SvgFloorplanCanvas } from '@/components/map/SvgFloorplanCanvas';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { ARCHITECTURAL_TRANSITION, cn } from '@/lib/utils';

// Pin MapLibre GL v6 WebWorker URL cleanly for both Vite dev and production builds
maplibregl.setWorkerUrl(maplibreWorkerUrl);

const OPENFREEMAP_POSITRON_STYLE = 'https://tiles.openfreemap.org/styles/positron';
// Kawasan Pusat PT INTI — Jl. Moch. Toha No. 77, Bandung
const PT_INTI_BANDUNG_CENTER: [number, number] = [107.6071, -6.93865];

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

interface BuildingHoverTooltip {
  x: number;
  y: number;
  building: LocationTreeNode;
}

function collectSites(tree: LocationTreeNode[]): LocationTreeNode[] {
  return tree.filter((node) => node.type === 'SITE');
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

function formatShortFloorLabel(floor: LocationTreeNode): string {
  const match = /L(\d+)$/i.exec(floor.code);
  if (match?.[1]) return `L${match[1]}`;
  if (floor.levelOrder > 0) return `L${floor.levelOrder}`;
  return floor.name;
}

function buildKawasanGeoJson(tree: LocationTreeNode[]) {
  const siteFeatures: Array<{
    type: 'Feature';
    id: string;
    geometry: NonNullable<LocationTreeNode['geom']>;
    properties: { id: string; code: string; name: string };
  }> = [];

  const buildingFeatures: Array<{
    type: 'Feature';
    id: string;
    geometry: NonNullable<LocationTreeNode['geom']>;
    properties: {
      id: string;
      code: string;
      name: string;
      totalUnits: number;
      occupiedUnits: number;
      occupancyRate: number;
      expiringSoonUnits: number;
      hasUnits: boolean;
    };
  }> = [];

  const walk = (nodes: LocationTreeNode[]) => {
    for (const node of nodes) {
      if (node.type === 'SITE' && node.geom) {
        siteFeatures.push({
          type: 'Feature',
          id: node.id,
          geometry: node.geom,
          properties: {
            id: node.id,
            code: node.code,
            name: node.name,
          },
        });
      } else if (node.type === 'BUILDING' && node.geom) {
        buildingFeatures.push({
          type: 'Feature',
          id: node.id,
          geometry: node.geom,
          properties: {
            id: node.id,
            code: node.code,
            name: node.name,
            totalUnits: node.stats.totalUnits,
            occupiedUnits: node.stats.occupiedUnits,
            occupancyRate: node.stats.occupancyRate,
            expiringSoonUnits: node.stats.expiringSoonUnits,
            hasUnits: node.stats.totalUnits > 0,
          },
        });
      }
      walk(node.children);
    }
  };
  walk(tree);

  return {
    sites: { type: 'FeatureCollection' as const, features: siteFeatures },
    buildings: { type: 'FeatureCollection' as const, features: buildingFeatures },
  };
}

function computeCombinedBbox(nodes: LocationTreeNode[]): GeoBbox | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  for (const n of nodes) {
    if (!n.bbox) continue;
    minLng = Math.min(minLng, n.bbox[0]);
    minLat = Math.min(minLat, n.bbox[1]);
    maxLng = Math.max(maxLng, n.bbox[2]);
    maxLat = Math.max(maxLat, n.bbox[3]);
  }

  if (!Number.isFinite(minLng)) return null;
  return [minLng, minLat, maxLng, maxLat];
}

export function MapWorkspacePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();

  // Spatial tree state
  const [tree, setTree] = useState<LocationTreeNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(true);

  // Dual-Mode State: 'site' (Mode 1: Bandung Kawasan Map) | 'floorplan' (Mode 2: Indoor SVG Canvas)
  const [mode, setMode] = useState<'site' | 'floorplan'>(() =>
    searchParams.get('floorId') || searchParams.get('buildingId') ? 'floorplan' : 'site',
  );
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(
    () => searchParams.get('buildingId'),
  );
  const [selectedFloorId, setSelectedFloorId] = useState<string | null>(
    () => searchParams.get('floorId'),
  );
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(
    () => searchParams.get('assetId'),
  );

  // Mode 1 MapLibre state
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [hoveredBuildingId, setHoveredBuildingId] = useState<string | null>(null);
  const [buildingTooltip, setBuildingTooltip] = useState<BuildingHoverTooltip | null>(null);

  // Mode 2 Floorplan state
  const [floorplan, setFloorplan] = useState<FloorplanResponse | null>(null);
  const [floorLoading, setFloorLoading] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const sites = useMemo(() => collectSites(tree), [tree]);
  const primarySite = sites[0] ?? null;
  const buildings = useMemo(() => collectBuildings(tree), [tree]);

  const buildingsRef = useRef<LocationTreeNode[]>([]);
  buildingsRef.current = buildings;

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

  const siteBbox = useMemo(() => {
    const bldgBbox = computeCombinedBbox(buildings);
    return bldgBbox ?? primarySite?.bbox ?? null;
  }, [buildings, primarySite]);

  const selectedAssetPreview = useMemo(() => {
    if (!selectedAssetId || !floorplan) return null;
    return floorplan.assets.find((a) => a.id === selectedAssetId) ?? null;
  }, [selectedAssetId, floorplan]);

  // 1. Load Location Tree
  const loadTree = useCallback(async () => {
    setTreeLoading(true);
    try {
      const { tree: fetchedTree } = await api.getLocationsTree();
      setTree(fetchedTree);
    } finally {
      setTreeLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTree();
  }, [loadTree]);

  // 2. Sync deep links (?buildingId=&floorId=&assetId=) from /assets "Locate" button
  useEffect(() => {
    if (buildings.length === 0) return;

    const paramBuildingId = searchParams.get('buildingId');
    const paramFloorId = searchParams.get('floorId');
    const paramAssetId = searchParams.get('assetId');

    if (paramFloorId) {
      for (const b of buildings) {
        const matchingFloor = b.children.find((f) => f.id === paramFloorId);
        if (matchingFloor) {
          setSelectedBuildingId(b.id);
          setSelectedFloorId(matchingFloor.id);
          setSelectedAssetId(paramAssetId);
          setMode('floorplan');
          return;
        }
      }
    }

    if (paramBuildingId) {
      const targetBldg = buildings.find((b) => b.id === paramBuildingId);
      if (targetBldg) {
        const sortedFloors = targetBldg.children
          .filter((c) => c.type === 'FLOOR')
          .sort((a, b) => a.levelOrder - b.levelOrder);
        setSelectedBuildingId(targetBldg.id);
        setSelectedFloorId((prev) =>
          sortedFloors.some((f) => f.id === prev) ? prev : sortedFloors[0]?.id ?? null,
        );
        setSelectedAssetId(paramAssetId);
        setMode('floorplan');
      }
    }
  }, [buildings, searchParams]);

  // Transition helpers
  const enterBuildingFloorplan = useCallback(
    (building: LocationTreeNode, preferredFloorId?: string) => {
      const bldgFloors = building.children
        .filter((c) => c.type === 'FLOOR')
        .sort((a, b) => a.levelOrder - b.levelOrder);
      // Prefer first floor that has an SVG uploaded (e.g., GKP L1), or first floor
      const defaultFloor =
        (preferredFloorId ? bldgFloors.find((f) => f.id === preferredFloorId) : undefined) ??
        bldgFloors.find((f) => Boolean(f.svgSourceUrl)) ??
        bldgFloors[0] ??
        null;

      setSelectedBuildingId(building.id);
      setSelectedFloorId(defaultFloor?.id ?? null);
      setSelectedAssetId(null);
      setHoveredBuildingId(null);
      setBuildingTooltip(null);
      setMode('floorplan');

      const next = new URLSearchParams();
      next.set('buildingId', building.id);
      if (defaultFloor) next.set('floorId', defaultFloor.id);
      setSearchParams(next);
    },
    [setSearchParams],
  );

  const enterBuildingByIdRef = useRef<(id: string) => void>(() => {});
  enterBuildingByIdRef.current = (id: string) => {
    const bldg = buildingsRef.current.find((b) => b.id === id);
    if (bldg) enterBuildingFloorplan(bldg);
  };

  const handleBackToKawasan = () => {
    setMode('site');
    setSelectedAssetId(null);
    setFloorplan(null);
    setSearchParams(new URLSearchParams());
  };

  const handleSelectFloor = (floorId: string) => {
    setSelectedFloorId(floorId);
    setSelectedAssetId(null);
    const next = new URLSearchParams();
    if (activeBuilding) next.set('buildingId', activeBuilding.id);
    next.set('floorId', floorId);
    setSearchParams(next);
  };

  const handleSelectAsset = (assetId: string) => {
    setSelectedAssetId(assetId);
    const next = new URLSearchParams();
    if (activeBuilding) next.set('buildingId', activeBuilding.id);
    if (activeFloor) next.set('floorId', activeFloor.id);
    next.set('assetId', assetId);
    setSearchParams(next);
  };

  // 3. Load Mode 2 Floorplan SVG + live assets when activeFloor changes
  const loadFloorplan = useCallback(async (floorId: string) => {
    setFloorLoading(true);
    try {
      const data = await api.getFloorplan(floorId);
      setFloorplan(data);
    } finally {
      setFloorLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'floorplan' && activeFloor?.id) {
      void loadFloorplan(activeFloor.id);
    }
  }, [mode, activeFloor?.id, loadFloorplan]);

  // 4. Mode 1 — Initialize MapLibre GL Site / Kawasan Map when mode === 'site'
  useEffect(() => {
    if (mode !== 'site' || !mapContainerRef.current) return;

    const borderStrong = readCssToken('--border-strong', 'rgb(203, 213, 225)');
    const textPrimary = readCssToken('--text-primary', 'rgb(15, 23, 42)');
    const bgSurface = readCssToken('--bg-surface', 'rgb(255, 255, 255)');
    const brandAccent = readCssToken('--brand-accent', 'rgb(37, 99, 235)');

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: OPENFREEMAP_POSITRON_STYLE,
      center: PT_INTI_BANDUNG_CENTER,
      zoom: 17.4,
      maxZoom: 21,
      minZoom: 12,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    map.on('load', () => {
      map.addSource('kawasan-sites', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addSource('kawasan-buildings', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      // Site Perimeter (subtle architectural boundary)
      map.addLayer({
        id: 'site-fill',
        type: 'fill',
        source: 'kawasan-sites',
        paint: {
          'fill-color': '#2563EB',
          'fill-opacity': 0.04,
        },
      });

      map.addLayer({
        id: 'site-outline',
        type: 'line',
        source: 'kawasan-sites',
        paint: {
          'line-color': borderStrong,
          'line-width': 2,
          'line-dasharray': [5, 3],
        },
      });

      // Building Footprints (architectural slate/blue fill, stronger tint if mapped units exist)
      map.addLayer({
        id: 'building-fill',
        type: 'fill',
        source: 'kawasan-buildings',
        paint: {
          'fill-color': [
            'case',
            ['get', 'hasUnits'],
            '#2563EB',
            '#64748B',
          ],
          'fill-opacity': [
            'case',
            ['get', 'hasUnits'],
            0.22,
            0.14,
          ],
        },
      });

      // Hover Highlight Fill
      map.addLayer({
        id: 'building-hover-fill',
        type: 'fill',
        source: 'kawasan-buildings',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'fill-color': brandAccent,
          'fill-opacity': 0.34,
        },
      });

      // Crisp Architectural Building Outline
      map.addLayer({
        id: 'building-outline',
        type: 'line',
        source: 'kawasan-buildings',
        paint: {
          'line-color': textPrimary,
          'line-width': 2,
          'line-opacity': 0.85,
        },
      });

      // Hover Accent Outline
      map.addLayer({
        id: 'building-hover-outline',
        type: 'line',
        source: 'kawasan-buildings',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'line-color': brandAccent,
          'line-width': 3,
        },
      });

      // Building Labels WITH Collision Detection (text-allow-overlap: false so labels NEVER overlap)
      map.addLayer({
        id: 'building-label',
        type: 'symbol',
        source: 'kawasan-buildings',
        layout: {
          'text-field': ['concat', ['get', 'code'], '\n', ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11.5,
          'text-line-height': 1.25,
          'text-max-width': 14,
          'text-allow-overlap': false,
          'text-ignore-placement': false,
          'text-padding': 6,
          'symbol-placement': 'point',
        },
        paint: {
          'text-color': textPrimary,
          'text-halo-color': bgSurface,
          'text-halo-width': 2,
        },
      });

      map.on('mousemove', 'building-fill', (e: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const feat = e.features?.[0];
        const bId = feat?.properties?.id ? String(feat.properties.id) : null;
        if (!bId) return;
        const bldg = buildingsRef.current.find((b) => b.id === bId);
        if (!bldg) return;
        setHoveredBuildingId(bId);
        setBuildingTooltip({
          x: e.point.x,
          y: e.point.y,
          building: bldg,
        });
      });

      map.on('mouseleave', 'building-fill', () => {
        map.getCanvas().style.cursor = '';
        setHoveredBuildingId(null);
        setBuildingTooltip(null);
      });

      map.on('click', 'building-fill', (e: MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        const bId = feat?.properties?.id ? String(feat.properties.id) : null;
        if (bId) {
          enterBuildingByIdRef.current(bId);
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
  }, [mode]);

  const fitKawasanBounds = useCallback((bbox: GeoBbox | null) => {
    const map = mapRef.current;
    if (!map || !bbox) return;
    map.fitBounds(
      [
        [bbox[0], bbox[1]],
        [bbox[2], bbox[3]],
      ],
      {
        padding: { top: 108, bottom: 88, left: 72, right: 72 },
        duration: 420,
        maxZoom: 18.6,
      },
    );
  }, []);

  // Sync Bandung Site + Building footprints into Mode 1 MapLibre & fitBounds
  useEffect(() => {
    const map = mapRef.current;
    if (mode !== 'site' || !map || !mapReady || tree.length === 0) return;

    const { sites: siteFc, buildings: bldgFc } = buildKawasanGeoJson(tree);
    const sitesSrc = map.getSource('kawasan-sites') as GeoJSONSource | undefined;
    const bldgsSrc = map.getSource('kawasan-buildings') as GeoJSONSource | undefined;
    sitesSrc?.setData(siteFc);
    bldgsSrc?.setData(bldgFc);

    fitKawasanBounds(siteBbox);
  }, [mode, tree, mapReady, siteBbox, fitKawasanBounds]);

  // Sync hovered building filter in Mode 1
  useEffect(() => {
    const map = mapRef.current;
    if (mode !== 'site' || !map || !mapReady) return;
    if (map.getLayer('building-hover-fill')) {
      map.setFilter('building-hover-fill', ['==', ['get', 'id'], hoveredBuildingId ?? '']);
    }
    if (map.getLayer('building-hover-outline')) {
      map.setFilter('building-hover-outline', ['==', ['get', 'id'], hoveredBuildingId ?? '']);
    }
  }, [mode, hoveredBuildingId, mapReady]);

  const handleRefreshAfterMutation = () => {
    void loadTree();
    if (mode === 'floorplan' && activeFloor?.id) {
      void loadFloorplan(activeFloor.id);
    }
  };

  // Mode 2 floor occupancy metrics & status legend counts
  const floorStats = floorplan?.floor.stats ?? activeFloor?.stats ?? null;
  const statusCounts = useMemo(() => {
    const counts: Record<SpatialStatus, number> = {
      AVAILABLE: 0,
      OCCUPIED: 0,
      EXPIRING_SOON: 0,
      MAINTENANCE: 0,
      RETIRED: 0,
      INACTIVE: 0,
    };
    if (!floorplan) return counts;
    for (const asset of floorplan.assets) {
      counts[asset.displayStatus] = (counts[asset.displayStatus] ?? 0) + 1;
    }
    return counts;
  }, [floorplan]);

  const totalFloorAssets = floorplan?.assets.length ?? 0;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* =====================================================================
          MODE 1 — SITE / KAWASAN MAP (PT INTI BANDUNG VIA MAPLIBRE GL JS)
          ===================================================================== */}
      {mode === 'site' && (
        <>
          <div
            ref={mapContainerRef}
            data-testid="kawasan-map-canvas"
            className="h-full w-full"
          />

          {/* Floating Top-Left Kawasan Site Header & Building Quick Jump Bar */}
          <div className="pointer-events-none absolute left-4 right-4 top-4 z-10 flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-3 py-2 shadow-sm backdrop-blur-md">
              <div className="flex items-center gap-2.5 border-r border-[var(--border-subtle)] pr-3">
                <div className="flex size-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--brand-accent)]">
                  <MapIcon className="size-4" />
                </div>
                <div className="leading-tight">
                  <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {primarySite?.name ?? 'Kawasan Pusat PT INTI — Bandung'}
                  </div>
                  <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                    {primarySite
                      ? `${buildings.length} Buildings · ${primarySite.stats.totalUnits} Units · ${formatPercent(primarySite.stats.occupancyRate)} Occupancy`
                      : 'Loading PT INTI Bandung footprints...'}
                  </div>
                </div>
              </div>

              {/* Quick Building Drill-Down Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                {buildings.map((bldg) => (
                  <button
                    key={bldg.id}
                    type="button"
                    onClick={() => enterBuildingFloorplan(bldg)}
                    onMouseEnter={() => setHoveredBuildingId(bldg.id)}
                    onMouseLeave={() => setHoveredBuildingId(null)}
                    className={cn(
                      'flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium transition-colors cursor-pointer',
                      hoveredBuildingId === bldg.id
                        ? 'border-[var(--brand-accent)] bg-[var(--brand-accent)]/10 text-[var(--brand-accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]',
                    )}
                  >
                    <Building2 className="size-3.5 text-[var(--text-muted)]" />
                    <span>{bldg.code}</span>
                    <span className="font-mono-data text-[10px] text-[var(--text-muted)]">
                      {bldg.stats.totalUnits > 0
                        ? `${bldg.stats.occupiedUnits}/${bldg.stats.totalUnits}`
                        : '0'}
                    </span>
                  </button>
                ))}
              </div>

              {/* Site Map Utility Buttons */}
              <div className="flex items-center gap-1 border-l border-[var(--border-subtle)] pl-2">
                <Button
                  variant="ghost"
                  size="compactIcon"
                  onClick={() => fitKawasanBounds(siteBbox)}
                  title="Fit Kawasan Pusat PT INTI bounds"
                  aria-label="Fit site bounds"
                >
                  <Maximize2 className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="compactIcon"
                  onClick={() => void loadTree()}
                  title="Refresh spatial tree"
                  aria-label="Refresh spatial tree"
                >
                  <RefreshCw className={`size-3.5 ${treeLoading ? 'animate-spin' : ''}`} />
                </Button>
              </div>
            </div>
          </div>

          {/* Floating Bottom-Left Site Summary Card */}
          <div className="pointer-events-auto absolute bottom-4 left-4 z-10 w-[320px] max-w-[calc(100vw-32px)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 p-3.5 shadow-sm backdrop-blur-md">
            <div className="type-micro-label">Site Overview · Mode 1 (Kawasan Map)</div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="font-mono-data text-[20px] font-semibold text-[var(--text-primary)]">
                  {primarySite ? formatPercent(primarySite.stats.occupancyRate) : '0%'}
                </span>
                <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
                  {primarySite
                    ? `${primarySite.stats.occupiedUnits}/${primarySite.stats.totalUnits} units`
                    : '0/0 units'}
                </span>
              </div>
              <span className="font-mono-data text-[11px] text-[var(--text-secondary)]">
                {primarySite ? formatAreaSqm(primarySite.stats.totalAreaSqm) : '0.0 m²'}
              </span>
            </div>
            <p className="mt-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--text-secondary)]">
              Click any building footprint (e.g.{' '}
              <span className="font-mono-data font-semibold text-[var(--text-primary)]">GKP</span>)
              to open its interactive indoor SVG floorplan workspace.
            </p>
          </div>

          {/* Mode 1 Building Hover Tooltip */}
          {buildingTooltip && (
            <div
              data-testid="building-hover-tooltip"
              className="pointer-events-none absolute z-30 w-64 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-3.5 py-3 shadow-md backdrop-blur-sm"
              style={{
                left: Math.min(
                  buildingTooltip.x + 16,
                  (mapContainerRef.current?.clientWidth ?? 900) - 272,
                ),
                top: Math.max(buildingTooltip.y - 16, 16),
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-data rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  {buildingTooltip.building.code}
                </span>
                <span className="font-mono-data text-[11px] font-semibold text-[var(--brand-accent)]">
                  {formatPercent(buildingTooltip.building.stats.occupancyRate)} Occupied
                </span>
              </div>
              <div className="mt-1.5 text-[13px] font-semibold text-[var(--text-primary)]">
                {buildingTooltip.building.name}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-2 font-mono-data text-[11px]">
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">TOTAL UNITS</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {buildingTooltip.building.stats.totalUnits} units
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">OCCUPIED</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {buildingTooltip.building.stats.occupiedUnits} units
                  </div>
                </div>
              </div>
              <div className="mt-2 text-[11px] font-medium text-[var(--brand-accent)]">
                Click to inspect indoor floorplan →
              </div>
            </div>
          )}
        </>
      )}

      {/* =====================================================================
          MODE 2 — INDOOR INTERACTIVE SVG FLOORPLAN CANVAS (NO BASEMAP)
          ===================================================================== */}
      {mode === 'floorplan' && (
        <>
          <SvgFloorplanCanvas
            floorId={activeFloor?.id ?? ''}
            floorCode={activeFloor?.code ?? ''}
            floorName={activeFloor?.name ?? 'Floor'}
            svgContent={floorplan?.svgContent ?? null}
            viewBox={floorplan?.floor.viewBox ?? null}
            assets={floorplan?.assets ?? []}
            loading={floorLoading}
            selectedAssetId={selectedAssetId}
            drawerOpen={Boolean(selectedAssetId)}
            isAdmin={isAdmin}
            onSelectAsset={handleSelectAsset}
            onOpenImportModal={() => setImportModalOpen(true)}
          />

          {/* Floating Top-Left Bar: ← Kawasan Map | Building Name | Floor Switcher | Import SVG */}
          <div
            className={cn(
              'pointer-events-none absolute left-4 top-4 z-10 flex flex-wrap items-center justify-between gap-2 transition-[right] duration-200',
              selectedAssetId ? 'right-[436px]' : 'right-4',
            )}
          >
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2.5 py-1.5 shadow-sm backdrop-blur-md">
              {/* Back to Kawasan Map */}
              <Button
                variant="outline"
                size="compact"
                onClick={handleBackToKawasan}
                data-testid="back-to-kawasan-btn"
              >
                <ArrowLeft className="size-3.5" />
                Kawasan Map
              </Button>

              {/* Building Name */}
              <div className="flex items-center gap-2 border-l border-r border-[var(--border-subtle)] px-2.5">
                <div className="flex size-7 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                  <Building2 className="size-3.5" />
                </div>
                <div className="leading-tight">
                  <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                    {activeBuilding ? `${activeBuilding.code} · ${activeBuilding.name}` : 'Building'}
                  </div>
                  <div className="font-mono-data text-[10px] text-[var(--text-muted)]">
                    {activeBuilding
                      ? `${formatPercent(activeBuilding.stats.occupancyRate)} Occupancy · ${activeBuilding.stats.totalUnits} Units`
                      : 'Loading...'}
                  </div>
                </div>
              </div>

              {/* Floor Switcher (L1, L2, L3, L11) with Framer Motion layoutId */}
              <div className="flex items-center gap-1" role="tablist" aria-label="Floor switcher">
                {floors.map((floor) => {
                  const isActive = activeFloor?.id === floor.id;
                  const shortLabel = formatShortFloorLabel(floor);
                  return (
                    <button
                      key={floor.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => handleSelectFloor(floor.id)}
                      className="relative flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors cursor-pointer"
                    >
                      {isActive && (
                        <motion.span
                          layoutId="active-floor-pill"
                          transition={ARCHITECTURAL_TRANSITION}
                          className="absolute inset-0 rounded-md border border-[var(--brand-primary)] bg-[var(--brand-primary)]"
                        />
                      )}
                      <span
                        className={cn(
                          'relative z-10 flex items-center gap-1.5',
                          isActive
                            ? 'text-[var(--bg-surface)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <Layers className="size-3" />
                        <span>{shortLabel}</span>
                        <span
                          className={cn(
                            'font-mono-data text-[10px]',
                            isActive ? 'text-[var(--bg-surface)]/80' : 'text-[var(--text-muted)]',
                          )}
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
                  onClick={handleRefreshAfterMutation}
                  title="Refresh floorplan telemetry"
                  aria-label="Refresh floorplan telemetry"
                >
                  <RefreshCw className={`size-3.5 ${floorLoading || treeLoading ? 'animate-spin' : ''}`} />
                </Button>

                {isAdmin && activeFloor && (
                  <Button
                    variant="outline"
                    size="compact"
                    onClick={() => setImportModalOpen(true)}
                    className="ml-0.5"
                    data-testid="import-svg-btn"
                  >
                    <Upload className="size-3.5" />
                    Import SVG
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Floating Bottom-Left Floor Occupancy Micro-Bar & Legend */}
          <div
            className={cn(
              'pointer-events-auto absolute bottom-4 left-4 z-10 max-w-[calc(100vw-32px)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 p-3 shadow-sm backdrop-blur-md transition-[width] duration-200',
              selectedAssetId ? 'w-[272px] xl:w-[310px]' : 'w-[320px]',
            )}
          >
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="type-micro-label">
                  {activeFloor ? `${activeFloor.code} · ${activeFloor.name}` : 'Floor Occupancy'}
                </div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="font-mono-data text-[18px] font-semibold text-[var(--text-primary)]">
                    {floorStats ? formatPercent(floorStats.occupancyRate) : '0%'}
                  </span>
                  <span className="font-mono-data text-[11px] text-[var(--text-muted)]">
                    {floorStats
                      ? `${floorStats.occupiedUnits}/${floorStats.totalUnits} units`
                      : '0/0 units'}
                  </span>
                </div>
              </div>
              <div className="text-right font-mono-data text-[11px] text-[var(--text-secondary)]">
                {floorStats ? formatAreaSqm(floorStats.occupiedAreaSqm) : '0.0 m²'}
                <div className="text-[10px] text-[var(--text-muted)]">
                  of {floorStats ? formatAreaSqm(floorStats.totalAreaSqm) : '0.0 m²'}
                </div>
              </div>
            </div>

            {/* Segmented Micro-Bar synced to STATUS_TOKENS */}
            <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              {totalFloorAssets > 0 &&
                LEGEND_STATUSES.map((st) => {
                  const count = statusCounts[st];
                  if (count === 0) return null;
                  const pct = (count / totalFloorAssets) * 100;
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

          {/* 420px Right Slide-Over Inspector Drawer */}
          <AnimatePresence>
            {selectedAssetId && (
              <AssetInspectorDrawer
                assetId={selectedAssetId}
                previewFeature={selectedAssetPreview}
                onClose={() => {
                  setSelectedAssetId(null);
                  const next = new URLSearchParams(searchParams);
                  next.delete('assetId');
                  setSearchParams(next);
                }}
                onAssetUpdated={handleRefreshAfterMutation}
              />
            )}
          </AnimatePresence>

          {/* Simplified Admin SVG Import Modal (Zero Lat/Lng Inputs) */}
          {importModalOpen && activeFloor && activeBuilding && (
            <ImportSvgModal
              floorId={activeFloor.id}
              floorCode={activeFloor.code}
              floorName={activeFloor.name}
              buildingCode={activeBuilding.code}
              onClose={() => setImportModalOpen(false)}
              onImported={() => {
                handleRefreshAfterMutation();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
