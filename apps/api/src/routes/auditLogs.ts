import { type AuditLogItem, auditLogListQuerySchema } from '@intiva/shared';
import { Hono } from 'hono';
import { pool } from '../db/index.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';

export const auditLogsRouter = new Hono<{ Variables: AuthVariables }>();

/**
 * GET /api/audit-logs
 * Admin-only filterable immutable audit trail (`entityType`, `action`, `actorId`, `search`, pagination).
 */
auditLogsRouter.get('/', requireAuth, requireRole(['admin']), async (c) => {
  const query = auditLogListQuerySchema.parse({
    entityType: c.req.query('entityType') || undefined,
    action: c.req.query('action') || undefined,
    actorId: c.req.query('actorId') || undefined,
    search: c.req.query('search') || undefined,
    page: c.req.query('page') || undefined,
    pageSize: c.req.query('pageSize') || undefined,
  });

  const conditions: string[] = [];
  const params: unknown[] = [];
  const pushParam = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (query.entityType) {
    conditions.push(`al.entity_type = ${pushParam(query.entityType.toUpperCase())}`);
  }
  if (query.action) {
    conditions.push(`al.action = ${pushParam(query.action.toUpperCase())}`);
  }
  if (query.actorId) {
    conditions.push(`al.actor_id = ${pushParam(query.actorId)}`);
  }
  if (query.search) {
    const p = pushParam(`%${query.search}%`);
    conditions.push(
      `(al.entity_type ILIKE ${p} OR al.action ILIKE ${p} OR COALESCE(u.full_name, '') ILIKE ${p} OR COALESCE(u.email, '') ILIKE ${p} OR al.details::text ILIKE ${p})`,
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (query.page - 1) * query.pageSize;
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const [rowsRes, countRes, facetsRes] = await Promise.all([
    pool.query<{
      id: string;
      entity_type: string;
      entity_id: string;
      action: string;
      actor_id: string | null;
      actor_name: string | null;
      actor_email: string | null;
      actor_role: string | null;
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
          u.email AS actor_email,
          u.role::text AS actor_role,
          al.details,
          al.created_at
        FROM audit_logs al
        LEFT JOIN users u ON u.id = al.actor_id
        ${whereClause}
        ORDER BY al.created_at DESC
        LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      [...params, query.pageSize, offset],
    ),
    pool.query<{ total: number }>(
      `
        SELECT COUNT(*)::int AS total
        FROM audit_logs al
        LEFT JOIN users u ON u.id = al.actor_id
        ${whereClause}
      `,
      params,
    ),
    pool.query<{ entity_types: string[] | null; actions: string[] | null }>(
      `
        SELECT
          ARRAY(SELECT DISTINCT entity_type FROM audit_logs ORDER BY entity_type) AS entity_types,
          ARRAY(SELECT DISTINCT action FROM audit_logs ORDER BY action) AS actions
      `,
    ),
  ]);

  const items: AuditLogItem[] = rowsRes.rows.map((r) => ({
    id: r.id,
    entityType: r.entity_type,
    entityId: r.entity_id,
    action: r.action,
    actorId: r.actor_id,
    actorName: r.actor_name,
    actorEmail: r.actor_email,
    actorRole: r.actor_role,
    details: r.details ?? {},
    createdAt: r.created_at.toISOString(),
  }));

  return c.json(
    {
      items,
      total: countRes.rows[0]?.total ?? 0,
      page: query.page,
      pageSize: query.pageSize,
      facets: {
        entityTypes: facetsRes.rows[0]?.entity_types ?? [],
        actions: facetsRes.rows[0]?.actions ?? [],
      },
    },
    200,
  );
});
