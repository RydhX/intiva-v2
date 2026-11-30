import {
  type AssetActivityItem,
  type AssetCategory,
  type AssetDetailResponse,
  type AssetListItem,
  type GeoBbox,
  type GeoJsonPolygon,
  assetListQuerySchema,
  createAssetActivityBodySchema,
  createAssetSchema,
  equipmentSpecsSchema,
  facilitySpecsSchema,
  spaceSpecsSchema,
  updateAssetSchema,
  uuidSchema,
} from '@intiva/shared';
import { Hono } from 'hono';
import { pool } from '../db/index.js';
import { BadRequestError, NotFoundError } from '../lib/errors.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';

export const assetsRouter = new Hono<{ Variables: AuthVariables }>();

function validateSpecsByCategory(
  category: AssetCategory,
  specs: Record<string, unknown>,
): Record<string, unknown> {
  if (category === 'SPACE') return spaceSpecsSchema.parse(specs);
  if (category === 'FACILITY') return facilitySpecsSchema.parse(specs);
  return equipmentSpecsSchema.parse(specs);
}

interface AssetQueryRow {
  id: string;
  location_id: string;
  location_code: string;
  location_name: string;
  location_type: 'SITE' | 'BUILDING' | 'FLOOR' | 'ZONE';
  building_id: string | null;
  building_code: string | null;
  building_name: string | null;
  code: string;
  name: string;
  category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
  sub_type: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
  display_status: 'AVAILABLE' | 'OCCUPIED' | 'EXPIRING_SOON' | 'MAINTENANCE' | 'RETIRED' | 'INACTIVE';
  area_sqm: number | null;
  base_price_idr: string | number;
  svg_polygon_id: string | null;
  has_geometry: boolean;
  specs: Record<string, unknown>;
  tenant_id: string | null;
  tenant_name: string | null;
  contract_number: string | null;
  contract_end_date: string | null;
  days_until_expiry: number | null;
  created_at: Date;
  updated_at: Date;
}

function mapAssetRow(
  row: AssetQueryRow,
  userRole: string,
  userTenantId: string | null,
): AssetListItem {
  const canSeeTenant =
    userRole !== 'client' || (userTenantId !== null && row.tenant_id === userTenantId);

  return {
    id: row.id,
    locationId: row.location_id,
    locationCode: row.location_code,
    locationName: row.location_name,
    locationType: row.location_type,
    buildingId: row.building_id,
    buildingCode: row.building_code,
    buildingName: row.building_name,
    code: row.code,
    name: row.name,
    category: row.category,
    subType: row.sub_type,
    status: row.status,
    displayStatus: row.display_status,
    areaSqm: row.area_sqm !== null ? Number(row.area_sqm) : null,
    basePriceIdr: Number(row.base_price_idr),
    svgPolygonId: row.svg_polygon_id,
    hasGeometry: row.has_geometry,
    specs: row.specs ?? {},
    tenantName: canSeeTenant ? row.tenant_name : null,
    contractNumber: canSeeTenant ? row.contract_number : null,
    contractEndDate: canSeeTenant ? row.contract_end_date : null,
    daysUntilExpiry: canSeeTenant ? row.days_until_expiry : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * GET /api/assets
 * Filterable high-density polymorphic asset directory (SPACE, FACILITY, EQUIPMENT).
 */
assetsRouter.get('/', requireAuth, async (c) => {
  const query = assetListQuerySchema.parse({
    buildingId: c.req.query('buildingId') || undefined,
    floorId: c.req.query('floorId') || undefined,
    locationId: c.req.query('locationId') || undefined,
    category: c.req.query('category') || undefined,
    status: c.req.query('status') || undefined,
    search: c.req.query('search') || undefined,
    page: c.req.query('page') || undefined,
    pageSize: c.req.query('pageSize') || undefined,
  });

  const user = c.get('user')!;
  const conditions: string[] = [];
  const params: unknown[] = [];

  const pushParam = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (query.buildingId) {
    const p = pushParam(query.buildingId);
    conditions.push(`(l.id = ${p} OR l.parent_id = ${p} OR p.parent_id = ${p})`);
  }

  const targetLocationId = query.floorId ?? query.locationId;
  if (targetLocationId) {
    const p = pushParam(targetLocationId);
    conditions.push(`a.location_id = ${p}`);
  }

  if (query.category) {
    const p = pushParam(query.category);
    conditions.push(`a.category = ${p}`);
  }

  if (query.status) {
    if (query.status === 'EXPIRING_SOON') {
      conditions.push(
        `a.status = 'OCCUPIED' AND tc.id IS NOT NULL AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30`,
      );
    } else if (query.status === 'INACTIVE') {
      conditions.push(`a.status = 'RETIRED'`);
    } else {
      const p = pushParam(query.status);
      conditions.push(`a.status = ${p}`);
    }
  }

  if (query.search) {
    const p = pushParam(`%${query.search}%`);
    conditions.push(
      `(a.code ILIKE ${p} OR a.name ILIKE ${p} OR COALESCE(a.sub_type, '') ILIKE ${p} OR COALESCE(t.name, '') ILIKE ${p})`,
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const baseFrom = `
    FROM assets a
    INNER JOIN locations l ON l.id = a.location_id
    LEFT JOIN locations p ON p.id = l.parent_id
    LEFT JOIN contract_assets ca
      ON ca.asset_id = a.id AND ca.is_active_allocation = TRUE
    LEFT JOIN tenant_contracts tc
      ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
    LEFT JOIN tenants t
      ON t.id = tc.tenant_id
    ${whereClause}
  `;

  const offset = (query.page - 1) * query.pageSize;
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const [listRes, summaryRes] = await Promise.all([
    pool.query<AssetQueryRow>(
      `
        SELECT
          a.id,
          a.location_id,
          l.code AS location_code,
          l.name AS location_name,
          l.type AS location_type,
          CASE WHEN l.type = 'BUILDING' THEN l.id WHEN p.type = 'BUILDING' THEN p.id ELSE NULL END AS building_id,
          CASE WHEN l.type = 'BUILDING' THEN l.code WHEN p.type = 'BUILDING' THEN p.code ELSE NULL END AS building_code,
          CASE WHEN l.type = 'BUILDING' THEN l.name WHEN p.type = 'BUILDING' THEN p.name ELSE NULL END AS building_name,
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
          (a.geom IS NOT NULL OR a.svg_polygon_id IS NOT NULL) AS has_geometry,
          a.specs,
          t.id AS tenant_id,
          t.name AS tenant_name,
          tc.contract_number,
          tc.end_date::text AS contract_end_date,
          CASE
            WHEN tc.end_date IS NOT NULL THEN (tc.end_date - CURRENT_DATE)::int
            ELSE NULL
          END AS days_until_expiry,
          a.created_at,
          a.updated_at
        ${baseFrom}
        ORDER BY a.category ASC, a.code ASC
        LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      [...params, query.pageSize, offset],
    ),
    pool.query<{
      total: number;
      available: number;
      occupied: number;
      expiring_soon: number;
      maintenance: number;
      retired: number;
      total_area_sqm: number;
    }>(
      `
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE a.status = 'AVAILABLE')::int AS available,
          COUNT(*) FILTER (WHERE a.status = 'OCCUPIED')::int AS occupied,
          COUNT(*) FILTER (
            WHERE a.status = 'OCCUPIED'
              AND tc.id IS NOT NULL
              AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
          )::int AS expiring_soon,
          COUNT(*) FILTER (WHERE a.status = 'MAINTENANCE')::int AS maintenance,
          COUNT(*) FILTER (WHERE a.status = 'RETIRED')::int AS retired,
          COALESCE(SUM(a.area_sqm), 0)::float8 AS total_area_sqm
        ${baseFrom}
      `,
      params,
    ),
  ]);

  const summary = summaryRes.rows[0] ?? {
    total: 0,
    available: 0,
    occupied: 0,
    expiring_soon: 0,
    maintenance: 0,
    retired: 0,
    total_area_sqm: 0,
  };

  return c.json(
    {
      items: listRes.rows.map((r) => mapAssetRow(r, user.role, user.tenantId)),
      total: summary.total,
      page: query.page,
      pageSize: query.pageSize,
      summary: {
        total: summary.total,
        available: summary.available,
        occupied: summary.occupied,
        expiringSoon: summary.expiring_soon,
        maintenance: summary.maintenance,
        retired: summary.retired,
        totalAreaSqm: Math.round(summary.total_area_sqm * 100) / 100,
      },
    },
    200,
  );
});

async function fetchAssetDetail(
  assetId: string,
  userRole: string,
  userTenantId: string | null,
): Promise<AssetDetailResponse | null> {
  interface AssetDetailRow extends AssetQueryRow {
    geom: GeoJsonPolygon | null;
    min_lng: number | null;
    min_lat: number | null;
    max_lng: number | null;
    max_lat: number | null;
    contract_id: string | null;
    contract_start_date: string | null;
    contract_scheme: string | null;
    agreed_price_idr: string | number | null;
    pic_name: string | null;
    pic_phone: string | null;
  }

  const [assetRes, activitiesRes] = await Promise.all([
    pool.query<AssetDetailRow>(
      `
        SELECT
          a.id,
          a.location_id,
          l.code AS location_code,
          l.name AS location_name,
          l.type AS location_type,
          CASE WHEN l.type = 'BUILDING' THEN l.id WHEN p.type = 'BUILDING' THEN p.id ELSE NULL END AS building_id,
          CASE WHEN l.type = 'BUILDING' THEN l.code WHEN p.type = 'BUILDING' THEN p.code ELSE NULL END AS building_code,
          CASE WHEN l.type = 'BUILDING' THEN l.name WHEN p.type = 'BUILDING' THEN p.name ELSE NULL END AS building_name,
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
          (a.geom IS NOT NULL OR a.svg_polygon_id IS NOT NULL) AS has_geometry,
          CASE WHEN a.geom IS NOT NULL THEN ST_AsGeoJSON(a.geom)::json ELSE NULL END AS geom,
          CASE WHEN a.geom IS NOT NULL THEN ST_XMin(a.geom)::float8 ELSE NULL END AS min_lng,
          CASE WHEN a.geom IS NOT NULL THEN ST_YMin(a.geom)::float8 ELSE NULL END AS min_lat,
          CASE WHEN a.geom IS NOT NULL THEN ST_XMax(a.geom)::float8 ELSE NULL END AS max_lng,
          CASE WHEN a.geom IS NOT NULL THEN ST_YMax(a.geom)::float8 ELSE NULL END AS max_lat,
          a.specs,
          t.id AS tenant_id,
          t.name AS tenant_name,
          t.pic_name,
          t.pic_phone,
          tc.id AS contract_id,
          tc.contract_number,
          tc.start_date::text AS contract_start_date,
          tc.end_date::text AS contract_end_date,
          tc.scheme::text AS contract_scheme,
          ca.agreed_price_idr,
          CASE
            WHEN tc.end_date IS NOT NULL THEN (tc.end_date - CURRENT_DATE)::int
            ELSE NULL
          END AS days_until_expiry,
          a.created_at,
          a.updated_at
        FROM assets a
        INNER JOIN locations l ON l.id = a.location_id
        LEFT JOIN locations p ON p.id = l.parent_id
        LEFT JOIN contract_assets ca
          ON ca.asset_id = a.id AND ca.is_active_allocation = TRUE
        LEFT JOIN tenant_contracts tc
          ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
        LEFT JOIN tenants t
          ON t.id = tc.tenant_id
        WHERE a.id = $1
        LIMIT 1
      `,
      [assetId],
    ),
    pool.query<{
      id: string;
      asset_id: string;
      activity_type: string;
      description: string;
      performed_by: string | null;
      performed_by_name: string | null;
      performed_at: Date;
      metadata: Record<string, unknown>;
    }>(
      `
        SELECT
          aa.id,
          aa.asset_id,
          aa.activity_type,
          aa.description,
          aa.performed_by,
          u.full_name AS performed_by_name,
          aa.performed_at,
          aa.metadata
        FROM asset_activities aa
        LEFT JOIN users u ON u.id = aa.performed_by
        WHERE aa.asset_id = $1
        ORDER BY aa.performed_at DESC
        LIMIT 50
      `,
      [assetId],
    ),
  ]);

  const row = assetRes.rows[0];
  if (!row) return null;

  const base = mapAssetRow(row, userRole, userTenantId);
  const canSeeTenant =
    userRole !== 'client' || (userTenantId !== null && row.tenant_id === userTenantId);

  const bbox: GeoBbox | null =
    row.min_lng !== null &&
    row.min_lat !== null &&
    row.max_lng !== null &&
    row.max_lat !== null
      ? [row.min_lng, row.min_lat, row.max_lng, row.max_lat]
      : null;

  const activeContract =
    canSeeTenant &&
    row.contract_id &&
    row.contract_number &&
    row.tenant_id &&
    row.tenant_name &&
    row.contract_start_date &&
    row.contract_end_date &&
    row.days_until_expiry !== null
      ? {
          contractId: row.contract_id,
          contractNumber: row.contract_number,
          tenantId: row.tenant_id,
          tenantName: row.tenant_name,
          picName: row.pic_name,
          picPhone: row.pic_phone,
          startDate: row.contract_start_date,
          endDate: row.contract_end_date,
          daysUntilExpiry: row.days_until_expiry,
          agreedPriceIdr: Number(row.agreed_price_idr ?? 0),
          scheme: row.contract_scheme ?? 'LUNAS',
        }
      : null;

  const activities: AssetActivityItem[] = activitiesRes.rows.map((act) => ({
    id: act.id,
    assetId: act.asset_id,
    activityType: act.activity_type,
    description: act.description,
    performedBy: act.performed_by,
    performedByName: act.performed_by_name,
    performedAt: act.performed_at.toISOString(),
    metadata: act.metadata ?? {},
  }));

  return {
    ...base,
    geom: row.geom,
    bbox,
    activeContract,
    activities,
  };
}

/**
 * GET /api/assets/:id
 * Returns full polymorphic asset detail, active contract summary, PostGIS geometry,
 * and `asset_activities` history.
 */
assetsRouter.get('/:id', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid asset ID UUID');
  }

  const user = c.get('user')!;
  const detail = await fetchAssetDetail(id, user.role, user.tenantId);
  if (!detail) {
    throw new NotFoundError('Asset not found');
  }

  return c.json({ asset: detail }, 200);
});

/**
 * POST /api/assets
 * Creates a new SPACE, FACILITY, or EQUIPMENT asset with typed `specs` JSONB.
 */
assetsRouter.post('/', requireAuth, requireRole(['admin', 'internal']), async (c) => {
  const body = await c.req.json();
  const parsed = createAssetSchema.parse(body);
  const validatedSpecs = validateSpecsByCategory(parsed.category, parsed.specs);
  const user = c.get('user')!;

  const locCheck = await pool.query<{ id: string }>(
    `SELECT id FROM locations WHERE id = $1 LIMIT 1`,
    [parsed.locationId],
  );
  if (locCheck.rows.length === 0) {
    throw new BadRequestError('Referenced locationId does not exist');
  }

  const client = await pool.connect();
  let createdId: string;
  try {
    await client.query('BEGIN');

    const insertRes = await client.query<{ id: string }>(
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
          $4,
          $5,
          $6,
          $7,
          $8,
          $9,
          CASE WHEN $10::text IS NOT NULL THEN ST_SetSRID(ST_GeomFromGeoJSON($10::text), 4326) ELSE NULL END,
          $11::jsonb
        )
        RETURNING id
      `,
      [
        parsed.locationId,
        parsed.code,
        parsed.name,
        parsed.category,
        parsed.subType ?? null,
        parsed.status,
        parsed.areaSqm !== null && parsed.areaSqm !== undefined
          ? parsed.areaSqm.toFixed(2)
          : null,
        parsed.basePriceIdr,
        parsed.svgPolygonId ?? null,
        parsed.geom ? JSON.stringify(parsed.geom) : null,
        JSON.stringify(validatedSpecs),
      ],
    );

    createdId = insertRes.rows[0]!.id;

    await client.query(
      `
        INSERT INTO asset_activities (asset_id, activity_type, description, performed_by, metadata)
        VALUES ($1, 'STATUS_CHANGE', $2, $3, $4::jsonb)
      `,
      [
        createdId,
        `Asset registered with initial status ${parsed.status}`,
        user.id,
        JSON.stringify({ category: parsed.category, code: parsed.code, status: parsed.status }),
      ],
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('ASSET', $1, 'CREATED', $2, $3::jsonb)
      `,
      [
        createdId,
        user.id,
        JSON.stringify({ code: parsed.code, category: parsed.category, status: parsed.status }),
      ],
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const detail = await fetchAssetDetail(createdId, user.role, user.tenantId);
  return c.json({ asset: detail }, 201);
});

/**
 * PATCH /api/assets/:id
 * Updates an asset's attributes, status, specs, or geometry and records activity/audit trails.
 */
assetsRouter.patch('/:id', requireAuth, requireRole(['admin', 'internal']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid asset ID UUID');
  }

  const body = await c.req.json();
  const parsed = updateAssetSchema.parse(body);
  const user = c.get('user')!;

  const existingRes = await pool.query<{
    id: string;
    code: string;
    category: AssetCategory;
    status: string;
    specs: Record<string, unknown>;
  }>(`SELECT id, code, category, status, specs FROM assets WHERE id = $1 LIMIT 1`, [id]);

  const existing = existingRes.rows[0];
  if (!existing) {
    throw new NotFoundError('Asset not found');
  }

  const targetCategory = parsed.category ?? existing.category;
  const validatedSpecs =
    parsed.specs !== undefined
      ? validateSpecsByCategory(targetCategory, parsed.specs)
      : undefined;

  if (parsed.locationId) {
    const locCheck = await pool.query<{ id: string }>(
      `SELECT id FROM locations WHERE id = $1 LIMIT 1`,
      [parsed.locationId],
    );
    if (locCheck.rows.length === 0) {
      throw new BadRequestError('Referenced locationId does not exist');
    }
  }

  const setClauses: string[] = [];
  const params: unknown[] = [];
  const pushParam = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (parsed.locationId !== undefined) setClauses.push(`location_id = ${pushParam(parsed.locationId)}`);
  if (parsed.code !== undefined) setClauses.push(`code = ${pushParam(parsed.code)}`);
  if (parsed.name !== undefined) setClauses.push(`name = ${pushParam(parsed.name)}`);
  if (parsed.category !== undefined) setClauses.push(`category = ${pushParam(parsed.category)}`);
  if (parsed.subType !== undefined) setClauses.push(`sub_type = ${pushParam(parsed.subType)}`);
  if (parsed.status !== undefined) setClauses.push(`status = ${pushParam(parsed.status)}`);
  if (parsed.areaSqm !== undefined) {
    setClauses.push(
      `area_sqm = ${pushParam(parsed.areaSqm !== null ? parsed.areaSqm.toFixed(2) : null)}`,
    );
  }
  if (parsed.basePriceIdr !== undefined) {
    setClauses.push(`base_price_idr = ${pushParam(parsed.basePriceIdr)}`);
  }
  if (parsed.svgPolygonId !== undefined) {
    setClauses.push(`svg_polygon_id = ${pushParam(parsed.svgPolygonId)}`);
  }
  if (parsed.geom !== undefined) {
    if (parsed.geom === null) {
      setClauses.push(`geom = NULL`);
    } else {
      const p = pushParam(JSON.stringify(parsed.geom));
      setClauses.push(`geom = ST_SetSRID(ST_GeomFromGeoJSON(${p}), 4326)`);
    }
  }
  if (validatedSpecs !== undefined) {
    setClauses.push(`specs = ${pushParam(JSON.stringify(validatedSpecs))}::jsonb`);
  }

  if (setClauses.length === 0) {
    const detail = await fetchAssetDetail(id, user.role, user.tenantId);
    return c.json({ asset: detail }, 200);
  }

  setClauses.push(`updated_at = NOW()`);
  const idParam = pushParam(id);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`UPDATE assets SET ${setClauses.join(', ')} WHERE id = ${idParam}`, params);

    if (parsed.status !== undefined && parsed.status !== existing.status) {
      const note = parsed.activityNote?.trim();
      const desc = note
        ? `Status changed from ${existing.status} to ${parsed.status} — ${note}`
        : `Status changed from ${existing.status} to ${parsed.status}`;

      await client.query(
        `
          INSERT INTO asset_activities (asset_id, activity_type, description, performed_by, metadata)
          VALUES ($1, 'STATUS_CHANGE', $2, $3, $4::jsonb)
        `,
        [
          id,
          desc,
          user.id,
          JSON.stringify({ previousStatus: existing.status, newStatus: parsed.status }),
        ],
      );
    }

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('ASSET', $1, 'UPDATED', $2, $3::jsonb)
      `,
      [
        id,
        user.id,
        JSON.stringify({
          code: parsed.code ?? existing.code,
          updatedFields: Object.keys(parsed).filter((k) => k !== 'activityNote'),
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

  const detail = await fetchAssetDetail(id, user.role, user.tenantId);
  return c.json({ asset: detail }, 200);
});

/**
 * POST /api/assets/:id/activities
 * Appends a handover, maintenance, inspection, or status-change log entry to `asset_activities`.
 */
assetsRouter.post(
  '/:id/activities',
  requireAuth,
  requireRole(['admin', 'internal']),
  async (c) => {
    const id = c.req.param('id');
    if (!uuidSchema.safeParse(id).success) {
      throw new BadRequestError('Invalid asset ID UUID');
    }

    const body = await c.req.json();
    const parsed = createAssetActivityBodySchema.parse(body);
    const user = c.get('user')!;

    const exists = await pool.query<{ id: string }>(
      `SELECT id FROM assets WHERE id = $1 LIMIT 1`,
      [id],
    );
    if (exists.rows.length === 0) {
      throw new NotFoundError('Asset not found');
    }

    const res = await pool.query<{
      id: string;
      asset_id: string;
      activity_type: string;
      description: string;
      performed_by: string | null;
      performed_at: Date;
      metadata: Record<string, unknown>;
    }>(
      `
        INSERT INTO asset_activities (asset_id, activity_type, description, performed_by, metadata)
        VALUES ($1, $2, $3, $4, $5::jsonb)
        RETURNING id, asset_id, activity_type, description, performed_by, performed_at, metadata
      `,
      [
        id,
        parsed.activityType,
        parsed.description,
        user.id,
        JSON.stringify(parsed.metadata ?? {}),
      ],
    );

    const row = res.rows[0]!;
    const activity: AssetActivityItem = {
      id: row.id,
      assetId: row.asset_id,
      activityType: row.activity_type,
      description: row.description,
      performedBy: row.performed_by,
      performedByName: user.fullName,
      performedAt: row.performed_at.toISOString(),
      metadata: row.metadata ?? {},
    };

    return c.json({ activity }, 201);
  },
);
