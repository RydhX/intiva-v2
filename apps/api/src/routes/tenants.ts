import {
  type TenantContractSummary,
  type TenantDetailResponse,
  type TenantLeasedAssetItem,
  type TenantListItem,
  createTenantSchema,
  tenantListQuerySchema,
  updateTenantSchema,
  uuidSchema,
} from '@intiva/shared';
import { Hono } from 'hono';
import { pool } from '../db/index.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';

export const tenantsRouter = new Hono<{ Variables: AuthVariables }>();

interface TenantSummaryRow {
  id: string;
  name: string;
  legal_entity_type: string | null;
  pic_name: string;
  pic_email: string;
  pic_phone: string;
  npwp: string | null;
  address: string | null;
  active_contract_count: number;
  total_contract_count: number;
  leased_asset_count: number;
  total_leased_area_sqm: number;
  total_active_contract_value_idr: string | number;
  created_at: Date;
  updated_at: Date;
}

function mapTenantSummary(row: TenantSummaryRow): TenantListItem {
  return {
    id: row.id,
    name: row.name,
    legalEntityType: row.legal_entity_type,
    picName: row.pic_name,
    picEmail: row.pic_email,
    picPhone: row.pic_phone,
    npwp: row.npwp,
    address: row.address,
    activeContractCount: Number(row.active_contract_count),
    totalContractCount: Number(row.total_contract_count),
    leasedAssetCount: Number(row.leased_asset_count),
    totalLeasedAreaSqm: Math.round(Number(row.total_leased_area_sqm) * 100) / 100,
    totalActiveContractValueIdr: Number(row.total_active_contract_value_idr),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const TENANT_AGG_SELECT = `
  SELECT
    t.id,
    t.name,
    t.legal_entity_type,
    t.pic_name,
    t.pic_email,
    t.pic_phone,
    t.npwp,
    t.address,
    COALESCE(cs.active_contract_count, 0)::int AS active_contract_count,
    COALESCE(cs.total_contract_count, 0)::int AS total_contract_count,
    COALESCE(ls.leased_asset_count, 0)::int AS leased_asset_count,
    COALESCE(ls.total_leased_area_sqm, 0)::float8 AS total_leased_area_sqm,
    COALESCE(cs.total_active_contract_value_idr, 0)::bigint AS total_active_contract_value_idr,
    t.created_at,
    t.updated_at
  FROM tenants t
  LEFT JOIN (
    SELECT
      tc.tenant_id,
      COUNT(*)::int AS total_contract_count,
      COUNT(*) FILTER (WHERE tc.status = 'ACTIVE')::int AS active_contract_count,
      COALESCE(SUM(tc.total_value_idr) FILTER (WHERE tc.status = 'ACTIVE'), 0)::bigint AS total_active_contract_value_idr
    FROM tenant_contracts tc
    GROUP BY tc.tenant_id
  ) cs ON cs.tenant_id = t.id
  LEFT JOIN (
    SELECT
      tc.tenant_id,
      COUNT(DISTINCT ca.asset_id)::int AS leased_asset_count,
      COALESCE(SUM(a.area_sqm), 0)::float8 AS total_leased_area_sqm
    FROM tenant_contracts tc
    INNER JOIN contract_assets ca
      ON ca.contract_id = tc.id AND ca.is_active_allocation = TRUE
    INNER JOIN assets a ON a.id = ca.asset_id
    WHERE tc.status = 'ACTIVE'
    GROUP BY tc.tenant_id
  ) ls ON ls.tenant_id = t.id
`;

async function fetchTenantDetail(tenantId: string): Promise<TenantDetailResponse | null> {
  const [tenantRes, contractsRes, leasedAssetsRes] = await Promise.all([
    pool.query<TenantSummaryRow>(`${TENANT_AGG_SELECT} WHERE t.id = $1 LIMIT 1`, [tenantId]),
    pool.query<{
      id: string;
      contract_number: string;
      start_date: string;
      end_date: string;
      days_until_expiry: number;
      total_value_idr: string | number;
      scheme: 'LUNAS' | 'TERMIN' | 'DP';
      installment_count: number;
      dp_percentage: string | number;
      status: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED';
      asset_count: number;
      total_area_sqm: number;
      asset_codes: string[] | null;
    }>(
      `
        SELECT
          tc.id,
          tc.contract_number,
          tc.start_date::text AS start_date,
          tc.end_date::text AS end_date,
          (tc.end_date - CURRENT_DATE)::int AS days_until_expiry,
          tc.total_value_idr,
          tc.scheme,
          tc.installment_count,
          tc.dp_percentage,
          tc.status,
          COUNT(ca.asset_id)::int AS asset_count,
          COALESCE(SUM(a.area_sqm), 0)::float8 AS total_area_sqm,
          ARRAY_REMOVE(ARRAY_AGG(a.code ORDER BY a.code), NULL) AS asset_codes
        FROM tenant_contracts tc
        LEFT JOIN contract_assets ca ON ca.contract_id = tc.id
        LEFT JOIN assets a ON a.id = ca.asset_id
        WHERE tc.tenant_id = $1
        GROUP BY tc.id
        ORDER BY
          CASE tc.status WHEN 'ACTIVE' THEN 0 WHEN 'DRAFT' THEN 1 WHEN 'COMPLETED' THEN 2 ELSE 3 END,
          tc.end_date ASC
      `,
      [tenantId],
    ),
    pool.query<{
      asset_id: string;
      code: string;
      name: string;
      category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
      sub_type: string | null;
      status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
      area_sqm: number | null;
      location_code: string;
      location_name: string;
      building_code: string | null;
      building_name: string | null;
      contract_id: string;
      contract_number: string;
      contract_end_date: string;
      agreed_price_idr: string | number;
    }>(
      `
        SELECT
          a.id AS asset_id,
          a.code,
          a.name,
          a.category,
          a.sub_type,
          a.status,
          a.area_sqm::float8 AS area_sqm,
          l.code AS location_code,
          l.name AS location_name,
          CASE WHEN l.type = 'BUILDING' THEN l.code WHEN p.type = 'BUILDING' THEN p.code ELSE NULL END AS building_code,
          CASE WHEN l.type = 'BUILDING' THEN l.name WHEN p.type = 'BUILDING' THEN p.name ELSE NULL END AS building_name,
          tc.id AS contract_id,
          tc.contract_number,
          tc.end_date::text AS contract_end_date,
          ca.agreed_price_idr
        FROM contract_assets ca
        INNER JOIN tenant_contracts tc
          ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
        INNER JOIN assets a ON a.id = ca.asset_id
        INNER JOIN locations l ON l.id = a.location_id
        LEFT JOIN locations p ON p.id = l.parent_id
        WHERE tc.tenant_id = $1 AND ca.is_active_allocation = TRUE
        ORDER BY a.code ASC
      `,
      [tenantId],
    ),
  ]);

  const tenantRow = tenantRes.rows[0];
  if (!tenantRow) return null;

  const base = mapTenantSummary(tenantRow);

  const contracts: TenantContractSummary[] = contractsRes.rows.map((c) => ({
    id: c.id,
    contractNumber: c.contract_number,
    startDate: c.start_date,
    endDate: c.end_date,
    daysUntilExpiry: c.days_until_expiry,
    isExpiringSoon:
      c.status === 'ACTIVE' && c.days_until_expiry >= 0 && c.days_until_expiry <= 30,
    totalValueIdr: Number(c.total_value_idr),
    scheme: c.scheme,
    installmentCount: c.installment_count,
    dpPercentage: Number(c.dp_percentage),
    status: c.status,
    assetCount: c.asset_count,
    totalAreaSqm: Math.round(Number(c.total_area_sqm) * 100) / 100,
    assetCodes: c.asset_codes ?? [],
  }));

  const leasedAssets: TenantLeasedAssetItem[] = leasedAssetsRes.rows.map((a) => ({
    assetId: a.asset_id,
    code: a.code,
    name: a.name,
    category: a.category,
    subType: a.sub_type,
    status: a.status,
    areaSqm: a.area_sqm !== null ? Number(a.area_sqm) : null,
    locationCode: a.location_code,
    locationName: a.location_name,
    buildingCode: a.building_code,
    buildingName: a.building_name,
    contractId: a.contract_id,
    contractNumber: a.contract_number,
    contractEndDate: a.contract_end_date,
    agreedPriceIdr: Number(a.agreed_price_idr),
  }));

  return {
    ...base,
    contracts,
    leasedAssets,
  };
}

/**
 * GET /api/tenants
 * Searchable commercial tenant directory with live leased-space & contract metrics.
 */
tenantsRouter.get('/', requireAuth, async (c) => {
  const query = tenantListQuerySchema.parse({
    search: c.req.query('search') || undefined,
    legalEntityType: c.req.query('legalEntityType') || undefined,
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

  if (user.role === 'client') {
    if (!user.tenantId) {
      return c.json({ items: [], total: 0, page: query.page, pageSize: query.pageSize }, 200);
    }
    conditions.push(`t.id = ${pushParam(user.tenantId)}`);
  }

  if (query.legalEntityType) {
    conditions.push(`t.legal_entity_type = ${pushParam(query.legalEntityType)}`);
  }

  if (query.search) {
    const p = pushParam(`%${query.search}%`);
    conditions.push(
      `(t.name ILIKE ${p} OR t.pic_name ILIKE ${p} OR t.pic_email ILIKE ${p} OR COALESCE(t.npwp, '') ILIKE ${p})`,
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (query.page - 1) * query.pageSize;
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const [listRes, countRes] = await Promise.all([
    pool.query<TenantSummaryRow>(
      `
        ${TENANT_AGG_SELECT}
        ${whereClause}
        ORDER BY t.name ASC
        LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      [...params, query.pageSize, offset],
    ),
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM tenants t ${whereClause}`,
      params,
    ),
  ]);

  return c.json(
    {
      items: listRes.rows.map(mapTenantSummary),
      total: countRes.rows[0]?.total ?? 0,
      page: query.page,
      pageSize: query.pageSize,
    },
    200,
  );
});

/**
 * GET /api/tenants/:id
 * Returns full tenant profile, linked contracts, leased assets, and total leased area_sqm.
 */
tenantsRouter.get('/:id', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid tenant ID UUID');
  }

  const user = c.get('user')!;
  if (user.role === 'client' && user.tenantId !== id) {
    throw new ForbiddenError('You are only permitted to access your own tenant profile');
  }

  const detail = await fetchTenantDetail(id);
  if (!detail) {
    throw new NotFoundError('Tenant not found');
  }

  return c.json({ tenant: detail }, 200);
});

/**
 * POST /api/tenants
 * Creates a commercial tenant record (admin write only) and writes to audit_logs.
 */
tenantsRouter.post('/', requireAuth, requireRole(['admin']), async (c) => {
  const body = await c.req.json();
  const parsed = createTenantSchema.parse(body);
  const user = c.get('user')!;

  const client = await pool.connect();
  let createdId: string;
  try {
    await client.query('BEGIN');

    const insertRes = await client.query<{ id: string }>(
      `
        INSERT INTO tenants (
          name, legal_entity_type, pic_name, pic_email, pic_phone, npwp, address
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id
      `,
      [
        parsed.name,
        parsed.legalEntityType ?? null,
        parsed.picName,
        parsed.picEmail,
        parsed.picPhone,
        parsed.npwp ?? null,
        parsed.address ?? null,
      ],
    );

    createdId = insertRes.rows[0]!.id;

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('TENANT', $1, 'CREATED', $2, $3::jsonb)
      `,
      [
        createdId,
        user.id,
        JSON.stringify({ name: parsed.name, legalEntityType: parsed.legalEntityType ?? null }),
      ],
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const detail = await fetchTenantDetail(createdId);
  return c.json({ tenant: detail }, 201);
});

/**
 * PATCH /api/tenants/:id
 * Updates a commercial tenant record (admin write only) and writes to audit_logs.
 */
tenantsRouter.patch('/:id', requireAuth, requireRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid tenant ID UUID');
  }

  const body = await c.req.json();
  const parsed = updateTenantSchema.parse(body);
  const user = c.get('user')!;

  const existing = await pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM tenants WHERE id = $1 LIMIT 1`,
    [id],
  );
  if (existing.rows.length === 0) {
    throw new NotFoundError('Tenant not found');
  }

  const setClauses: string[] = [];
  const params: unknown[] = [];
  const pushParam = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (parsed.name !== undefined) setClauses.push(`name = ${pushParam(parsed.name)}`);
  if (parsed.legalEntityType !== undefined) {
    setClauses.push(`legal_entity_type = ${pushParam(parsed.legalEntityType)}`);
  }
  if (parsed.picName !== undefined) setClauses.push(`pic_name = ${pushParam(parsed.picName)}`);
  if (parsed.picEmail !== undefined) setClauses.push(`pic_email = ${pushParam(parsed.picEmail)}`);
  if (parsed.picPhone !== undefined) setClauses.push(`pic_phone = ${pushParam(parsed.picPhone)}`);
  if (parsed.npwp !== undefined) setClauses.push(`npwp = ${pushParam(parsed.npwp)}`);
  if (parsed.address !== undefined) setClauses.push(`address = ${pushParam(parsed.address)}`);

  if (setClauses.length === 0) {
    const detail = await fetchTenantDetail(id);
    return c.json({ tenant: detail }, 200);
  }

  setClauses.push(`updated_at = NOW()`);
  const idParam = pushParam(id);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `UPDATE tenants SET ${setClauses.join(', ')} WHERE id = ${idParam}`,
      params,
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('TENANT', $1, 'UPDATED', $2, $3::jsonb)
      `,
      [
        id,
        user.id,
        JSON.stringify({
          name: parsed.name ?? existing.rows[0]!.name,
          updatedFields: Object.keys(parsed),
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

  const detail = await fetchTenantDetail(id);
  return c.json({ tenant: detail }, 200);
});
