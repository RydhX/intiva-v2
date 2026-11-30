import {
  type ContractAssetItem,
  type ContractDetailResponse,
  type ContractInvoiceSummary,
  type ContractListItem,
  computeInstallmentSchedule,
  contractListQuerySchema,
  createContractSchema,
  terminateContractSchema,
  updateContractSchema,
  uuidSchema,
} from '@intiva/shared';
import { Hono } from 'hono';
import type { PoolClient } from 'pg';
import { pool } from '../db/index.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../lib/errors.js';
import { renderDocumentPdf } from '../lib/pdf.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';

export const contractsRouter = new Hono<{ Variables: AuthVariables }>();

interface ContractListRow {
  id: string;
  contract_number: string;
  tenant_id: string;
  tenant_name: string;
  legal_entity_type: string | null;
  start_date: string;
  end_date: string;
  days_until_expiry: number;
  total_value_idr: string | number;
  scheme: 'LUNAS' | 'TERMIN' | 'DP';
  installment_count: number;
  dp_percentage: string | number;
  utilities_included: boolean;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED';
  notes: string | null;
  asset_count: number;
  total_area_sqm: number;
  asset_codes: string[] | null;
  invoiced_total_idr: string | number;
  paid_total_idr: string | number;
  created_at: Date;
  updated_at: Date;
}

function mapContractRow(row: ContractListRow): ContractListItem {
  const days = Number(row.days_until_expiry);
  return {
    id: row.id,
    contractNumber: row.contract_number,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    legalEntityType: row.legal_entity_type,
    startDate: row.start_date,
    endDate: row.end_date,
    daysUntilExpiry: days,
    isExpiringSoon: row.status === 'ACTIVE' && days >= 0 && days <= 30,
    totalValueIdr: Number(row.total_value_idr),
    scheme: row.scheme,
    installmentCount: Number(row.installment_count),
    dpPercentage: Number(row.dp_percentage),
    utilitiesIncluded: row.utilities_included,
    status: row.status,
    notes: row.notes,
    assetCount: Number(row.asset_count),
    totalAreaSqm: Math.round(Number(row.total_area_sqm) * 100) / 100,
    assetCodes: row.asset_codes ?? [],
    invoicedTotalIdr: Number(row.invoiced_total_idr),
    paidTotalIdr: Number(row.paid_total_idr),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const CONTRACT_LIST_FROM = `
  FROM tenant_contracts tc
  INNER JOIN tenants t ON t.id = tc.tenant_id
  LEFT JOIN (
    SELECT
      ca.contract_id,
      COUNT(*)::int AS asset_count,
      COALESCE(SUM(a.area_sqm), 0)::float8 AS total_area_sqm,
      ARRAY_AGG(a.code ORDER BY a.code) AS asset_codes
    FROM contract_assets ca
    INNER JOIN assets a ON a.id = ca.asset_id
    GROUP BY ca.contract_id
  ) ca_agg ON ca_agg.contract_id = tc.id
  LEFT JOIN (
    SELECT
      i.contract_id,
      COALESCE(SUM(i.total_idr) FILTER (WHERE i.status <> 'VOID'), 0)::bigint AS invoiced_total_idr,
      COALESCE(SUM(i.paid_idr) FILTER (WHERE i.status <> 'VOID'), 0)::bigint AS paid_total_idr
    FROM invoices i
    GROUP BY i.contract_id
  ) inv_agg ON inv_agg.contract_id = tc.id
`;

const CONTRACT_LIST_SELECT = `
  SELECT
    tc.id,
    tc.contract_number,
    tc.tenant_id,
    t.name AS tenant_name,
    t.legal_entity_type,
    tc.start_date::text AS start_date,
    tc.end_date::text AS end_date,
    (tc.end_date - CURRENT_DATE)::int AS days_until_expiry,
    tc.total_value_idr,
    tc.scheme,
    tc.installment_count,
    tc.dp_percentage,
    tc.utilities_included,
    tc.status,
    tc.notes,
    COALESCE(ca_agg.asset_count, 0)::int AS asset_count,
    COALESCE(ca_agg.total_area_sqm, 0)::float8 AS total_area_sqm,
    ca_agg.asset_codes,
    COALESCE(inv_agg.invoiced_total_idr, 0)::bigint AS invoiced_total_idr,
    COALESCE(inv_agg.paid_total_idr, 0)::bigint AS paid_total_idr,
    tc.created_at,
    tc.updated_at
  ${CONTRACT_LIST_FROM}
`;

export async function fetchContractDetail(
  contractId: string,
): Promise<ContractDetailResponse | null> {
  interface ContractDetailRow extends ContractListRow {
    pic_name: string;
    pic_email: string;
    pic_phone: string;
    npwp: string | null;
    address: string | null;
  }

  const [contractRes, assetsRes, invoicesRes] = await Promise.all([
    pool.query<ContractDetailRow>(
      `
        SELECT
          tc.id,
          tc.contract_number,
          tc.tenant_id,
          t.name AS tenant_name,
          t.legal_entity_type,
          t.pic_name,
          t.pic_email,
          t.pic_phone,
          t.npwp,
          t.address,
          tc.start_date::text AS start_date,
          tc.end_date::text AS end_date,
          (tc.end_date - CURRENT_DATE)::int AS days_until_expiry,
          tc.total_value_idr,
          tc.scheme,
          tc.installment_count,
          tc.dp_percentage,
          tc.utilities_included,
          tc.status,
          tc.notes,
          COALESCE(ca_agg.asset_count, 0)::int AS asset_count,
          COALESCE(ca_agg.total_area_sqm, 0)::float8 AS total_area_sqm,
          ca_agg.asset_codes,
          COALESCE(inv_agg.invoiced_total_idr, 0)::bigint AS invoiced_total_idr,
          COALESCE(inv_agg.paid_total_idr, 0)::bigint AS paid_total_idr,
          tc.created_at,
          tc.updated_at
        ${CONTRACT_LIST_FROM}
        WHERE tc.id = $1
        LIMIT 1
      `,
      [contractId],
    ),
    pool.query<{
      asset_id: string;
      code: string;
      name: string;
      category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
      sub_type: string | null;
      status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
      area_sqm: number | null;
      location_id: string;
      location_code: string;
      location_name: string;
      building_code: string | null;
      building_name: string | null;
      agreed_price_idr: string | number;
      is_active_allocation: boolean;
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
          l.id AS location_id,
          l.code AS location_code,
          l.name AS location_name,
          CASE WHEN l.type = 'BUILDING' THEN l.code WHEN p.type = 'BUILDING' THEN p.code ELSE NULL END AS building_code,
          CASE WHEN l.type = 'BUILDING' THEN l.name WHEN p.type = 'BUILDING' THEN p.name ELSE NULL END AS building_name,
          ca.agreed_price_idr,
          ca.is_active_allocation
        FROM contract_assets ca
        INNER JOIN assets a ON a.id = ca.asset_id
        INNER JOIN locations l ON l.id = a.location_id
        LEFT JOIN locations p ON p.id = l.parent_id
        WHERE ca.contract_id = $1
        ORDER BY a.code ASC
      `,
      [contractId],
    ),
    pool.query<{
      id: string;
      invoice_number: string;
      installment_no: number;
      issue_date: string;
      due_date: string;
      total_idr: string | number;
      paid_idr: string | number;
      status: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
      effective_status: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
    }>(
      `
        SELECT
          i.id,
          i.invoice_number,
          i.installment_no,
          i.issue_date::text AS issue_date,
          i.due_date::text AS due_date,
          i.total_idr,
          i.paid_idr,
          i.status,
          CASE
            WHEN i.status IN ('ISSUED', 'PARTIAL') AND i.due_date < CURRENT_DATE THEN 'OVERDUE'
            ELSE i.status::text
          END AS effective_status
        FROM invoices i
        WHERE i.contract_id = $1
        ORDER BY i.installment_no ASC, i.issue_date ASC
      `,
      [contractId],
    ),
  ]);

  const row = contractRes.rows[0];
  if (!row) return null;

  const base = mapContractRow(row);
  const assets: ContractAssetItem[] = assetsRes.rows.map((a) => ({
    assetId: a.asset_id,
    code: a.code,
    name: a.name,
    category: a.category,
    subType: a.sub_type,
    status: a.status,
    areaSqm: a.area_sqm !== null ? Number(a.area_sqm) : null,
    locationId: a.location_id,
    locationCode: a.location_code,
    locationName: a.location_name,
    buildingCode: a.building_code,
    buildingName: a.building_name,
    agreedPriceIdr: Number(a.agreed_price_idr),
    isActiveAllocation: a.is_active_allocation,
  }));

  const invoices: ContractInvoiceSummary[] = invoicesRes.rows.map((inv) => {
    const total = Number(inv.total_idr);
    const paid = Number(inv.paid_idr);
    return {
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      installmentNo: Number(inv.installment_no),
      issueDate: inv.issue_date,
      dueDate: inv.due_date,
      totalIdr: total,
      paidIdr: paid,
      remainingIdr: Math.max(0, total - paid),
      status: inv.status,
      effectiveStatus: inv.effective_status,
    };
  });

  return {
    ...base,
    tenant: {
      id: row.tenant_id,
      name: row.tenant_name,
      legalEntityType: row.legal_entity_type,
      picName: row.pic_name,
      picEmail: row.pic_email,
      picPhone: row.pic_phone,
      npwp: row.npwp,
      address: row.address,
    },
    assets,
    invoices,
  };
}

/**
 * GET /api/contracts
 * Portfolio listing with status filters (ACTIVE, EXPIRING_SOON, DRAFT, COMPLETED, TERMINATED).
 */
contractsRouter.get('/', requireAuth, async (c) => {
  const query = contractListQuerySchema.parse({
    status: c.req.query('status') || undefined,
    tenantId: c.req.query('tenantId') || undefined,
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

  if (user.role === 'client') {
    if (!user.tenantId) {
      return c.json(
        {
          items: [],
          total: 0,
          page: query.page,
          pageSize: query.pageSize,
          summary: {
            total: 0,
            active: 0,
            expiringSoon: 0,
            draft: 0,
            completed: 0,
            terminated: 0,
            activeValueIdr: 0,
          },
        },
        200,
      );
    }
    conditions.push(`tc.tenant_id = ${pushParam(user.tenantId)}`);
  } else if (query.tenantId) {
    conditions.push(`tc.tenant_id = ${pushParam(query.tenantId)}`);
  }

  if (query.status) {
    if (query.status === 'EXPIRING_SOON') {
      conditions.push(
        `tc.status = 'ACTIVE' AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30`,
      );
    } else {
      conditions.push(`tc.status = ${pushParam(query.status)}`);
    }
  }

  if (query.search) {
    const p = pushParam(`%${query.search}%`);
    conditions.push(
      `(tc.contract_number ILIKE ${p} OR t.name ILIKE ${p} OR EXISTS (
        SELECT 1 FROM contract_assets ca2
        INNER JOIN assets a2 ON a2.id = ca2.asset_id
        WHERE ca2.contract_id = tc.id AND (a2.code ILIKE ${p} OR a2.name ILIKE ${p})
      ))`,
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (query.page - 1) * query.pageSize;
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  // Summary counts scoped by tenant only (so filter pills always show live portfolio totals)
  const summaryConditions: string[] = [];
  const summaryParams: unknown[] = [];
  if (user.role === 'client' && user.tenantId) {
    summaryParams.push(user.tenantId);
    summaryConditions.push(`tc.tenant_id = $1`);
  } else if (query.tenantId) {
    summaryParams.push(query.tenantId);
    summaryConditions.push(`tc.tenant_id = $1`);
  }
  const summaryWhere =
    summaryConditions.length > 0 ? `WHERE ${summaryConditions.join(' AND ')}` : '';

  const [listRes, filteredCountRes, summaryRes] = await Promise.all([
    pool.query<ContractListRow>(
      `
        ${CONTRACT_LIST_SELECT}
        ${whereClause}
        ORDER BY
          CASE tc.status WHEN 'ACTIVE' THEN 0 WHEN 'DRAFT' THEN 1 WHEN 'COMPLETED' THEN 2 ELSE 3 END,
          tc.end_date ASC,
          tc.created_at DESC
        LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      [...params, query.pageSize, offset],
    ),
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total ${CONTRACT_LIST_FROM} ${whereClause}`,
      params,
    ),
    pool.query<{
      total: number;
      active: number;
      expiring_soon: number;
      draft: number;
      completed: number;
      terminated: number;
      active_value_idr: string | number;
    }>(
      `
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE tc.status = 'ACTIVE')::int AS active,
          COUNT(*) FILTER (
            WHERE tc.status = 'ACTIVE' AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
          )::int AS expiring_soon,
          COUNT(*) FILTER (WHERE tc.status = 'DRAFT')::int AS draft,
          COUNT(*) FILTER (WHERE tc.status = 'COMPLETED')::int AS completed,
          COUNT(*) FILTER (WHERE tc.status = 'TERMINATED')::int AS terminated,
          COALESCE(SUM(tc.total_value_idr) FILTER (WHERE tc.status = 'ACTIVE'), 0)::bigint AS active_value_idr
        FROM tenant_contracts tc
        ${summaryWhere}
      `,
      summaryParams,
    ),
  ]);

  const s = summaryRes.rows[0] ?? {
    total: 0,
    active: 0,
    expiring_soon: 0,
    draft: 0,
    completed: 0,
    terminated: 0,
    active_value_idr: 0,
  };

  return c.json(
    {
      items: listRes.rows.map(mapContractRow),
      total: filteredCountRes.rows[0]?.total ?? 0,
      page: query.page,
      pageSize: query.pageSize,
      summary: {
        total: s.total,
        active: s.active,
        expiringSoon: s.expiring_soon,
        draft: s.draft,
        completed: s.completed,
        terminated: s.terminated,
        activeValueIdr: Number(s.active_value_idr),
      },
    },
    200,
  );
});

/**
 * GET /api/contracts/:id
 */
contractsRouter.get('/:id', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid contract ID UUID');
  }

  const user = c.get('user')!;
  const detail = await fetchContractDetail(id);
  if (!detail) {
    throw new NotFoundError('Contract not found');
  }

  if (user.role === 'client' && detail.tenantId !== user.tenantId) {
    throw new ForbiddenError('You are only permitted to access your own tenant contracts');
  }

  return c.json({ contract: detail }, 200);
});

/**
 * POST /api/contracts
 * Creates a new DRAFT contract with linked target assets (admin write only).
 */
contractsRouter.post('/', requireAuth, requireRole(['admin']), async (c) => {
  const body = await c.req.json();
  const parsed = createContractSchema.parse(body);
  const user = c.get('user')!;

  if (parsed.status !== 'DRAFT') {
    throw new BadRequestError(
      'New contracts must be created in DRAFT status and activated via POST /api/contracts/:id/activate',
    );
  }

  const uniqueAssetIds = new Set(parsed.assets.map((a) => a.assetId));
  if (uniqueAssetIds.size !== parsed.assets.length) {
    throw new BadRequestError('Duplicate assetId entries are not allowed in a contract');
  }

  const [tenantCheck, assetsCheck] = await Promise.all([
    pool.query<{ id: string }>(`SELECT id FROM tenants WHERE id = $1 LIMIT 1`, [parsed.tenantId]),
    pool.query<{ id: string; code: string }>(
      `SELECT id, code FROM assets WHERE id = ANY($1::uuid[])`,
      [Array.from(uniqueAssetIds)],
    ),
  ]);

  if (tenantCheck.rows.length === 0) {
    throw new BadRequestError('Referenced tenantId does not exist');
  }
  if (assetsCheck.rows.length !== uniqueAssetIds.size) {
    throw new BadRequestError('One or more referenced assetId values do not exist');
  }

  const client = await pool.connect();
  let createdId: string;
  try {
    await client.query('BEGIN');

    const insertRes = await client.query<{ id: string }>(
      `
        INSERT INTO tenant_contracts (
          contract_number,
          tenant_id,
          start_date,
          end_date,
          total_value_idr,
          scheme,
          installment_count,
          dp_percentage,
          utilities_included,
          status,
          notes,
          created_by
        )
        VALUES ($1, $2, $3::date, $4::date, $5, $6, $7, $8, $9, 'DRAFT', $10, $11)
        RETURNING id
      `,
      [
        parsed.contractNumber,
        parsed.tenantId,
        parsed.startDate,
        parsed.endDate,
        parsed.totalValueIdr,
        parsed.scheme,
        parsed.installmentCount,
        parsed.dpPercentage.toFixed(2),
        parsed.utilitiesIncluded,
        parsed.notes ?? null,
        user.id,
      ],
    );

    createdId = insertRes.rows[0]!.id;

    for (const allocation of parsed.assets) {
      await client.query(
        `
          INSERT INTO contract_assets (contract_id, asset_id, agreed_price_idr, is_active_allocation)
          VALUES ($1, $2, $3, FALSE)
        `,
        [createdId, allocation.assetId, allocation.agreedPriceIdr],
      );
    }

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('CONTRACT', $1, 'CREATED', $2, $3::jsonb)
      `,
      [
        createdId,
        user.id,
        JSON.stringify({
          contractNumber: parsed.contractNumber,
          tenantId: parsed.tenantId,
          scheme: parsed.scheme,
          totalValueIdr: parsed.totalValueIdr,
          assetCodes: assetsCheck.rows.map((a) => a.code),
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

  const detail = await fetchContractDetail(createdId);
  return c.json({ contract: detail }, 201);
});

/**
 * PATCH /api/contracts/:id
 * Edits a contract strictly while status === 'DRAFT' (admin write only).
 */
contractsRouter.patch('/:id', requireAuth, requireRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid contract ID UUID');
  }

  const body = await c.req.json();
  const parsed = updateContractSchema.parse(body);
  const user = c.get('user')!;

  const existing = await fetchContractDetail(id);
  if (!existing) {
    throw new NotFoundError('Contract not found');
  }
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(
      `Contract ${existing.contractNumber} is ${existing.status}; only DRAFT contracts can be edited`,
    );
  }

  const mergedAssets =
    parsed.assets ??
    existing.assets.map((a) => ({
      assetId: a.assetId,
      agreedPriceIdr: a.agreedPriceIdr,
    }));

  const uniqueAssetIds = new Set(mergedAssets.map((a) => a.assetId));
  if (uniqueAssetIds.size !== mergedAssets.length) {
    throw new BadRequestError('Duplicate assetId entries are not allowed in a contract');
  }

  // Re-validate full merged contract against @intiva/shared LUNAS/TERMIN/DP & date rules
  const validated = createContractSchema.parse({
    contractNumber: parsed.contractNumber ?? existing.contractNumber,
    tenantId: parsed.tenantId ?? existing.tenantId,
    startDate: parsed.startDate ?? existing.startDate,
    endDate: parsed.endDate ?? existing.endDate,
    totalValueIdr: parsed.totalValueIdr ?? existing.totalValueIdr,
    scheme: parsed.scheme ?? existing.scheme,
    installmentCount: parsed.installmentCount ?? existing.installmentCount,
    dpPercentage: parsed.dpPercentage ?? existing.dpPercentage,
    utilitiesIncluded: parsed.utilitiesIncluded ?? existing.utilitiesIncluded,
    status: 'DRAFT',
    notes: parsed.notes !== undefined ? parsed.notes : existing.notes,
    assets: mergedAssets,
  });

  const [tenantCheck, assetsCheck] = await Promise.all([
    pool.query<{ id: string }>(`SELECT id FROM tenants WHERE id = $1 LIMIT 1`, [
      validated.tenantId,
    ]),
    pool.query<{ id: string; code: string }>(
      `SELECT id, code FROM assets WHERE id = ANY($1::uuid[])`,
      [Array.from(uniqueAssetIds)],
    ),
  ]);
  if (tenantCheck.rows.length === 0) {
    throw new BadRequestError('Referenced tenantId does not exist');
  }
  if (assetsCheck.rows.length !== uniqueAssetIds.size) {
    throw new BadRequestError('One or more referenced assetId values do not exist');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const lockRes = await client.query<{ status: string }>(
      `SELECT status FROM tenant_contracts WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (lockRes.rows[0]?.status !== 'DRAFT') {
      throw new ConflictError('Only DRAFT contracts can be edited');
    }

    await client.query(
      `
        UPDATE tenant_contracts
        SET
          contract_number = $1,
          tenant_id = $2,
          start_date = $3::date,
          end_date = $4::date,
          total_value_idr = $5,
          scheme = $6,
          installment_count = $7,
          dp_percentage = $8,
          utilities_included = $9,
          notes = $10,
          updated_at = NOW()
        WHERE id = $11
      `,
      [
        validated.contractNumber,
        validated.tenantId,
        validated.startDate,
        validated.endDate,
        validated.totalValueIdr,
        validated.scheme,
        validated.installmentCount,
        validated.dpPercentage.toFixed(2),
        validated.utilitiesIncluded,
        validated.notes ?? null,
        id,
      ],
    );

    if (parsed.assets) {
      await client.query(`DELETE FROM contract_assets WHERE contract_id = $1`, [id]);
      for (const allocation of validated.assets) {
        await client.query(
          `
            INSERT INTO contract_assets (contract_id, asset_id, agreed_price_idr, is_active_allocation)
            VALUES ($1, $2, $3, FALSE)
          `,
          [id, allocation.assetId, allocation.agreedPriceIdr],
        );
      }
    }

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('CONTRACT', $1, 'UPDATED', $2, $3::jsonb)
      `,
      [
        id,
        user.id,
        JSON.stringify({
          contractNumber: validated.contractNumber,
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

  const detail = await fetchContractDetail(id);
  return c.json({ contract: detail }, 200);
});

/**
 * Core Phase 2 transactional contract activation engine.
 * Acquires row-level locks (`SELECT ... FOR UPDATE`), enforces anti double-booking,
 * marks allocated rooms `OCCUPIED`, auto-generates exact-IDR installment invoices,
 * and records `asset_activities` + `audit_logs`.
 * Must be called inside an active PostgreSQL transaction (`BEGIN` / `COMMIT`).
 */
export async function activateContractInTransaction(
  client: PoolClient,
  contractId: string,
  actorId: string,
): Promise<{
  contractNumber: string;
  tenantId: string;
  tenantName: string;
  assetCodes: string[];
  generatedInvoiceIds: string[];
}> {
  // 1. Lock the contract row
  const contractRes = await client.query<{
    id: string;
    contract_number: string;
    tenant_id: string;
    tenant_name: string;
    start_date: string;
    end_date: string;
    total_value_idr: string | number;
    scheme: 'LUNAS' | 'TERMIN' | 'DP';
    installment_count: number;
    dp_percentage: string | number;
    utilities_included: boolean;
    status: string;
  }>(
    `
      SELECT
        tc.id,
        tc.contract_number,
        tc.tenant_id,
        t.name AS tenant_name,
        tc.start_date::text AS start_date,
        tc.end_date::text AS end_date,
        tc.total_value_idr,
        tc.scheme,
        tc.installment_count,
        tc.dp_percentage,
        tc.utilities_included,
        tc.status
      FROM tenant_contracts tc
      INNER JOIN tenants t ON t.id = tc.tenant_id
      WHERE tc.id = $1
      FOR UPDATE OF tc
    `,
    [contractId],
  );

  const contract = contractRes.rows[0];
  if (!contract) {
    throw new NotFoundError('Contract not found');
  }
  if (contract.status !== 'DRAFT') {
    throw new ConflictError(
      `Contract ${contract.contract_number} cannot be activated from status ${contract.status}`,
    );
  }

  // 2. Load allocated assets sorted deterministically by asset_id to prevent deadlocks
  const allocRes = await client.query<{
    asset_id: string;
    agreed_price_idr: string | number;
  }>(
    `
      SELECT asset_id, agreed_price_idr
      FROM contract_assets
      WHERE contract_id = $1
      ORDER BY asset_id ASC
    `,
    [contractId],
  );

  if (allocRes.rows.length === 0) {
    throw new BadRequestError('Contract must have at least one allocated asset before activation');
  }

  const assetIds = allocRes.rows.map((r) => r.asset_id);

  // 3. Enforce @intiva/shared LUNAS/TERMIN/DP rules & date constraints
  const totalValueIdr = Number(contract.total_value_idr);
  const dpPercentage = Number(contract.dp_percentage);
  createContractSchema.parse({
    contractNumber: contract.contract_number,
    tenantId: contract.tenant_id,
    startDate: contract.start_date,
    endDate: contract.end_date,
    totalValueIdr,
    scheme: contract.scheme,
    installmentCount: contract.installment_count,
    dpPercentage,
    utilitiesIncluded: contract.utilities_included,
    status: 'DRAFT',
    assets: allocRes.rows.map((r) => ({
      assetId: r.asset_id,
      agreedPriceIdr: Number(r.agreed_price_idr),
    })),
  });

  // 4. Acquire row-level locks on target assets (`SELECT ... FOR UPDATE`)
  const lockedAssetsRes = await client.query<{
    id: string;
    code: string;
    name: string;
    status: string;
  }>(
    `
      SELECT id, code, name, status
      FROM assets
      WHERE id = ANY($1::uuid[])
      ORDER BY id ASC
      FOR UPDATE
    `,
    [assetIds],
  );

  if (lockedAssetsRes.rows.length !== assetIds.length) {
    throw new BadRequestError('One or more allocated assets no longer exist');
  }

  // 5. Anti Double-Booking Check: verify zero active allocations on target assets
  const activeAllocConflicts = await client.query<{
    asset_id: string;
    asset_code: string;
    contract_number: string;
  }>(
    `
      SELECT
        ca.asset_id,
        a.code AS asset_code,
        tc.contract_number
      FROM contract_assets ca
      INNER JOIN assets a ON a.id = ca.asset_id
      INNER JOIN tenant_contracts tc ON tc.id = ca.contract_id
      WHERE ca.asset_id = ANY($1::uuid[])
        AND ca.is_active_allocation = TRUE
        AND ca.contract_id <> $2
    `,
    [assetIds, contractId],
  );

  if (activeAllocConflicts.rows.length > 0) {
    const codes = activeAllocConflicts.rows.map(
      (r) => `${r.asset_code} (active in ${r.contract_number})`,
    );
    throw new ConflictError(
      `Double-booking prevented: target asset(s) already allocated — ${codes.join(', ')}`,
      { conflicts: activeAllocConflicts.rows },
    );
  }

  // Also reject non-AVAILABLE assets (e.g., OCCUPIED, MAINTENANCE, RETIRED)
  const unavailableAssets = lockedAssetsRes.rows.filter((a) => a.status !== 'AVAILABLE');
  if (unavailableAssets.length > 0) {
    const codes = unavailableAssets.map((a) => `${a.code} (${a.status})`);
    throw new ConflictError(
      `Cannot activate contract: asset(s) are not AVAILABLE — ${codes.join(', ')}`,
      { unavailableAssets },
    );
  }

  // 6. Flip active allocations & mark assets OCCUPIED
  await client.query(
    `
      UPDATE contract_assets
      SET is_active_allocation = TRUE
      WHERE contract_id = $1
    `,
    [contractId],
  );

  await client.query(
    `
      UPDATE assets
      SET status = 'OCCUPIED', updated_at = NOW()
      WHERE id = ANY($1::uuid[])
    `,
    [assetIds],
  );

  await client.query(
    `
      UPDATE tenant_contracts
      SET status = 'ACTIVE', updated_at = NOW()
      WHERE id = $1
    `,
    [contractId],
  );

  // 7. Auto-generate exact-IDR installment invoice schedule
  const schedule = computeInstallmentSchedule({
    totalValueIdr,
    scheme: contract.scheme,
    installmentCount: contract.installment_count,
    dpPercentage,
    startDate: contract.start_date,
    endDate: contract.end_date,
    contractNumber: contract.contract_number,
  });

  const assetCodes = lockedAssetsRes.rows.map((a) => a.code);
  const invBaseCode = contract.contract_number.replace(/^CTR\//i, '').replace(/\s+/g, '');
  const generatedInvoiceIds: string[] = [];

  for (const item of schedule) {
    const invoiceNumber = `INV/${invBaseCode}/${String(item.installmentNo).padStart(2, '0')}`;
    const invRes = await client.query<{ id: string }>(
      `
        INSERT INTO invoices (
          invoice_number,
          contract_id,
          tenant_id,
          installment_no,
          issue_date,
          due_date,
          subtotal_idr,
          tax_idr,
          total_idr,
          paid_idr,
          status
        )
        VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, $9, 0, 'ISSUED')
        RETURNING id
      `,
      [
        invoiceNumber,
        contractId,
        contract.tenant_id,
        item.installmentNo,
        item.issueDate,
        item.dueDate,
        item.subtotalIdr,
        item.taxIdr,
        item.totalIdr,
      ],
    );

    const invId = invRes.rows[0]!.id;
    generatedInvoiceIds.push(invId);

    await client.query(
      `
        INSERT INTO invoice_items (invoice_id, description, quantity, unit_price_idr, amount_idr)
        VALUES ($1, $2, 1.00, $3, $4)
      `,
      [
        invId,
        `${item.description} [${assetCodes.join(', ')}]`,
        item.subtotalIdr,
        item.subtotalIdr,
      ],
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('INVOICE', $1, 'CREATED', $2, $3::jsonb)
      `,
      [
        invId,
        actorId,
        JSON.stringify({
          invoiceNumber,
          contractId,
          contractNumber: contract.contract_number,
          installmentNo: item.installmentNo,
          totalIdr: item.totalIdr,
        }),
      ],
    );
  }

  // 8. Record asset_activities for each occupied space
  for (const asset of lockedAssetsRes.rows) {
    await client.query(
      `
        INSERT INTO asset_activities (asset_id, activity_type, description, performed_by, metadata)
        VALUES ($1, 'HANDOVER', $2, $3, $4::jsonb)
      `,
      [
        asset.id,
        `Allocated & occupied under contract ${contract.contract_number} (${contract.tenant_name})`,
        actorId,
        JSON.stringify({
          contractId,
          contractNumber: contract.contract_number,
          tenantId: contract.tenant_id,
          previousStatus: asset.status,
          newStatus: 'OCCUPIED',
        }),
      ],
    );
  }

  // 9. Record audit log for contract activation
  await client.query(
    `
      INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
      VALUES ('CONTRACT', $1, 'ACTIVATED', $2, $3::jsonb)
    `,
    [
      contractId,
      actorId,
      JSON.stringify({
        contractNumber: contract.contract_number,
        tenantName: contract.tenant_name,
        assetCodes,
        scheme: contract.scheme,
        totalValueIdr,
        generatedInvoiceCount: generatedInvoiceIds.length,
      }),
    ],
  );

  return {
    contractNumber: contract.contract_number,
    tenantId: contract.tenant_id,
    tenantName: contract.tenant_name,
    assetCodes,
    generatedInvoiceIds,
  };
}

/**
 * POST /api/contracts/:id/activate
 * Transactional anti double-booking lock (`SELECT ... FOR UPDATE`), space allocation,
 * status transition to OCCUPIED, and automatic exact-IDR installment invoice generation.
 */
contractsRouter.post('/:id/activate', requireAuth, requireRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid contract ID UUID');
  }

  const user = c.get('user')!;
  const client = await pool.connect();

  let generatedInvoiceCount = 0;

  try {
    await client.query('BEGIN');
    const activated = await activateContractInTransaction(client, id, user.id);
    generatedInvoiceCount = activated.generatedInvoiceIds.length;
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const detail = await fetchContractDetail(id);
  return c.json(
    {
      contract: detail,
      generatedInvoiceCount,
    },
    200,
  );
});

/**
 * POST /api/contracts/:id/terminate
 * Terminates (or completes) an ACTIVE contract, releases `is_active_allocation = false`,
 * and reverts assets to `AVAILABLE` if no other active allocation exists.
 */
contractsRouter.post('/:id/terminate', requireAuth, requireRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid contract ID UUID');
  }

  let rawBody: unknown = {};
  try {
    const text = await c.req.text();
    if (text.trim().length > 0) rawBody = JSON.parse(text);
  } catch {
    throw new BadRequestError('Invalid JSON body');
  }

  const parsed = terminateContractSchema.parse(rawBody);
  const targetStatus = parsed.complete ? 'COMPLETED' : 'TERMINATED';
  const user = c.get('user')!;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const contractRes = await client.query<{
      id: string;
      contract_number: string;
      tenant_id: string;
      tenant_name: string;
      status: string;
      notes: string | null;
    }>(
      `
        SELECT
          tc.id,
          tc.contract_number,
          tc.tenant_id,
          t.name AS tenant_name,
          tc.status,
          tc.notes
        FROM tenant_contracts tc
        INNER JOIN tenants t ON t.id = tc.tenant_id
        WHERE tc.id = $1
        FOR UPDATE OF tc
      `,
      [id],
    );

    const contract = contractRes.rows[0];
    if (!contract) {
      throw new NotFoundError('Contract not found');
    }
    if (contract.status !== 'ACTIVE') {
      throw new ConflictError(
        `Only ACTIVE contracts can be terminated/completed (current status: ${contract.status})`,
      );
    }

    const allocRes = await client.query<{ asset_id: string }>(
      `SELECT asset_id FROM contract_assets WHERE contract_id = $1 ORDER BY asset_id ASC`,
      [id],
    );
    const assetIds = allocRes.rows.map((r) => r.asset_id);

    const lockedAssets =
      assetIds.length > 0
        ? (
            await client.query<{ id: string; code: string; status: string }>(
              `SELECT id, code, status FROM assets WHERE id = ANY($1::uuid[]) ORDER BY id ASC FOR UPDATE`,
              [assetIds],
            )
          ).rows
        : [];

    // Release active allocations for this contract
    await client.query(
      `UPDATE contract_assets SET is_active_allocation = FALSE WHERE contract_id = $1`,
      [id],
    );

    const releasedAssetCodes: string[] = [];
    for (const asset of lockedAssets) {
      const otherActive = await client.query<{ exists: number }>(
        `
          SELECT 1 AS exists
          FROM contract_assets
          WHERE asset_id = $1 AND is_active_allocation = TRUE
          LIMIT 1
        `,
        [asset.id],
      );

      if (otherActive.rows.length === 0 && asset.status === 'OCCUPIED') {
        await client.query(
          `UPDATE assets SET status = 'AVAILABLE', updated_at = NOW() WHERE id = $1`,
          [asset.id],
        );
        releasedAssetCodes.push(asset.code);

        await client.query(
          `
            INSERT INTO asset_activities (asset_id, activity_type, description, performed_by, metadata)
            VALUES ($1, 'STATUS_CHANGE', $2, $3, $4::jsonb)
          `,
          [
            asset.id,
            `Released to AVAILABLE after contract ${contract.contract_number} was ${targetStatus}${parsed.reason ? ` — ${parsed.reason}` : ''}`,
            user.id,
            JSON.stringify({
              contractId: id,
              contractNumber: contract.contract_number,
              previousStatus: asset.status,
              newStatus: 'AVAILABLE',
              reason: parsed.reason ?? null,
            }),
          ],
        );
      }
    }

    const updatedNotes = parsed.reason
      ? [contract.notes, `[${targetStatus}] ${parsed.reason}`].filter(Boolean).join('\n')
      : contract.notes;

    await client.query(
      `
        UPDATE tenant_contracts
        SET status = $1, notes = $2, updated_at = NOW()
        WHERE id = $3
      `,
      [targetStatus, updatedNotes, id],
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('CONTRACT', $1, $2, $3, $4::jsonb)
      `,
      [
        id,
        targetStatus,
        user.id,
        JSON.stringify({
          contractNumber: contract.contract_number,
          tenantName: contract.tenant_name,
          releasedAssetCodes,
          reason: parsed.reason ?? null,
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

  const detail = await fetchContractDetail(id);
  return c.json({ contract: detail }, 200);
});

/**
 * GET /api/contracts/:id/pdf
 * Authenticated PDF proxy calling apps/spatial `POST /documents/render` with RBAC/tenant ownership check.
 */
contractsRouter.get('/:id/pdf', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid contract ID UUID');
  }

  const user = c.get('user')!;
  const detail = await fetchContractDetail(id);
  if (!detail) {
    throw new NotFoundError('Contract not found');
  }

  if (user.role === 'client' && detail.tenantId !== user.tenantId) {
    throw new ForbiddenError('You are only permitted to download PDFs for your own tenant contracts');
  }

  const scheduleRows =
    detail.invoices.length > 0
      ? detail.invoices.map((inv) => ({
          installment_no: inv.installmentNo,
          label: `${inv.invoiceNumber} (${inv.effectiveStatus})`,
          issue_date: inv.issueDate,
          due_date: inv.dueDate,
          amount_idr: inv.totalIdr,
        }))
      : computeInstallmentSchedule({
          totalValueIdr: detail.totalValueIdr,
          scheme: detail.scheme,
          installmentCount: detail.installmentCount,
          dpPercentage: detail.dpPercentage,
          startDate: detail.startDate,
          endDate: detail.endDate,
          contractNumber: detail.contractNumber,
        }).map((s) => ({
          installment_no: s.installmentNo,
          label: s.label,
          issue_date: s.issueDate,
          due_date: s.dueDate,
          amount_idr: s.totalIdr,
        }));

  const safeNum = detail.contractNumber.replace(/[^A-Za-z0-9_.-]+/g, '_');
  const rendered = await renderDocumentPdf(
    'contract',
    {
      contract_number: detail.contractNumber,
      status: detail.status,
      start_date: detail.startDate,
      end_date: detail.endDate,
      total_value_idr: detail.totalValueIdr,
      scheme: detail.scheme,
      installment_count: detail.installmentCount,
      dp_percentage: detail.dpPercentage,
      utilities_included: detail.utilitiesIncluded,
      notes: detail.notes,
      tenant_name: detail.tenant.name,
      tenant_legal_entity: detail.tenant.legalEntityType,
      tenant_pic_name: detail.tenant.picName,
      tenant_pic_email: detail.tenant.picEmail,
      tenant_pic_phone: detail.tenant.picPhone,
      tenant_npwp: detail.tenant.npwp,
      tenant_address: detail.tenant.address,
      total_area_sqm: detail.totalAreaSqm,
      assets: detail.assets.map((a) => ({
        code: a.code,
        name: a.name,
        location_name: a.buildingName ? `${a.buildingName} · ${a.locationName}` : a.locationName,
        area_sqm: a.areaSqm,
        agreed_price_idr: a.agreedPriceIdr,
      })),
      schedule: scheduleRows,
    },
    `INTIVA_CONTRACT_${safeNum}.pdf`,
  );

  return new Response(Buffer.from(rendered.bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${rendered.filename}"`,
      'X-PDF-Engine': rendered.engine,
      'Cache-Control': 'no-store',
    },
  });
});
