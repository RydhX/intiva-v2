import type {
  DashboardAuditLogItem,
  DashboardBillingBucket,
  DashboardBuildingBreakdown,
  DashboardExpiringContract,
  DashboardFloorBreakdown,
  DashboardOverviewResponse,
} from '@intiva/shared';
import { Hono } from 'hono';
import { pool } from '../db/index.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';

export const dashboardRouter = new Hono<{ Variables: AuthVariables }>();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * GET /api/dashboard/overview
 * 100% live PostgreSQL/PostGIS portfolio, spatial occupancy, commercial revenue,
 * expiring contracts watch-list, and audit activity feed.
 */
dashboardRouter.get(
  '/overview',
  requireAuth,
  requireRole(['admin', 'internal']),
  async (c) => {
    const [
      portfolioRes,
      buildingsRes,
      floorsRes,
      contractsSummaryRes,
      billingBucketsRes,
      expiringRes,
      auditRes,
    ] = await Promise.all([
      // 1. Portfolio SPACE occupancy & area_sqm
      pool.query<{
        total_spaces: number;
        occupied_spaces: number;
        available_spaces: number;
        expiring_soon_spaces: number;
        maintenance_spaces: number;
        retired_spaces: number;
        total_area_sqm: number;
        occupied_area_sqm: number;
        available_area_sqm: number;
      }>(
        `
          SELECT
            COUNT(*)::int AS total_spaces,
            COUNT(*) FILTER (WHERE a.status = 'OCCUPIED')::int AS occupied_spaces,
            COUNT(*) FILTER (WHERE a.status = 'AVAILABLE')::int AS available_spaces,
            COUNT(*) FILTER (
              WHERE a.status = 'OCCUPIED'
                AND tc.id IS NOT NULL
                AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
            )::int AS expiring_soon_spaces,
            COUNT(*) FILTER (WHERE a.status = 'MAINTENANCE')::int AS maintenance_spaces,
            COUNT(*) FILTER (WHERE a.status = 'RETIRED')::int AS retired_spaces,
            COALESCE(SUM(a.area_sqm), 0)::float8 AS total_area_sqm,
            COALESCE(SUM(a.area_sqm) FILTER (WHERE a.status = 'OCCUPIED'), 0)::float8 AS occupied_area_sqm,
            COALESCE(SUM(a.area_sqm) FILTER (WHERE a.status = 'AVAILABLE'), 0)::float8 AS available_area_sqm
          FROM assets a
          LEFT JOIN contract_assets ca
            ON ca.asset_id = a.id AND ca.is_active_allocation = TRUE
          LEFT JOIN tenant_contracts tc
            ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
          WHERE a.category = 'SPACE'
        `,
      ),

      // 2. Building-level spatial occupancy breakdown
      pool.query<{
        building_id: string;
        building_code: string;
        building_name: string;
        total_spaces: number;
        occupied_spaces: number;
        available_spaces: number;
        expiring_soon_spaces: number;
        maintenance_spaces: number;
        total_area_sqm: number;
        occupied_area_sqm: number;
        available_area_sqm: number;
      }>(
        `
          SELECT
            b.id AS building_id,
            b.code AS building_code,
            b.name AS building_name,
            COUNT(a.id)::int AS total_spaces,
            COUNT(a.id) FILTER (WHERE a.status = 'OCCUPIED')::int AS occupied_spaces,
            COUNT(a.id) FILTER (WHERE a.status = 'AVAILABLE')::int AS available_spaces,
            COUNT(a.id) FILTER (
              WHERE a.status = 'OCCUPIED'
                AND tc.id IS NOT NULL
                AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
            )::int AS expiring_soon_spaces,
            COUNT(a.id) FILTER (WHERE a.status = 'MAINTENANCE')::int AS maintenance_spaces,
            COALESCE(SUM(a.area_sqm), 0)::float8 AS total_area_sqm,
            COALESCE(SUM(a.area_sqm) FILTER (WHERE a.status = 'OCCUPIED'), 0)::float8 AS occupied_area_sqm,
            COALESCE(SUM(a.area_sqm) FILTER (WHERE a.status = 'AVAILABLE'), 0)::float8 AS available_area_sqm
          FROM locations b
          LEFT JOIN locations f ON f.parent_id = b.id AND f.type = 'FLOOR'
          LEFT JOIN assets a
            ON (a.location_id = f.id OR a.location_id = b.id) AND a.category = 'SPACE'
          LEFT JOIN contract_assets ca
            ON ca.asset_id = a.id AND ca.is_active_allocation = TRUE
          LEFT JOIN tenant_contracts tc
            ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
          WHERE b.type = 'BUILDING' AND b.is_active = TRUE
          GROUP BY b.id, b.code, b.name, b.level_order
          ORDER BY b.level_order ASC, b.code ASC
        `,
      ),

      // 3. Floor-level spatial occupancy breakdown
      pool.query<{
        floor_id: string;
        floor_code: string;
        floor_name: string;
        level_order: number;
        building_id: string;
        building_code: string;
        building_name: string;
        total_spaces: number;
        occupied_spaces: number;
        available_spaces: number;
        expiring_soon_spaces: number;
        maintenance_spaces: number;
        total_area_sqm: number;
        occupied_area_sqm: number;
        available_area_sqm: number;
      }>(
        `
          SELECT
            f.id AS floor_id,
            f.code AS floor_code,
            f.name AS floor_name,
            f.level_order,
            b.id AS building_id,
            b.code AS building_code,
            b.name AS building_name,
            COUNT(a.id)::int AS total_spaces,
            COUNT(a.id) FILTER (WHERE a.status = 'OCCUPIED')::int AS occupied_spaces,
            COUNT(a.id) FILTER (WHERE a.status = 'AVAILABLE')::int AS available_spaces,
            COUNT(a.id) FILTER (
              WHERE a.status = 'OCCUPIED'
                AND tc.id IS NOT NULL
                AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
            )::int AS expiring_soon_spaces,
            COUNT(a.id) FILTER (WHERE a.status = 'MAINTENANCE')::int AS maintenance_spaces,
            COALESCE(SUM(a.area_sqm), 0)::float8 AS total_area_sqm,
            COALESCE(SUM(a.area_sqm) FILTER (WHERE a.status = 'OCCUPIED'), 0)::float8 AS occupied_area_sqm,
            COALESCE(SUM(a.area_sqm) FILTER (WHERE a.status = 'AVAILABLE'), 0)::float8 AS available_area_sqm
          FROM locations f
          INNER JOIN locations b ON b.id = f.parent_id AND b.type = 'BUILDING'
          LEFT JOIN assets a ON a.location_id = f.id AND a.category = 'SPACE'
          LEFT JOIN contract_assets ca
            ON ca.asset_id = a.id AND ca.is_active_allocation = TRUE
          LEFT JOIN tenant_contracts tc
            ON tc.id = ca.contract_id AND tc.status = 'ACTIVE'
          WHERE f.type = 'FLOOR' AND f.is_active = TRUE
          GROUP BY f.id, f.code, f.name, f.level_order, b.id, b.code, b.name, b.level_order
          ORDER BY b.level_order ASC, f.level_order ASC, f.code ASC
        `,
      ),

      // 4. Commercial contracts & tenant counts
      pool.query<{
        active_contract_count: number;
        draft_contract_count: number;
        expiring_soon_count: number;
        active_contract_value_idr: string | number;
        total_tenants: number;
      }>(
        `
          SELECT
            (SELECT COUNT(*)::int FROM tenant_contracts WHERE status = 'ACTIVE') AS active_contract_count,
            (SELECT COUNT(*)::int FROM tenant_contracts WHERE status = 'DRAFT') AS draft_contract_count,
            (
              SELECT COUNT(*)::int
              FROM tenant_contracts
              WHERE status = 'ACTIVE' AND (end_date - CURRENT_DATE) BETWEEN 0 AND 30
            ) AS expiring_soon_count,
            (
              SELECT COALESCE(SUM(total_value_idr), 0)::bigint
              FROM tenant_contracts
              WHERE status = 'ACTIVE'
            ) AS active_contract_value_idr,
            (SELECT COUNT(*)::int FROM tenants) AS total_tenants
        `,
      ),

      // 5. Billing buckets by effective status (deriving OVERDUE cleanly)
      pool.query<{
        effective_status: 'PAID' | 'PARTIAL' | 'ISSUED' | 'OVERDUE' | 'DRAFT' | 'VOID';
        count: number;
        total_idr: string | number;
        paid_idr: string | number;
        outstanding_idr: string | number;
      }>(
        `
          SELECT
            CASE
              WHEN i.status IN ('ISSUED', 'PARTIAL') AND i.due_date < CURRENT_DATE THEN 'OVERDUE'
              ELSE i.status::text
            END AS effective_status,
            COUNT(*)::int AS count,
            COALESCE(SUM(i.total_idr), 0)::bigint AS total_idr,
            COALESCE(SUM(i.paid_idr), 0)::bigint AS paid_idr,
            COALESCE(SUM(GREATEST(0, i.total_idr - i.paid_idr)), 0)::bigint AS outstanding_idr
          FROM invoices i
          WHERE i.status <> 'VOID'
          GROUP BY 1
        `,
      ),

      // 6. Expiring-soon contracts (0..30 days remaining)
      pool.query<{
        id: string;
        contract_number: string;
        tenant_id: string;
        tenant_name: string;
        end_date: string;
        days_until_expiry: number;
        total_value_idr: string | number;
        asset_codes: string[] | null;
        total_area_sqm: number;
      }>(
        `
          SELECT
            tc.id,
            tc.contract_number,
            tc.tenant_id,
            t.name AS tenant_name,
            tc.end_date::text AS end_date,
            (tc.end_date - CURRENT_DATE)::int AS days_until_expiry,
            tc.total_value_idr,
            ARRAY_REMOVE(ARRAY_AGG(a.code ORDER BY a.code), NULL) AS asset_codes,
            COALESCE(SUM(a.area_sqm), 0)::float8 AS total_area_sqm
          FROM tenant_contracts tc
          INNER JOIN tenants t ON t.id = tc.tenant_id
          LEFT JOIN contract_assets ca ON ca.contract_id = tc.id
          LEFT JOIN assets a ON a.id = ca.asset_id
          WHERE tc.status = 'ACTIVE'
            AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
          GROUP BY tc.id, t.name
          ORDER BY tc.end_date ASC
          LIMIT 20
        `,
      ),

      // 7. Recent immutable audit_logs feed
      pool.query<{
        id: string;
        entity_type: string;
        entity_id: string;
        action: string;
        actor_id: string | null;
        actor_name: string | null;
        details: Record<string, unknown>;
        created_at: Date;
      }>(
        `
          SELECT
            al.id,
            al.entity_type,
            al.entity_id,
            al.action,
            al.actor_id,
            u.full_name AS actor_name,
            al.details,
            al.created_at
          FROM audit_logs al
          LEFT JOIN users u ON u.id = al.actor_id
          ORDER BY al.created_at DESC
          LIMIT 15
        `,
      ),
    ]);

    const p = portfolioRes.rows[0] ?? {
      total_spaces: 0,
      occupied_spaces: 0,
      available_spaces: 0,
      expiring_soon_spaces: 0,
      maintenance_spaces: 0,
      retired_spaces: 0,
      total_area_sqm: 0,
      occupied_area_sqm: 0,
      available_area_sqm: 0,
    };

    const portfolioOccupancyRate =
      p.total_spaces > 0 ? round1((p.occupied_spaces / p.total_spaces) * 100) : 0;

    // Group floors under buildings
    const floorsByBuilding = new Map<string, DashboardFloorBreakdown[]>();
    for (const f of floorsRes.rows) {
      const floorItem: DashboardFloorBreakdown = {
        floorId: f.floor_id,
        floorCode: f.floor_code,
        floorName: f.floor_name,
        levelOrder: f.level_order,
        buildingId: f.building_id,
        buildingCode: f.building_code,
        buildingName: f.building_name,
        totalSpaces: f.total_spaces,
        occupiedSpaces: f.occupied_spaces,
        availableSpaces: f.available_spaces,
        expiringSoonSpaces: f.expiring_soon_spaces,
        maintenanceSpaces: f.maintenance_spaces,
        occupancyRate:
          f.total_spaces > 0 ? round1((f.occupied_spaces / f.total_spaces) * 100) : 0,
        totalAreaSqm: round2(Number(f.total_area_sqm)),
        occupiedAreaSqm: round2(Number(f.occupied_area_sqm)),
        availableAreaSqm: round2(Number(f.available_area_sqm)),
      };
      const list = floorsByBuilding.get(f.building_id) ?? [];
      list.push(floorItem);
      floorsByBuilding.set(f.building_id, list);
    }

    const buildings: DashboardBuildingBreakdown[] = buildingsRes.rows.map((b) => ({
      buildingId: b.building_id,
      buildingCode: b.building_code,
      buildingName: b.building_name,
      totalSpaces: b.total_spaces,
      occupiedSpaces: b.occupied_spaces,
      availableSpaces: b.available_spaces,
      expiringSoonSpaces: b.expiring_soon_spaces,
      maintenanceSpaces: b.maintenance_spaces,
      occupancyRate:
        b.total_spaces > 0 ? round1((b.occupied_spaces / b.total_spaces) * 100) : 0,
      totalAreaSqm: round2(Number(b.total_area_sqm)),
      occupiedAreaSqm: round2(Number(b.occupied_area_sqm)),
      availableAreaSqm: round2(Number(b.available_area_sqm)),
      floors: floorsByBuilding.get(b.building_id) ?? [],
    }));

    // Normalize billing buckets in deterministic order: PAID, PARTIAL, ISSUED, OVERDUE
    const bucketMap = new Map<string, DashboardBillingBucket>();
    for (const row of billingBucketsRes.rows) {
      bucketMap.set(row.effective_status, {
        status: row.effective_status,
        count: Number(row.count),
        totalIdr: Number(row.total_idr),
        paidIdr: Number(row.paid_idr),
        outstandingIdr: Number(row.outstanding_idr),
      });
    }

    const orderedStatuses: Array<'PAID' | 'PARTIAL' | 'ISSUED' | 'OVERDUE'> = [
      'PAID',
      'PARTIAL',
      'ISSUED',
      'OVERDUE',
    ];
    const billingByStatus: DashboardBillingBucket[] = orderedStatuses.map(
      (st) =>
        bucketMap.get(st) ?? {
          status: st,
          count: 0,
          totalIdr: 0,
          paidIdr: 0,
          outstandingIdr: 0,
        },
    );

    const totalInvoicedIdr = billingBucketsRes.rows.reduce(
      (sum, r) => sum + Number(r.total_idr),
      0,
    );
    const totalCollectedIdr = billingBucketsRes.rows.reduce(
      (sum, r) => sum + Number(r.paid_idr),
      0,
    );
    const totalOutstandingIdr = Math.max(0, totalInvoicedIdr - totalCollectedIdr);
    const collectionRatePercent =
      totalInvoicedIdr > 0 ? round1((totalCollectedIdr / totalInvoicedIdr) * 100) : 0;

    const overdueBucket = bucketMap.get('OVERDUE');
    const cs = contractsSummaryRes.rows[0] ?? {
      active_contract_count: 0,
      draft_contract_count: 0,
      expiring_soon_count: 0,
      active_contract_value_idr: 0,
      total_tenants: 0,
    };

    const expiringContracts: DashboardExpiringContract[] = expiringRes.rows.map((ec) => ({
      id: ec.id,
      contractNumber: ec.contract_number,
      tenantId: ec.tenant_id,
      tenantName: ec.tenant_name,
      endDate: ec.end_date,
      daysUntilExpiry: Number(ec.days_until_expiry),
      totalValueIdr: Number(ec.total_value_idr),
      assetCodes: ec.asset_codes ?? [],
      totalAreaSqm: round2(Number(ec.total_area_sqm)),
    }));

    const recentAuditLogs: DashboardAuditLogItem[] = auditRes.rows.map((al) => ({
      id: al.id,
      entityType: al.entity_type,
      entityId: al.entity_id,
      action: al.action,
      actorId: al.actor_id,
      actorName: al.actor_name,
      details: al.details ?? {},
      createdAt: al.created_at.toISOString(),
    }));

    const response: DashboardOverviewResponse = {
      generatedAt: new Date().toISOString(),
      portfolio: {
        totalSpaces: p.total_spaces,
        occupiedSpaces: p.occupied_spaces,
        availableSpaces: p.available_spaces,
        expiringSoonSpaces: p.expiring_soon_spaces,
        maintenanceSpaces: p.maintenance_spaces,
        retiredSpaces: p.retired_spaces,
        occupancyRate: portfolioOccupancyRate,
        totalAreaSqm: round2(Number(p.total_area_sqm)),
        occupiedAreaSqm: round2(Number(p.occupied_area_sqm)),
        availableAreaSqm: round2(Number(p.available_area_sqm)),
      },
      buildings,
      commercial: {
        activeContractCount: cs.active_contract_count,
        draftContractCount: cs.draft_contract_count,
        expiringSoonCount: cs.expiring_soon_count,
        totalTenants: cs.total_tenants,
        activeContractValueIdr: Number(cs.active_contract_value_idr),
        totalInvoicedIdr,
        totalCollectedIdr,
        totalOutstandingIdr,
        collectionRatePercent,
        overdueInvoiceCount: overdueBucket?.count ?? 0,
        overdueAmountIdr: overdueBucket?.outstandingIdr ?? 0,
        billingByStatus,
      },
      expiringContracts,
      recentAuditLogs,
    };

    return c.json(response, 200);
  },
);
