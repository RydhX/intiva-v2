import {
  type FloorplanResponse,
  type GeoBbox,
  type LocationTreeNode,
  STATUS_TOKENS,
  type SpatialStatus,
  formatAreaSqm,
  formatIdr,
  formatPercent,
} from '@intiva/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckSquare,
  ChevronUp,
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
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AssetInspectorDrawer } from '@/components/map/AssetInspectorDrawer';
import { ImportSvgModal } from '@/components/map/ImportSvgModal';
import { SvgFloorplanCanvas } from '@/components/map/SvgFloorplanCanvas';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { ARCHITECTURAL_EASE, ARCHITECTURAL_TRANSITION, cn } from '@/lib/utils';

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

interface BuildingHoverTooltip {
  x: number;
  y: number;
  building: LocationTreeNode;
}

interface SpatialCartUnit {
  id: string;
  code: string;
  name: string;
  floorId: string;
  floorCode: string;
  buildingCode: string | null;
  areaSqm: number;
  basePriceIdr: number;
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
  const navigate = useNavigate();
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

  // Admin-only Multi-Room Spatial Cart state (persisted across floors & Kawasan Map)
  const [selectMode, setSelectMode] = useState(false);
  const [selectedCartUnits, setSelectedCartUnits] = useState<SpatialCartUnit[]>([]);
  const [cartPopoverOpen, setCartPopoverOpen] = useState(false);
  const [cartFeedback, setCartFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cartBarRef = useRef<HTMLDivElement | null>(null);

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

  const treeRef = useRef<LocationTreeNode[]>([]);
  treeRef.current = tree;
  const siteBboxRef = useRef<GeoBbox | null>(null);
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
  siteBboxRef.current = siteBbox;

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

  // 2. Sync deep links (?buildingId=&floorId=&assetId=) from /assets "Locate" or Cmd+K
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

  // Spatial Cart helpers (Admin-only)
  const cartAssetIdSet = useMemo(
    () => new Set(selectedCartUnits.map((u) => u.id)),
    [selectedCartUnits],
  );

  const totalCartAreaSqm = useMemo(
    () => selectedCartUnits.reduce((sum, u) => sum + (u.areaSqm || 0), 0),
    [selectedCartUnits],
  );

  const totalCartBaseRateIdr = useMemo(
    () => selectedCartUnits.reduce((sum, u) => sum + (u.basePriceIdr || 0), 0),
    [selectedCartUnits],
  );

  const showCartFeedback = useCallback((message: string) => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    setCartFeedback(message);
    feedbackTimerRef.current = setTimeout(() => {
      setCartFeedback(null);
      feedbackTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      setSelectMode(false);
      setSelectedCartUnits([]);
      setCartPopoverOpen(false);
      setCartFeedback(null);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (selectedCartUnits.length === 0 && cartPopoverOpen) {
      setCartPopoverOpen(false);
    }
  }, [selectedCartUnits.length, cartPopoverOpen]);

  useEffect(() => {
    if (!cartPopoverOpen) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (cartBarRef.current && e.target instanceof Node && !cartBarRef.current.contains(e.target)) {
        setCartPopoverOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCartPopoverOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [cartPopoverOpen]);

  const handleCanvasAssetSelect = (assetId: string, modifiers?: { shiftKey: boolean }) => {
    const shiftPressed = Boolean(modifiers?.shiftKey);

    if (isAdmin && (selectMode || shiftPressed)) {
      // Allow deselecting an already-selected cart unit directly
      if (cartAssetIdSet.has(assetId)) {
        if (!selectMode && shiftPressed) {
          setSelectMode(true);
        }
        setSelectedCartUnits((prev) => prev.filter((u) => u.id !== assetId));
        return;
      }

      const asset = floorplan?.assets.find((a) => a.id === assetId);
      if (!asset) return;

      const isEligibleAvailableSpace =
        asset.category === 'SPACE' &&
        asset.status === 'AVAILABLE' &&
        asset.displayStatus === 'AVAILABLE';

      if (!isEligibleAvailableSpace) {
        showCartFeedback('Only available units can be added to a contract');
        return;
      }

      if (cartFeedback) {
        setCartFeedback(null);
      }

      if (!selectMode && shiftPressed) {
        setSelectMode(true);
      }

      if (selectedAssetId) {
        setSelectedAssetId(null);
        const next = new URLSearchParams(searchParams);
        next.delete('assetId');
        setSearchParams(next, { replace: true });
      }

      setSelectedCartUnits((prev) => {
        if (prev.some((u) => u.id === asset.id)) {
          return prev.filter((u) => u.id !== asset.id);
        }
        return [
          ...prev,
          {
            id: asset.id,
            code: asset.code,
            name: asset.name,
            floorId: activeFloor?.id ?? asset.locationId,
            floorCode: activeFloor?.code ?? floorplan?.floor.code ?? '',
            buildingCode: activeBuilding?.code ?? floorplan?.floor.buildingCode ?? null,
            areaSqm: asset.areaSqm ?? 0,
            basePriceIdr: asset.basePriceIdr ?? 0,
          },
        ];
      });
      return;
    }

    handleSelectAsset(assetId);
  };

  const handleRemoveCartUnit = (unitId: string) => {
    setSelectedCartUnits((prev) => prev.filter((u) => u.id !== unitId));
  };

  const handleClearCart = () => {
    setSelectedCartUnits([]);
    setCartPopoverOpen(false);
  };

  const handleCreateContractFromCart = () => {
    if (!isAdmin || selectedCartUnits.length === 0) return;
    const idsParam = selectedCartUnits.map((u) => u.id).join(',');
    navigate(`/contracts?newContract=1&assetIds=${idsParam}`);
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

    const inkHex = '#0E0F12';
    const surfaceHex = '#FFFFFF';
    const cobaltHex = '#2E5BFF';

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
      const initialGeo =
        treeRef.current.length > 0
          ? buildKawasanGeoJson(treeRef.current)
          : {
              sites: { type: 'FeatureCollection' as const, features: [] },
              buildings: { type: 'FeatureCollection' as const, features: [] },
            };

      map.addSource('kawasan-sites', {
        type: 'geojson',
        data: initialGeo.sites,
      });

      map.addSource('kawasan-buildings', {
        type: 'geojson',
        data: initialGeo.buildings,
      });

      // Site Perimeter (subtle Cobalt boundary)
      map.addLayer({
        id: 'site-fill',
        type: 'fill',
        source: 'kawasan-sites',
        paint: {
          'fill-color': cobaltHex,
          'fill-opacity': 0.04,
        },
      });

      map.addLayer({
        id: 'site-outline',
        type: 'line',
        source: 'kawasan-sites',
        paint: {
          'line-color': '#94A3B8',
          'line-width': 2,
          'line-dasharray': [5, 3],
        },
      });

      // Building Footprints (Cobalt fill when mapped units exist)
      map.addLayer({
        id: 'building-fill',
        type: 'fill',
        source: 'kawasan-buildings',
        paint: {
          'fill-color': ['case', ['get', 'hasUnits'], cobaltHex, '#64748B'],
          'fill-opacity': ['case', ['get', 'hasUnits'], 0.24, 0.14],
        },
      });

      // Hover Highlight Fill
      map.addLayer({
        id: 'building-hover-fill',
        type: 'fill',
        source: 'kawasan-buildings',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'fill-color': cobaltHex,
          'fill-opacity': 0.38,
        },
      });

      // Crisp Ink Building Outline
      map.addLayer({
        id: 'building-outline',
        type: 'line',
        source: 'kawasan-buildings',
        paint: {
          'line-color': inkHex,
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
          'line-color': cobaltHex,
          'line-width': 3,
        },
      });

      // Building Labels WITH Collision Detection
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
          'text-color': inkHex,
          'text-halo-color': surfaceHex,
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
        padding: { top: 116, bottom: 96, left: 76, right: 76 },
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
    <div className="relative z-0 h-full w-full overflow-hidden bg-[var(--canvas)]">
      {/* =====================================================================
          MODE 1 — SITE / KAWASAN MAP (PT INTI BANDUNG VIA MAPLIBRE GL JS)
          ===================================================================== */}
      {mode === 'site' && (
        <>
          <div
            ref={mapContainerRef}
            data-testid="kawasan-map-canvas"
            className="relative z-0 h-full w-full"
          />

          {/* Floating Top-Left Frosted Pill Bar (20px edge margin) */}
          <div className="pointer-events-none absolute left-5 right-5 top-5 z-10 flex flex-wrap items-center justify-between gap-2.5">
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[24px] border border-black/[0.08] bg-white/88 px-3.5 py-2 shadow-[0_10px_32px_rgba(14,15,18,0.08)] backdrop-blur-xl">
              <div className="flex items-center gap-2.5 border-r border-black/[0.07] pr-3.5">
                <div className="flex size-9 items-center justify-center rounded-full bg-[var(--cobalt)]/12 text-[var(--cobalt)]">
                  <MapIcon className="size-4" />
                </div>
                <div className="leading-tight">
                  <div className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--ink)]">
                    {primarySite?.name ?? 'Kawasan Pusat PT INTI — Bandung'}
                  </div>
                  <div className="font-mono-data text-[10.5px] text-[var(--text-muted)]">
                    {primarySite
                      ? `${buildings.length} Buildings · ${primarySite.stats.totalUnits} Units · ${formatPercent(primarySite.stats.occupancyRate)} Occupancy`
                      : 'Loading PT INTI Bandung footprints...'}
                  </div>
                </div>
              </div>

              {/* Quick Building Drill-Down Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {buildings.map((bldg) => (
                  <button
                    key={bldg.id}
                    type="button"
                    onClick={() => enterBuildingFloorplan(bldg)}
                    onMouseEnter={() => setHoveredBuildingId(bldg.id)}
                    onMouseLeave={() => setHoveredBuildingId(null)}
                    className={cn(
                      'flex h-8.5 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-all cursor-pointer',
                      hoveredBuildingId === bldg.id
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-white shadow-sm'
                        : 'border-black/[0.08] bg-black/[0.03] text-[var(--ink)] hover:border-black/[0.18] hover:bg-white',
                    )}
                  >
                    <Building2
                      className={cn(
                        'size-3.5',
                        hoveredBuildingId === bldg.id ? 'text-white/80' : 'text-[var(--text-muted)]',
                      )}
                    />
                    <span>{bldg.code}</span>
                    <span
                      className={cn(
                        'font-mono-data text-[10.5px]',
                        hoveredBuildingId === bldg.id ? 'text-white/75' : 'text-[var(--text-muted)]',
                      )}
                    >
                      {bldg.stats.totalUnits > 0
                        ? `${bldg.stats.occupiedUnits}/${bldg.stats.totalUnits}`
                        : '0'}
                    </span>
                  </button>
                ))}
              </div>

              {/* Site Map Utility Pill Buttons */}
              <div className="flex items-center gap-1 border-l border-black/[0.07] pl-2">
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

          {/* Floating Bottom-Left Frosted Site Summary Card (20px edge margin) */}
          <div className="pointer-events-auto absolute bottom-5 left-5 z-10 w-[336px] max-w-[calc(100vw-40px)] rounded-[20px] border border-black/[0.08] bg-white/88 p-4 shadow-[0_12px_36px_rgba(14,15,18,0.08)] backdrop-blur-xl">
            <div className="type-micro-label">Site Overview · Mode 1 (Kawasan Map)</div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="font-mono-data text-[22px] font-bold tracking-[-0.02em] text-[var(--ink)]">
                  {primarySite ? formatPercent(primarySite.stats.occupancyRate) : '0%'}
                </span>
                <span className="font-mono-data text-[11.5px] text-[var(--text-muted)]">
                  {primarySite
                    ? `${primarySite.stats.occupiedUnits}/${primarySite.stats.totalUnits} units`
                    : '0/0 units'}
                </span>
              </div>
              <span className="font-mono-data text-[11.5px] font-medium text-[var(--text-secondary)]">
                {primarySite ? formatAreaSqm(primarySite.stats.totalAreaSqm) : '0.0 m²'}
              </span>
            </div>
            <p className="mt-2.5 border-t border-black/[0.06] pt-2.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
              Click any building footprint (e.g.{' '}
              <span className="font-mono-data font-semibold text-[var(--ink)]">GKP</span>) to open
              its interactive indoor SVG floorplan workspace.
            </p>
          </div>

          {/* Mode 1 Building Hover Tooltip */}
          {buildingTooltip && (
            <div
              data-testid="building-hover-tooltip"
              className="pointer-events-none absolute z-30 w-68 rounded-[20px] border border-black/[0.10] bg-white/94 p-4 shadow-[0_18px_44px_rgba(14,15,18,0.14)] backdrop-blur-xl"
              style={{
                left: Math.min(
                  buildingTooltip.x + 16,
                  (mapContainerRef.current?.clientWidth ?? 900) - 284,
                ),
                top: Math.max(buildingTooltip.y - 16, 16),
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-data rounded-full border border-black/[0.10] bg-black/[0.04] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink)]">
                  {buildingTooltip.building.code}
                </span>
                <span className="font-mono-data text-[11.5px] font-semibold text-[var(--cobalt)]">
                  {formatPercent(buildingTooltip.building.stats.occupancyRate)} Occupied
                </span>
              </div>
              <div className="mt-2 text-[14px] font-semibold text-[var(--ink)]">
                {buildingTooltip.building.name}
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-black/[0.06] pt-2.5 font-mono-data text-[11.5px]">
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">TOTAL UNITS</div>
                  <div className="font-semibold text-[var(--ink)]">
                    {buildingTooltip.building.stats.totalUnits} units
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">OCCUPIED</div>
                  <div className="font-semibold text-[var(--ink)]">
                    {buildingTooltip.building.stats.occupiedUnits} units
                  </div>
                </div>
              </div>
              <div className="mt-2.5 text-[11.5px] font-semibold text-[var(--cobalt)]">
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
            cartAssetIds={cartAssetIdSet}
            selectMode={isAdmin && selectMode}
            drawerOpen={Boolean(selectedAssetId)}
            isAdmin={isAdmin}
            onSelectAsset={handleCanvasAssetSelect}
            onOpenImportModal={() => setImportModalOpen(true)}
          />

          {/* Non-intrusive inline pill feedback when attempting to cart-select a non-AVAILABLE unit */}
          <AnimatePresence>
            {isAdmin && cartFeedback && (
              <motion.div
                key="cart-inline-feedback"
                role="status"
                aria-live="polite"
                data-testid="cart-inline-feedback"
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.97 }}
                transition={{ duration: 0.18, ease: ARCHITECTURAL_EASE }}
                className="pointer-events-none absolute left-1/2 top-[76px] z-30 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-[#FDE68A] bg-[#FFFBEB]/95 px-4 py-2 text-[12.5px] font-medium text-[#B45309] shadow-[0_10px_28px_rgba(14,15,18,0.10)] backdrop-blur-md"
              >
                <AlertCircle className="size-3.5 shrink-0 text-[#D97706]" />
                <span>{cartFeedback}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Floating Top-Left Frosted Pill Bar (20px edge margin) */}
          <div
            className={cn(
              'pointer-events-none absolute left-5 top-5 z-10 flex flex-wrap items-center justify-between gap-2 transition-[right] duration-200',
              selectedAssetId ? 'right-[488px]' : 'right-5',
            )}
          >
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[26px] border border-black/[0.08] bg-white/88 px-3 py-2 shadow-[0_10px_32px_rgba(14,15,18,0.08)] backdrop-blur-xl">
              {/* Back to Kawasan Map Pill */}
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
              <div
                className={cn(
                  'flex items-center gap-2 border-l border-r border-black/[0.07] px-3',
                  selectedAssetId ? 'hidden 2xl:flex' : 'flex',
                )}
              >
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-black/[0.04] text-[var(--ink)]">
                  <Building2 className="size-4" />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="max-w-[200px] truncate text-[13px] font-semibold text-[var(--ink)]">
                    {activeBuilding ? `${activeBuilding.code} · ${activeBuilding.name}` : 'Building'}
                  </div>
                  <div className="font-mono-data text-[10.5px] text-[var(--text-muted)]">
                    {activeBuilding
                      ? `${formatPercent(activeBuilding.stats.occupancyRate)} · ${activeBuilding.stats.totalUnits} Units`
                      : 'Loading...'}
                  </div>
                </div>
              </div>

              {/* Floor Switcher Pills (L1, L2, L3, L11) with Framer Motion layoutId */}
              <div
                className="flex items-center gap-1 rounded-full bg-black/[0.03] p-1"
                role="tablist"
                aria-label="Floor switcher"
              >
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
                      className="relative flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors cursor-pointer"
                    >
                      {isActive && (
                        <motion.span
                          layoutId="active-floor-pill"
                          transition={ARCHITECTURAL_TRANSITION}
                          className="absolute inset-0 rounded-full bg-[var(--ink)] shadow-sm"
                        />
                      )}
                      <span
                        className={cn(
                          'relative z-10 flex items-center gap-1.5',
                          isActive
                            ? 'text-white'
                            : 'text-[var(--text-secondary)] hover:text-[var(--ink)]',
                        )}
                      >
                        <Layers className="size-3" />
                        <span>{shortLabel}</span>
                        <span
                          className={cn(
                            'font-mono-data text-[10.5px]',
                            isActive ? 'text-white/80' : 'text-[var(--text-muted)]',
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
              <div className="flex items-center gap-1.5 border-l border-black/[0.07] pl-2">
                <Button
                  variant="ghost"
                  size="compactIcon"
                  onClick={handleRefreshAfterMutation}
                  title="Refresh floorplan telemetry"
                  aria-label="Refresh floorplan telemetry"
                >
                  <RefreshCw className={`size-3.5 ${floorLoading || treeLoading ? 'animate-spin' : ''}`} />
                </Button>

                {isAdmin && (
                  <button
                    type="button"
                    data-testid="select-units-toggle"
                    aria-pressed={selectMode}
                    onClick={() => {
                      setSelectMode((prev) => {
                        const next = !prev;
                        if (next && selectedAssetId) {
                          setSelectedAssetId(null);
                          const params = new URLSearchParams(searchParams);
                          params.delete('assetId');
                          setSearchParams(params, { replace: true });
                        }
                        if (!next) {
                          setCartFeedback(null);
                        }
                        return next;
                      });
                    }}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[12.5px] font-medium transition-all duration-150 cursor-pointer active:scale-[0.985]',
                      selectMode
                        ? 'border-[#0E0F12] bg-[#0E0F12] text-white shadow-[0_2px_10px_rgba(14,15,18,0.16)]'
                        : 'border-black/[0.12] bg-white/90 text-[var(--ink)] shadow-[0_1px_2px_rgba(14,15,18,0.03)] hover:border-black/[0.22] hover:bg-white',
                    )}
                  >
                    <CheckSquare className="size-3.5" />
                    <span>Select Units</span>
                  </button>
                )}

                {isAdmin && activeFloor && (
                  <Button
                    variant="outline"
                    size="compact"
                    onClick={() => setImportModalOpen(true)}
                    data-testid="import-svg-btn"
                  >
                    <Upload className="size-3.5" />
                    Import SVG
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Floating Bottom-Left Frosted Floor Occupancy & Status Legend (20px edge margin) */}
          <div
            className={cn(
              'pointer-events-auto absolute bottom-5 left-5 z-10 max-w-[calc(100vw-40px)] rounded-[20px] border border-black/[0.08] bg-white/88 p-4 shadow-[0_12px_36px_rgba(14,15,18,0.08)] backdrop-blur-xl transition-[width] duration-200',
              selectedAssetId ? 'w-[300px] xl:w-[336px]' : 'w-[344px]',
            )}
          >
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="type-micro-label">
                  {activeFloor ? `${activeFloor.code} · ${activeFloor.name}` : 'Floor Occupancy'}
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono-data text-[20px] font-bold tracking-[-0.02em] text-[var(--ink)]">
                    {floorStats ? formatPercent(floorStats.occupancyRate) : '0%'}
                  </span>
                  <span className="font-mono-data text-[11.5px] text-[var(--text-muted)]">
                    {floorStats
                      ? `${floorStats.occupiedUnits}/${floorStats.totalUnits} units`
                      : '0/0 units'}
                  </span>
                </div>
              </div>
              <div className="text-right font-mono-data text-[11.5px] font-medium text-[var(--text-secondary)]">
                {floorStats ? formatAreaSqm(floorStats.occupiedAreaSqm) : '0.0 m²'}
                <div className="text-[10px] font-normal text-[var(--text-muted)]">
                  of {floorStats ? formatAreaSqm(floorStats.totalAreaSqm) : '0.0 m²'}
                </div>
              </div>
            </div>

            {/* Segmented Pill Bar synced to STATUS_TOKENS */}
            <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-black/[0.06]">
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

            {/* Compact Status Pill Legend */}
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-black/[0.06] pt-2.5">
              {LEGEND_STATUSES.map((st) => {
                const token = STATUS_TOKENS[st];
                const count = statusCounts[st];
                return (
                  <div key={st} className="flex items-center gap-1.5 text-[11.5px]">
                    <span
                      className="inline-block size-2.5 rounded-full"
                      style={{
                        backgroundColor: token.map.fill,
                      }}
                    />
                    <span className="text-[var(--text-secondary)]">{token.label}</span>
                    <span className="font-mono-data font-semibold text-[var(--ink)]">
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 460px Floating Right Inspector Drawer */}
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

          {/* Simplified Admin SVG Import Modal */}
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

      {/* =====================================================================
          ADMIN FLOATING SPATIAL CART BAR (PERSISTENT ACROSS FLOORS & MODES)
          ===================================================================== */}
      <AnimatePresence>
        {isAdmin && selectedCartUnits.length > 0 && (
          <div
            className={cn(
              'pointer-events-none absolute z-30 flex justify-center',
              mode === 'floorplan' && selectedAssetId
                ? 'bottom-[196px] left-5 right-5 min-[1024px]:right-[488px]'
                : 'bottom-[196px] left-4 right-4 min-[1340px]:bottom-5 min-[1340px]:left-[380px] min-[1340px]:right-[204px] 2xl:left-[380px] 2xl:right-[380px]',
            )}
          >
            <motion.div
              ref={cartBarRef}
              key="spatial-cart-bar"
              data-testid="spatial-cart-bar"
              initial={{ opacity: 0, y: 28, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.97 }}
              transition={{ duration: 0.22, ease: ARCHITECTURAL_EASE }}
              className="pointer-events-auto relative flex max-w-full flex-wrap items-center gap-2 rounded-full border border-white/12 bg-[#0E0F12] px-2.5 py-2 text-white shadow-xl backdrop-blur-md sm:flex-nowrap"
            >
              {/* Selected Count Pill + Clickable Unit Popover */}
              <div className="relative">
                <button
                  type="button"
                  data-testid="spatial-cart-count-btn"
                  aria-expanded={cartPopoverOpen}
                  onClick={() => setCartPopoverOpen((v) => !v)}
                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full bg-white/14 px-3 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/22 cursor-pointer"
                >
                  <span className="font-mono-data tabular-nums">
                    {selectedCartUnits.length}{' '}
                    {selectedCartUnits.length === 1 ? 'Unit' : 'Units'} Selected
                  </span>
                  <ChevronUp
                    className={cn(
                      'size-3.5 text-white/80 transition-transform duration-150',
                      cartPopoverOpen && 'rotate-180',
                    )}
                  />
                </button>

                <AnimatePresence>
                  {cartPopoverOpen && (
                    <motion.div
                      key="spatial-cart-popover"
                      data-testid="spatial-cart-popover"
                      initial={{ opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.97 }}
                      transition={{ duration: 0.18, ease: ARCHITECTURAL_EASE }}
                      className="absolute bottom-[calc(100%+12px)] left-0 z-40 w-76 overflow-hidden rounded-[20px] border border-black/[0.10] bg-white/96 p-3 text-[var(--ink)] shadow-[0_20px_50px_rgba(14,15,18,0.24)] backdrop-blur-xl"
                    >
                      <div className="flex items-center justify-between border-b border-black/[0.06] px-1.5 pb-2">
                        <span className="type-micro-label">
                          Selected Units ({selectedCartUnits.length})
                        </span>
                        <span className="font-mono-data tabular-nums text-[11px] font-semibold text-[var(--ink)]">
                          {formatAreaSqm(totalCartAreaSqm)}
                        </span>
                      </div>
                      <div className="mt-1.5 max-h-52 divide-y divide-black/[0.05] overflow-y-auto">
                        {selectedCartUnits.map((unit) => (
                          <div
                            key={unit.id}
                            className="flex items-center justify-between gap-2 px-1.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono-data text-[12.5px] font-semibold text-[var(--ink)]">
                                  {unit.code}
                                </span>
                                {unit.floorCode && (
                                  <span className="font-mono-data rounded-full bg-black/[0.05] px-2 py-0.25 text-[10px] text-[var(--text-secondary)]">
                                    {unit.floorCode}
                                  </span>
                                )}
                              </div>
                              <div className="font-mono-data tabular-nums mt-0.5 text-[11px] text-[var(--text-muted)]">
                                {formatAreaSqm(unit.areaSqm)} · {formatIdr(unit.basePriceIdr)}/mo
                              </div>
                            </div>
                            <button
                              type="button"
                              aria-label={`Remove ${unit.code}`}
                              data-testid={`remove-cart-unit-${unit.code}`}
                              onClick={() => handleRemoveCartUnit(unit.id)}
                              className="flex size-6 shrink-0 items-center justify-center rounded-full text-[15px] leading-none text-[var(--text-muted)] transition-colors hover:bg-black/[0.07] hover:text-[var(--ink)] cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Live Summed Area (m²) & Estimated Monthly Base Rate (IDR) */}
              <div className="flex items-center gap-2 border-l border-r border-white/14 px-3 font-mono-data text-[12px] tabular-nums whitespace-nowrap">
                <span data-testid="spatial-cart-total-area" className="font-semibold text-white">
                  {formatAreaSqm(totalCartAreaSqm)}
                </span>
                <span className="text-white/35">·</span>
                <span data-testid="spatial-cart-total-rate" className="font-medium text-white/90">
                  {formatIdr(totalCartBaseRateIdr)}/mo
                </span>
              </div>

              {/* Clear & High-Contrast White CTA */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="spatial-cart-clear-btn"
                  onClick={handleClearCart}
                  className="h-8 rounded-full px-3 text-[12px] font-medium text-white/75 transition-colors hover:bg-white/12 hover:text-white cursor-pointer whitespace-nowrap"
                >
                  Clear
                </button>
                <button
                  type="button"
                  data-testid="spatial-cart-create-contract-btn"
                  onClick={handleCreateContractFromCart}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-4 text-[12.5px] font-semibold text-[#0E0F12] shadow-sm transition-all hover:bg-white/92 active:scale-[0.985] cursor-pointer whitespace-nowrap"
                >
                  Create Contract →
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
