import {
  type FloorGeoJsonFeature,
  type FloorGeoJsonResponse,
  type FloorplanAssetItem,
  type FloorplanResponse,
  type GeoBbox,
  type GeoJsonMultiPolygon,
  type GeoJsonPolygon,
  type LocationTreeNode,
  type OccupancyStats,
  type SvgImportResponse,
  type SvgViewBox,
  uuidSchema,
} from '@intiva/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { AppError, BadRequestError, NotFoundError } from '../lib/errors.js';
import { getSvgFromStorage, uploadSvgToMinio } from '../lib/storage.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';

export const spatialRouter = new Hono<{ Variables: AuthVariables }>();

function emptyStats(): OccupancyStats {
  return {
    totalUnits: 0,
    availableUnits: 0,
    occupiedUnits: 0,
    expiringSoonUnits: 0,
    maintenanceUnits: 0,
    retiredUnits: 0,
    occupancyRate: 0,
    totalAreaSqm: 0,
    occupiedAreaSqm: 0,
  };
}

function finalizeStats(s: OccupancyStats): OccupancyStats {
  const totalAreaSqm = Math.round(s.totalAreaSqm * 100) / 100;
  const occupiedAreaSqm = Math.round(s.occupiedAreaSqm * 100) / 100;
  const occupancyRate =
    s.totalUnits > 0 ? Math.round((s.occupiedUnits / s.totalUnits) * 1000) / 10 : 0;
  return {
    ...s,
    occupancyRate,
    totalAreaSqm,
    occupiedAreaSqm,
  };
}

function addStats(target: OccupancyStats, source: OccupancyStats): OccupancyStats {
  return finalizeStats({
    totalUnits: target.totalUnits + source.totalUnits,
    availableUnits: target.availableUnits + source.availableUnits,
    occupiedUnits: target.occupiedUnits + source.occupiedUnits,
    expiringSoonUnits: target.expiringSoonUnits + source.expiringSoonUnits,
    maintenanceUnits: target.maintenanceUnits + source.maintenanceUnits,
    retiredUnits: target.retiredUnits + source.retiredUnits,
    occupancyRate: 0,
    totalAreaSqm: target.totalAreaSqm + source.totalAreaSqm,
    occupiedAreaSqm: target.occupiedAreaSqm + source.occupiedAreaSqm,
  });
}

function toBbox(
  minLng: number | null,
  minLat: number | null,
  maxLng: number | null,
  maxLat: number | null,
): GeoBbox | null {
  if (
    minLng === null ||
    minLat === null ||
    maxLng === null ||
    maxLat === null ||
    !Number.isFinite(minLng) ||
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLng) ||
    !Number.isFinite(maxLat)
  ) {
    return null;
  }
  return [minLng, minLat, maxLng, maxLat];
}

function extractViewBoxFromMetadata(metadata: Record<string, unknown> | null): SvgViewBox | null {
  const rawVb = metadata?.viewBox;
  if (!rawVb || typeof rawVb !== 'object') return null;
  const vb = rawVb as Record<string, unknown>;
  if (
    typeof vb.x === 'number' &&
    typeof vb.y === 'number' &&
    typeof vb.width === 'number' &&
    typeof vb.height === 'number' &&
    typeof vb.raw === 'string'
  ) {
    return { x: vb.x, y: vb.y, width: vb.width, height: vb.height, raw: vb.raw };
  }
  return null;
}

function extractViewBoxFromSvg(svgContent: string | null): SvgViewBox | null {
  if (!svgContent) return null;
  const match = /viewBox\s*=\s*["']([^"']+)["']/i.exec(svgContent);
  if (!match?.[1]) return null;
  const nums = match[1]
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (nums.length === 4 && nums.every(Number.isFinite) && nums[2]! > 0 && nums[3]! > 0) {
    return {
      x: nums[0]!,
      y: nums[1]!,
      width: nums[2]!,
      height: nums[3]!,
      raw: `${nums[0]} ${nums[1]} ${nums[2]} ${nums[3]}`,
    };
  }
  return null;
}

interface LocationRow {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  type: 'SITE' | 'BUILDING' | 'FLOOR' | 'ZONE';
  level_order: number;
  address: string | null;
  svg_source_url: string | null;
  geom: GeoJsonMultiPolygon | null;
  min_lng: number | null;
  min_lat: number | null;
  max_lng: number | null;
  max_lat: number | null;
  metadata: Record<string, unknown>;
  is_active: boolean;
}

interface LocationStatsRow {
  location_id: string;
  total_units: number;
  available_units: number;
  occupied_units: number;
  expiring_soon_units: number;
  maintenance_units: number;
  retired_units: number;
  total_area_sqm: number;
  occupied_area_sqm: number;
}

/**
 * GET /api/locations/tree
 * Returns hierarchical Site -> Building -> Floor tree with aggregated occupancy counts
 * and PostGIS GeoJSON footprints (EPSG:4326).
 */
spatialRouter.get('/locations/tree', requireAuth, async (c) => {
  const [locationsRes, statsRes] = await Promise.all([
    pool.query<LocationRow>(`
      SELECT
        l.id,
        l.parent_id,
        l.code,
        l.name,
        l.type,
        l.level_order,
        l.address,
        l.svg_source_url,
        CASE WHEN l.geom IS NOT NULL THEN ST_AsGeoJSON(l.geom)::json ELSE NULL END AS geom,
        CASE WHEN l.geom IS NOT NULL THEN ST_XMin(l.geom)::float8 ELSE NULL END AS min_lng,
        CASE WHEN l.geom IS NOT NULL THEN ST_YMin(l.geom)::float8 ELSE NULL END AS min_lat,
        CASE WHEN l.geom IS NOT NULL THEN ST_XMax(l.geom)::float8 ELSE NULL END AS max_lng,
        CASE WHEN l.geom IS NOT NULL THEN ST_YMax(l.geom)::float8 ELSE NULL END AS max_lat,
        l.metadata,
        l.is_active
      FROM locations l
      WHERE l.is_active = TRUE
      ORDER BY
        CASE l.type
          WHEN 'SITE' THEN 1
          WHEN 'BUILDING' THEN 2
          WHEN 'FLOOR' THEN 3
          ELSE 4
        END ASC,
        l.level_order ASC,
        l.code ASC
    `),
    pool.query<LocationStatsRow>(`
      SELECT
        a.location_id,
        COUNT(*)::int AS total_units,
        COUNT(*) FILTER (WHERE a.status = 'AVAILABLE')::int AS available_units,
        COUNT(*) FILTER (WHERE a.status = 'OCCUPIED')::int AS occupied_units,
        COUNT(*) FILTER (
          WHERE a.status = 'OCCUPIED'
            AND tc.id IS NOT NULL
            AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
        )::int AS expiring_soon_units,
        COUNT(*) FILTER (WHERE a.status = 'MAINTENANCE')::int AS maintenance_units,
        COUNT(*) FILTER (WHERE a.status = 'RETIRED')::int AS retired_units,
        COALESCE(SUM(a.area_sqm), 0)::float8 AS total_area_sqm,
        COALESCE(SUM(a.area_sqm) FILTER (WHERE a.status = 'OCCUPIED'), 0)::float8 AS occupied_area_sqm
      FROM assets a
      LEFT JOIN contract_assets ca
        ON ca.asset_id = a.id AND ca.is_active_allocation = TRUE
      LEFT JOIN tenant_contracts tc
        ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
      WHERE a.category = 'SPACE'
      GROUP BY a.location_id
    `),
  ]);

  const directStatsMap = new Map<string, OccupancyStats>();
  for (const row of statsRes.rows) {
    directStatsMap.set(
      row.location_id,
      finalizeStats({
        totalUnits: row.total_units,
        availableUnits: row.available_units,
        occupiedUnits: row.occupied_units,
        expiringSoonUnits: row.expiring_soon_units,
        maintenanceUnits: row.maintenance_units,
        retiredUnits: row.retired_units,
        occupancyRate: 0,
        totalAreaSqm: row.total_area_sqm,
        occupiedAreaSqm: row.occupied_area_sqm,
      }),
    );
  }

  const nodeMap = new Map<string, LocationTreeNode>();
  for (const row of locationsRes.rows) {
    nodeMap.set(row.id, {
      id: row.id,
      parentId: row.parent_id,
      code: row.code,
      name: row.name,
      type: row.type,
      levelOrder: row.level_order,
      address: row.address,
      svgSourceUrl: row.svg_source_url,
      geom: row.geom,
      bbox: toBbox(row.min_lng, row.min_lat, row.max_lng, row.max_lat),
      metadata: row.metadata ?? {},
      isActive: row.is_active,
      stats: directStatsMap.get(row.id) ?? emptyStats(),
      children: [],
    });
  }

  const roots: LocationTreeNode[] = [];
  for (const node of nodeMap.values()) {
    if (node.parentId && nodeMap.has(node.parentId)) {
      nodeMap.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const rollup = (node: LocationTreeNode): OccupancyStats => {
    let agg = node.stats;
    for (const child of node.children) {
      const childAgg = rollup(child);
      agg = addStats(agg, childAgg);
    }
    node.stats = agg;
    return agg;
  };

  for (const root of roots) {
    rollup(root);
  }

  return c.json({ tree: roots }, 200);
});

interface FloorMetaRow {
  id: string;
  code: string;
  name: string;
  level_order: number;
  svg_source_url: string | null;
  metadata: Record<string, unknown> | null;
  geom: GeoJsonMultiPolygon | null;
  min_lng: number | null;
  min_lat: number | null;
  max_lng: number | null;
  max_lat: number | null;
  building_id: string | null;
  building_code: string | null;
  building_name: string | null;
}

interface FloorAssetRow {
  id: string;
  location_id: string;
  code: string;
  name: string;
  category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
  sub_type: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
  display_status: 'AVAILABLE' | 'OCCUPIED' | 'EXPIRING_SOON' | 'MAINTENANCE' | 'RETIRED' | 'INACTIVE';
  area_sqm: number | null;
  base_price_idr: string | number;
  svg_polygon_id: string | null;
  specs: Record<string, unknown>;
  geometry: GeoJsonPolygon | null;
  tenant_id: string | null;
  tenant_name: string | null;
  contract_id: string | null;
  contract_number: string | null;
  contract_start_date: string | null;
  contract_end_date: string | null;
  days_until_expiry: number | null;
}

async function queryFloorMeta(floorId: string): Promise<FloorMetaRow | null> {
  const res = await pool.query<FloorMetaRow>(
    `
      SELECT
        f.id,
        f.code,
        f.name,
        f.level_order,
        f.svg_source_url,
        f.metadata,
        CASE WHEN f.geom IS NOT NULL THEN ST_AsGeoJSON(f.geom)::json ELSE NULL END AS geom,
        CASE WHEN f.geom IS NOT NULL THEN ST_XMin(f.geom)::float8 ELSE NULL END AS min_lng,
        CASE WHEN f.geom IS NOT NULL THEN ST_YMin(f.geom)::float8 ELSE NULL END AS min_lat,
        CASE WHEN f.geom IS NOT NULL THEN ST_XMax(f.geom)::float8 ELSE NULL END AS max_lng,
        CASE WHEN f.geom IS NOT NULL THEN ST_YMax(f.geom)::float8 ELSE NULL END AS max_lat,
        b.id AS building_id,
        b.code AS building_code,
        b.name AS building_name
      FROM locations f
      LEFT JOIN locations b ON b.id = f.parent_id
      WHERE f.id = $1
      LIMIT 1
    `,
    [floorId],
  );
  return res.rows[0] ?? null;
}

/**
 * GET /api/spatial/floors/:floorId/svg
 * Serves the sanitized architectural SVG floorplan stored in MinIO for the given floor.
 */
spatialRouter.get('/spatial/floors/:floorId/svg', requireAuth, async (c) => {
  const floorId = c.req.param('floorId');
  if (!uuidSchema.safeParse(floorId).success) {
    throw new BadRequestError('Invalid floorId UUID');
  }

  const floor = await queryFloorMeta(floorId);
  if (!floor) {
    throw new NotFoundError('Floor location not found');
  }

  const svgContent = await getSvgFromStorage(floor.svg_source_url);
  if (!svgContent) {
    throw new NotFoundError('No SVG floorplan uploaded for this floor');
  }

  return new Response(svgContent, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'private, max-age=60',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

/**
 * GET /api/spatial/floors/:floorId/floorplan
 * Returns `{ floor, svgContent, assets }` for Mode 2 Interactive SVG Floorplan Canvas,
 * with live SQL-derived displayStatus (`AVAILABLE`, `OCCUPIED`, `EXPIRING_SOON`, `MAINTENANCE`, `RETIRED`)
 * and active contract summary per room.
 */
spatialRouter.get('/spatial/floors/:floorId/floorplan', requireAuth, async (c) => {
  const floorId = c.req.param('floorId');
  if (!uuidSchema.safeParse(floorId).success) {
    throw new BadRequestError('Invalid floorId UUID');
  }

  const user = c.get('user')!;
  const floor = await queryFloorMeta(floorId);
  if (!floor) {
    throw new NotFoundError('Floor location not found');
  }

  const [svgContent, assetsRes] = await Promise.all([
    getSvgFromStorage(floor.svg_source_url),
    pool.query<FloorAssetRow>(
      `
        SELECT
          a.id,
          a.location_id,
          a.code,
          a.name,
          a.category,
          a.sub_type,
          a.status,
          CASE
            WHEN a.status = 'OCCUPIED'
              AND tc.id IS NOT NULL
              AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
              THEN 'EXPIRING_SOON'
            ELSE a.status::text
          END AS display_status,
          a.area_sqm::float8 AS area_sqm,
          a.base_price_idr,
          a.svg_polygon_id,
          a.specs,
          CASE WHEN a.geom IS NOT NULL THEN ST_AsGeoJSON(a.geom)::json ELSE NULL END AS geometry,
          t.id AS tenant_id,
          t.name AS tenant_name,
          tc.id AS contract_id,
          tc.contract_number,
          tc.start_date::text AS contract_start_date,
          tc.end_date::text AS contract_end_date,
          CASE
            WHEN tc.end_date IS NOT NULL THEN (tc.end_date - CURRENT_DATE)::int
            ELSE NULL
          END AS days_until_expiry
        FROM assets a
        LEFT JOIN contract_assets ca
          ON ca.asset_id = a.id AND ca.is_active_allocation = TRUE
        LEFT JOIN tenant_contracts tc
          ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
        LEFT JOIN tenants t
          ON t.id = tc.tenant_id
        WHERE a.location_id = $1
          AND a.category = 'SPACE'
        ORDER BY a.code ASC
      `,
      [floorId],
    ),
  ]);

  let stats = emptyStats();
  const floorAssets: FloorplanAssetItem[] = [];

  for (const row of assetsRes.rows) {
    const canSeeTenant =
      user.role !== 'client' || (user.tenantId !== null && row.tenant_id === user.tenantId);
    const areaSqm = row.area_sqm !== null ? Number(row.area_sqm) : null;

    stats.totalUnits += 1;
    stats.totalAreaSqm += areaSqm ?? 0;
    if (row.status === 'AVAILABLE') stats.availableUnits += 1;
    if (row.status === 'OCCUPIED') {
      stats.occupiedUnits += 1;
      stats.occupiedAreaSqm += areaSqm ?? 0;
    }
    if (row.display_status === 'EXPIRING_SOON') stats.expiringSoonUnits += 1;
    if (row.status === 'MAINTENANCE') stats.maintenanceUnits += 1;
    if (row.status === 'RETIRED') stats.retiredUnits += 1;

    floorAssets.push({
      id: row.id,
      locationId: row.location_id,
      code: row.code,
      name: row.name,
      category: row.category,
      subType: row.sub_type,
      status: row.status,
      displayStatus: row.display_status,
      areaSqm,
      basePriceIdr: Number(row.base_price_idr),
      svgPolygonId: row.svg_polygon_id,
      specs: row.specs ?? {},
      tenantId: canSeeTenant ? row.tenant_id : null,
      tenantName: canSeeTenant ? row.tenant_name : null,
      contractId: canSeeTenant ? row.contract_id : null,
      contractNumber: canSeeTenant ? row.contract_number : null,
      contractStartDate: canSeeTenant ? row.contract_start_date : null,
      contractEndDate: canSeeTenant ? row.contract_end_date : null,
      daysUntilExpiry: canSeeTenant ? row.days_until_expiry : null,
    });
  }

  stats = finalizeStats(stats);
  const viewBox =
    extractViewBoxFromMetadata(floor.metadata) ?? extractViewBoxFromSvg(svgContent);

  const response: FloorplanResponse = {
    floor: {
      id: floor.id,
      code: floor.code,
      name: floor.name,
      levelOrder: floor.level_order,
      buildingId: floor.building_id,
      buildingCode: floor.building_code,
      buildingName: floor.building_name,
      svgSourceUrl: floor.svg_source_url,
      viewBox,
      stats,
    },
    svgContent,
    assets: floorAssets,
  };

  return c.json(response, 200);
});

/**
 * GET /api/spatial/floors/:floorId/geojson
 * Returns GeoJSON FeatureCollection for floors that store georeferenced PostGIS asset polygons.
 */
spatialRouter.get('/spatial/floors/:floorId/geojson', requireAuth, async (c) => {
  const floorId = c.req.param('floorId');
  if (!uuidSchema.safeParse(floorId).success) {
    throw new BadRequestError('Invalid floorId UUID');
  }

  const user = c.get('user')!;
  const floor = await queryFloorMeta(floorId);
  if (!floor) {
    throw new NotFoundError('Floor location not found');
  }

  const featuresRes = await pool.query<FloorAssetRow>(
    `
      SELECT
        a.id,
        a.location_id,
        a.code,
        a.name,
        a.category,
        a.sub_type,
        a.status,
        CASE
          WHEN a.status = 'OCCUPIED'
            AND tc.id IS NOT NULL
            AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
            THEN 'EXPIRING_SOON'
          ELSE a.status::text
        END AS display_status,
        a.area_sqm::float8 AS area_sqm,
        a.base_price_idr,
        a.svg_polygon_id,
        a.specs,
        ST_AsGeoJSON(a.geom)::json AS geometry,
        t.id AS tenant_id,
        t.name AS tenant_name,
        tc.id AS contract_id,
        tc.contract_number,
        tc.start_date::text AS contract_start_date,
        tc.end_date::text AS contract_end_date,
        CASE
          WHEN tc.end_date IS NOT NULL THEN (tc.end_date - CURRENT_DATE)::int
          ELSE NULL
        END AS days_until_expiry
      FROM assets a
      LEFT JOIN contract_assets ca
        ON ca.asset_id = a.id AND ca.is_active_allocation = TRUE
      LEFT JOIN tenant_contracts tc
        ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
      LEFT JOIN tenants t
        ON t.id = tc.tenant_id
      WHERE a.location_id = $1
        AND a.geom IS NOT NULL
      ORDER BY a.code ASC
    `,
    [floorId],
  );

  let stats = emptyStats();
  const features: FloorGeoJsonFeature[] = [];

  for (const row of featuresRes.rows) {
    if (!row.geometry) continue;
    const canSeeTenant =
      user.role !== 'client' || (user.tenantId !== null && row.tenant_id === user.tenantId);

    const areaSqm = row.area_sqm !== null ? Number(row.area_sqm) : null;

    if (row.category === 'SPACE') {
      stats.totalUnits += 1;
      stats.totalAreaSqm += areaSqm ?? 0;
      if (row.status === 'AVAILABLE') stats.availableUnits += 1;
      if (row.status === 'OCCUPIED') {
        stats.occupiedUnits += 1;
        stats.occupiedAreaSqm += areaSqm ?? 0;
      }
      if (row.display_status === 'EXPIRING_SOON') stats.expiringSoonUnits += 1;
      if (row.status === 'MAINTENANCE') stats.maintenanceUnits += 1;
      if (row.status === 'RETIRED') stats.retiredUnits += 1;
    }

    features.push({
      type: 'Feature',
      id: row.id,
      geometry: row.geometry,
      properties: {
        id: row.id,
        locationId: row.location_id,
        code: row.code,
        name: row.name,
        category: row.category,
        subType: row.sub_type,
        status: row.status,
        displayStatus: row.display_status,
        areaSqm,
        basePriceIdr: Number(row.base_price_idr),
        svgPolygonId: row.svg_polygon_id,
        specs: row.specs ?? {},
        tenantId: canSeeTenant ? row.tenant_id : null,
        tenantName: canSeeTenant ? row.tenant_name : null,
        contractId: canSeeTenant ? row.contract_id : null,
        contractNumber: canSeeTenant ? row.contract_number : null,
        contractStartDate: canSeeTenant ? row.contract_start_date : null,
        contractEndDate: canSeeTenant ? row.contract_end_date : null,
        daysUntilExpiry: canSeeTenant ? row.days_until_expiry : null,
      },
    });
  }

  stats = finalizeStats(stats);

  const bbox = toBbox(floor.min_lng, floor.min_lat, floor.max_lng, floor.max_lat);

  const response: FloorGeoJsonResponse = {
    type: 'FeatureCollection',
    floor: {
      id: floor.id,
      code: floor.code,
      name: floor.name,
      levelOrder: floor.level_order,
      buildingId: floor.building_id,
      buildingCode: floor.building_code,
      buildingName: floor.building_name,
      svgSourceUrl: floor.svg_source_url,
      bbox,
      geom: floor.geom,
      stats,
    },
    features,
  };

  return c.json(response, 200);
});

const parsedArchitecturalSvgSchema = z.object({
  viewBox: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive(),
    raw: z.string().min(1),
  }),
  sanitizedSvg: z.string().min(1),
  detectedUnits: z.array(
    z.object({
      svgPolygonId: z.string().min(1),
      label: z.string().min(1),
      elementTag: z.string().optional(),
      relativeAreaRatio: z.number().nonnegative(),
    }),
  ),
});

function deriveAssetCode(
  floorCode: string,
  buildingCode: string | null,
  svgPolygonId: string,
): string {
  const cleaned = svgPolygonId
    .replace(/^(poly|room|unit|space)[_-]?/i, '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/_/g, '-')
    .replace(/^-+|-+$/g, '');

  const normalizedFloor = floorCode.toUpperCase().replace(/[^A-Z0-9_-]+/g, '-');
  const normalizedBldg = buildingCode
    ? buildingCode.toUpperCase().replace(/[^A-Z0-9_-]+/g, '-')
    : null;

  // e.g. floorCode="GKP-L2", buildingCode="GKP", svgPolygonId="L2_R01" -> "GKP-L2-R01"
  const floorSuffix = normalizedBldg && normalizedFloor.startsWith(`${normalizedBldg}-`)
    ? normalizedFloor.slice(normalizedBldg.length + 1)
    : null;

  let candidate: string;
  if (cleaned.startsWith(normalizedFloor)) {
    candidate = cleaned;
  } else if (floorSuffix && normalizedBldg && cleaned.startsWith(`${floorSuffix}-`)) {
    candidate = `${normalizedBldg}-${cleaned}`;
  } else {
    candidate = `${normalizedFloor}-${cleaned || 'UNIT'}`;
  }

  return candidate.slice(0, 40);
}

function deriveAssetName(svgPolygonId: string, label?: string): string {
  const raw = (label && label.trim().length > 0 ? label : svgPolygonId).trim();
  const readable = raw
    .replace(/^(poly)[_-]?/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return `Ruang ${readable || svgPolygonId}`.slice(0, 160);
}

/**
 * POST /api/locations/:floorId/import-svg (admin only)
 * Non-georeferenced architectural SVG floorplan import:
 *   - Proxies uploaded SVG to apps/spatial (`POST /spatial/parse-svg`) with zero lat/lng required
 *   - Stores the sanitized SVG in MinIO S3 and updates `locations.svg_source_url` + `metadata.viewBox`
 *   - Optionally removes stale unallocated SPACE assets on this floor (`replaceUnallocated`, default `true`)
 *   - Upserts detected SVG room elements into `assets`
 */
spatialRouter.post(
  '/locations/:floorId/import-svg',
  requireAuth,
  requireRole(['admin']),
  async (c) => {
    const floorId = c.req.param('floorId');
    if (!uuidSchema.safeParse(floorId).success) {
      throw new BadRequestError('Invalid floorId UUID');
    }

    const user = c.get('user')!;
    const floor = await queryFloorMeta(floorId);
    if (!floor) {
      throw new NotFoundError('Floor location not found');
    }

    const formData = await c.req.formData();
    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      throw new BadRequestError('SVG file upload is required under form field "file"');
    }

    if (fileEntry.size === 0 || fileEntry.size > 15 * 1024 * 1024) {
      throw new BadRequestError('SVG file must be between 1 byte and 15 MB');
    }

    const svgBytes = Buffer.from(await fileEntry.arrayBuffer());
    const svgText = svgBytes.toString('utf8');
    if (!svgText.includes('<svg')) {
      throw new BadRequestError('Uploaded file does not appear to be a valid SVG document');
    }

    const replaceUnallocatedRaw = formData.get('replaceUnallocated');
    const replaceUnallocated =
      typeof replaceUnallocatedRaw === 'string'
        ? replaceUnallocatedRaw.trim().toLowerCase() !== 'false'
        : true;

    const defaultSubTypeRaw = formData.get('defaultSubType');
    const defaultBasePriceRaw = formData.get('defaultBasePriceIdr');
    const floorAreaRaw = formData.get('floorAreaSqm');

    const defaultSubType =
      typeof defaultSubTypeRaw === 'string' && defaultSubTypeRaw.trim().length > 0
        ? defaultSubTypeRaw.trim().slice(0, 64)
        : 'OFFICE';
    const defaultBasePriceIdr =
      typeof defaultBasePriceRaw === 'string' && Number.isFinite(Number(defaultBasePriceRaw))
        ? Math.max(0, Math.round(Number(defaultBasePriceRaw)))
        : 0;

    const metaFloorArea =
      typeof floor.metadata?.netLeasableAreaSqm === 'number' &&
      floor.metadata.netLeasableAreaSqm > 0
        ? floor.metadata.netLeasableAreaSqm
        : 1000;
    const targetFloorAreaSqm =
      typeof floorAreaRaw === 'string' &&
      Number.isFinite(Number(floorAreaRaw)) &&
      Number(floorAreaRaw) > 0
        ? Number(floorAreaRaw)
        : metaFloorArea;

    // 1. Proxy SVG to Python spatial microservice in non-georeferenced architectural mode
    const spatialBaseUrl = (process.env.SPATIAL_SERVICE_URL ?? 'http://localhost:8000').replace(
      /\/+$/,
      '',
    );
    const proxyForm = new FormData();
    proxyForm.append(
      'file',
      new Blob([svgBytes], { type: 'image/svg+xml' }),
      fileEntry.name || `${floor.code.toLowerCase()}.svg`,
    );
    proxyForm.append('building_code', floor.building_code ?? floor.code);
    proxyForm.append('floor_code', floor.code);

    let spatialRes: Response;
    try {
      spatialRes = await fetch(`${spatialBaseUrl}/spatial/parse-svg`, {
        method: 'POST',
        body: proxyForm,
      });
    } catch (err) {
      throw new AppError(
        502,
        'SPATIAL_SERVICE_UNAVAILABLE',
        'Could not reach Python spatial processing service',
        err instanceof Error ? err.message : undefined,
      );
    }

    if (!spatialRes.ok) {
      const errBody = await spatialRes.text();
      throw new AppError(
        spatialRes.status >= 400 && spatialRes.status < 500 ? 400 : 502,
        'SPATIAL_PARSE_FAILED',
        'Spatial SVG parser rejected the floorplan payload',
        errBody,
      );
    }

    const spatialJson = (await spatialRes.json()) as unknown;
    const parsedSvg = parsedArchitecturalSvgSchema.parse(spatialJson);

    if (parsedSvg.detectedUnits.length === 0) {
      throw new BadRequestError(
        'No valid labeled SVG room elements (<polygon>, <rect>, <path>) were detected',
      );
    }

    // 2. Store sanitized SVG in MinIO S3 storage
    const { storageKey, svgSourceUrl } = await uploadSvgToMinio({
      floorCode: floor.code,
      filename: fileEntry.name || `${floor.code.toLowerCase()}.svg`,
      content: parsedSvg.sanitizedSvg,
    });

    // 3. Clean up stale unallocated units (if replaceUnallocated) & upsert detected units
    const client = await pool.connect();
    let createdCount = 0;
    let updatedCount = 0;
    let removedCount = 0;
    let totalAreaSqm = 0;
    const upsertedAssets: SvgImportResponse['assets'] = [];

    try {
      await client.query('BEGIN');

      const mergedMetadata = {
        ...(floor.metadata ?? {}),
        viewBox: parsedSvg.viewBox,
        svgUnitCount: parsedSvg.detectedUnits.length,
      };

      await client.query(
        `UPDATE locations SET svg_source_url = $1, metadata = $2::jsonb, updated_at = NOW() WHERE id = $3`,
        [svgSourceUrl, JSON.stringify(mergedMetadata), floorId],
      );

      const incomingPolygonIds = parsedSvg.detectedUnits.map((u) => u.svgPolygonId);

      if (replaceUnallocated) {
        const deletedRes = await client.query<{ id: string }>(
          `
            DELETE FROM assets a
            WHERE a.location_id = $1
              AND a.category = 'SPACE'
              AND (a.svg_polygon_id IS NULL OR NOT (a.svg_polygon_id = ANY($2::text[])))
              AND NOT EXISTS (
                SELECT 1 FROM contract_assets ca WHERE ca.asset_id = a.id
              )
            RETURNING a.id
          `,
          [floorId, incomingPolygonIds],
        );
        removedCount = deletedRes.rowCount ?? deletedRes.rows.length;
      }

      for (const unit of parsedSvg.detectedUnits) {
        const svgPolygonId = unit.svgPolygonId;
        const estimatedAreaSqm = Math.max(
          1,
          Math.round(targetFloorAreaSqm * unit.relativeAreaRatio * 100) / 100,
        );
        const derivedCode = deriveAssetCode(floor.code, floor.building_code, svgPolygonId);
        const derivedName = deriveAssetName(svgPolygonId, unit.label);

        const existingRes = await client.query<{
          id: string;
          code: string;
          name: string;
          area_sqm: string | null;
        }>(
          `
            SELECT id, code, name, area_sqm
            FROM assets
            WHERE (location_id = $1 AND svg_polygon_id = $2)
               OR code = $3
            LIMIT 1
          `,
          [floorId, svgPolygonId, derivedCode],
        );

        const existing = existingRes.rows[0];
        if (existing) {
          const areaToStore =
            existing.area_sqm !== null ? Number(existing.area_sqm) : estimatedAreaSqm;
          await client.query(
            `
              UPDATE assets
              SET
                location_id = $1,
                svg_polygon_id = $2,
                area_sqm = $3,
                updated_at = NOW()
              WHERE id = $4
            `,
            [floorId, svgPolygonId, areaToStore.toFixed(2), existing.id],
          );
          updatedCount += 1;
          totalAreaSqm += areaToStore;
          upsertedAssets.push({
            id: existing.id,
            code: existing.code,
            name: existing.name,
            svgPolygonId,
            areaSqm: areaToStore,
            relativeAreaRatio: unit.relativeAreaRatio,
            action: 'updated',
          });
        } else {
          const insertedRes = await client.query<{ id: string; code: string; name: string }>(
            `
              INSERT INTO assets (
                location_id,
                code,
                name,
                category,
                sub_type,
                status,
                area_sqm,
                base_price_idr,
                svg_polygon_id,
                geom,
                specs
              )
              VALUES (
                $1,
                $2,
                $3,
                'SPACE',
                $4,
                'AVAILABLE',
                $5,
                $6,
                $7,
                NULL,
                $8::jsonb
              )
              RETURNING id, code, name
            `,
            [
              floorId,
              derivedCode,
              derivedName,
              defaultSubType,
              estimatedAreaSqm.toFixed(2),
              defaultBasePriceIdr,
              svgPolygonId,
              JSON.stringify({
                importedFromSvg: true,
                svgElementTag: unit.elementTag ?? 'polygon',
                relativeAreaRatio: unit.relativeAreaRatio,
              }),
            ],
          );

          const inserted = insertedRes.rows[0]!;
          createdCount += 1;
          totalAreaSqm += estimatedAreaSqm;
          upsertedAssets.push({
            id: inserted.id,
            code: inserted.code,
            name: inserted.name,
            svgPolygonId,
            areaSqm: estimatedAreaSqm,
            relativeAreaRatio: unit.relativeAreaRatio,
            action: 'created',
          });
        }
      }

      await client.query(
        `
          INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
          VALUES ('LOCATION', $1, 'SVG_FLOORPLAN_IMPORTED', $2, $3::jsonb)
        `,
        [
          floorId,
          user.id,
          JSON.stringify({
            floorCode: floor.code,
            svgSourceUrl,
            storageKey,
            replaceUnallocated,
            importedCount: upsertedAssets.length,
            createdCount,
            updatedCount,
            removedCount,
          }),
        ],
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const result: SvgImportResponse = {
      floorId: floor.id,
      floorCode: floor.code,
      svgSourceUrl,
      storageKey,
      viewBox: parsedSvg.viewBox,
      importedCount: upsertedAssets.length,
      createdCount,
      updatedCount,
      removedCount,
      totalAreaSqm: Math.round(totalAreaSqm * 100) / 100,
      assets: upsertedAssets,
    };

    return c.json(result, 200);
  },
);
