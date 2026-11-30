import {
  type AccountItem,
  accountListQuerySchema,
  createUserSchema,
  updateAccountStatusSchema,
  uuidSchema,
} from '@intiva/shared';
import { Hono } from 'hono';
import { pool } from '../db/index.js';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors.js';
import { hashPassword } from '../lib/password.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';

export const accountsRouter = new Hono<{ Variables: AuthVariables }>();

interface AccountRow {
  id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'internal' | 'client';
  is_suspended: boolean;
  tenant_id: string | null;
  tenant_name: string | null;
  active_session_count: number;
  created_at: Date;
  updated_at: Date;
}

function mapAccountRow(row: AccountRow): AccountItem {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    isSuspended: row.is_suspended,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    activeSessionCount: Number(row.active_session_count),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const ACCOUNT_SELECT = `
  SELECT
    u.id,
    u.email,
    u.full_name,
    u.role,
    u.is_suspended,
    u.tenant_id,
    t.name AS tenant_name,
    COALESCE(sess.active_session_count, 0)::int AS active_session_count,
    u.created_at,
    u.updated_at
  FROM users u
  LEFT JOIN tenants t ON t.id = u.tenant_id
  LEFT JOIN (
    SELECT user_id, COUNT(*)::int AS active_session_count
    FROM sessions
    WHERE expires_at > NOW()
    GROUP BY user_id
  ) sess ON sess.user_id = u.id
`;

async function fetchAccountById(userId: string): Promise<AccountItem | null> {
  const res = await pool.query<AccountRow>(`${ACCOUNT_SELECT} WHERE u.id = $1 LIMIT 1`, [userId]);
  const row = res.rows[0];
  return row ? mapAccountRow(row) : null;
}

/**
 * GET /api/accounts
 * Admin-only user directory with active session counts and linked tenant details.
 */
accountsRouter.get('/', requireAuth, requireRole(['admin']), async (c) => {
  const query = accountListQuerySchema.parse({
    role: c.req.query('role') || undefined,
    isSuspended: c.req.query('isSuspended') || undefined,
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

  if (query.role) {
    conditions.push(`u.role = ${pushParam(query.role)}`);
  }
  if (query.isSuspended !== undefined) {
    conditions.push(`u.is_suspended = ${pushParam(query.isSuspended)}`);
  }
  if (query.search) {
    const p = pushParam(`%${query.search}%`);
    conditions.push(
      `(u.email ILIKE ${p} OR u.full_name ILIKE ${p} OR COALESCE(t.name, '') ILIKE ${p})`,
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (query.page - 1) * query.pageSize;
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const [listRes, countRes, summaryRes] = await Promise.all([
    pool.query<AccountRow>(
      `
        ${ACCOUNT_SELECT}
        ${whereClause}
        ORDER BY
          CASE u.role WHEN 'admin' THEN 0 WHEN 'internal' THEN 1 ELSE 2 END,
          u.created_at DESC
        LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      [...params, query.pageSize, offset],
    ),
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id ${whereClause}`,
      params,
    ),
    pool.query<{
      total: number;
      admins: number;
      internals: number;
      clients: number;
      suspended: number;
    }>(
      `
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE role = 'admin')::int AS admins,
          COUNT(*) FILTER (WHERE role = 'internal')::int AS internals,
          COUNT(*) FILTER (WHERE role = 'client')::int AS clients,
          COUNT(*) FILTER (WHERE is_suspended = TRUE)::int AS suspended
        FROM users
      `,
    ),
  ]);

  const s = summaryRes.rows[0] ?? {
    total: 0,
    admins: 0,
    internals: 0,
    clients: 0,
    suspended: 0,
  };

  return c.json(
    {
      items: listRes.rows.map(mapAccountRow),
      total: countRes.rows[0]?.total ?? 0,
      page: query.page,
      pageSize: query.pageSize,
      summary: s,
    },
    200,
  );
});

/**
 * POST /api/accounts
 * Admin creates/invites an admin, internal, or client user with optional tenant_id.
 */
accountsRouter.post('/', requireAuth, requireRole(['admin']), async (c) => {
  const body = await c.req.json();
  const parsed = createUserSchema.parse(body);
  const actor = c.get('user')!;
  const normalizedEmail = parsed.email.toLowerCase();

  if (parsed.tenantId) {
    const tenantCheck = await pool.query<{ id: string }>(
      `SELECT id FROM tenants WHERE id = $1 LIMIT 1`,
      [parsed.tenantId],
    );
    if (tenantCheck.rows.length === 0) {
      throw new BadRequestError('Referenced tenantId does not exist');
    }
  }

  const emailCheck = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1`,
    [normalizedEmail],
  );
  if (emailCheck.rows.length > 0) {
    throw new ConflictError(`An account with email '${normalizedEmail}' already exists`);
  }

  const passwordHash = hashPassword(parsed.password);
  const linkedTenantId = parsed.role === 'client' ? (parsed.tenantId ?? null) : null;

  const client = await pool.connect();
  let createdId = '';
  try {
    await client.query('BEGIN');

    const insertRes = await client.query<{ id: string }>(
      `
        INSERT INTO users (email, password_hash, full_name, role, is_suspended, tenant_id)
        VALUES ($1, $2, $3, $4, FALSE, $5)
        RETURNING id
      `,
      [normalizedEmail, passwordHash, parsed.fullName, parsed.role, linkedTenantId],
    );
    createdId = insertRes.rows[0]!.id;

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('USER', $1, 'CREATED', $2, $3::jsonb)
      `,
      [
        createdId,
        actor.id,
        JSON.stringify({
          email: normalizedEmail,
          fullName: parsed.fullName,
          role: parsed.role,
          tenantId: linkedTenantId,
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

  const account = await fetchAccountById(createdId);
  return c.json({ account }, 201);
});

/**
 * PATCH /api/accounts/:id/status
 * Admin suspends or reactivates a user. Immediately invalidates all active sessions upon suspension
 * and records the transition in `audit_logs`.
 */
accountsRouter.patch('/:id/status', requireAuth, requireRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid account ID UUID');
  }

  const body = await c.req.json();
  const parsed = updateAccountStatusSchema.parse(body);
  const actor = c.get('user')!;

  if (id === actor.id && parsed.isSuspended) {
    throw new BadRequestError('You cannot suspend your own active admin account');
  }

  const client = await pool.connect();
  let revokedSessionsCount = 0;
  try {
    await client.query('BEGIN');

    const userRes = await client.query<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      is_suspended: boolean;
    }>(`SELECT id, email, full_name, role, is_suspended FROM users WHERE id = $1 FOR UPDATE`, [id]);

    const target = userRes.rows[0];
    if (!target) {
      throw new NotFoundError('Account not found');
    }

    await client.query(
      `UPDATE users SET is_suspended = $1, updated_at = NOW() WHERE id = $2`,
      [parsed.isSuspended, id],
    );

    if (parsed.isSuspended) {
      // Immediately expire all active sessions so they cannot be reused even after reactivation,
      // while allowing requireAuth to recognize the suspended user's cookie and respond with 403 ACCOUNT_SUSPENDED.
      const expRes = await client.query(
        `
          UPDATE sessions
          SET expires_at = NOW() - INTERVAL '1 second'
          WHERE user_id = $1 AND expires_at > NOW()
        `,
        [id],
      );
      revokedSessionsCount = expRes.rowCount ?? 0;
    }

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('USER', $1, $2, $3, $4::jsonb)
      `,
      [
        id,
        parsed.isSuspended ? 'SUSPENDED' : 'REACTIVATED',
        actor.id,
        JSON.stringify({
          email: target.email,
          fullName: target.full_name,
          role: target.role,
          previousSuspended: target.is_suspended,
          isSuspended: parsed.isSuspended,
          revokedSessionsCount,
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

  const account = await fetchAccountById(id);
  return c.json({ account, revokedSessionsCount }, 200);
});
