import { type NotificationItem, type NotificationsResponse, formatIdr } from '@intiva/shared';
import { Hono } from 'hono';
import { pool } from '../db/index.js';
import { decryptAllStageData } from '../lib/crypto.js';
import { type AuthVariables, requireAuth } from '../middleware/auth.js';

export const notificationsRouter = new Hono<{ Variables: AuthVariables }>();

/**
 * GET /api/notifications
 * Authenticated actionable notification summary scoped by role:
 * - INQUIRY awaiting review
 * - CONTRACT_PENDING_SIGNATURE applications
 * - EXPIRING_SOON active contracts (0..30d)
 * - OVERDUE invoices
 */
notificationsRouter.get('/', requireAuth, async (c) => {
  const user = c.get('user')!;
  const isClient = user.role === 'client';

  // Build role-scoped queries cleanly
  const appScopeClause = isClient
    ? user.tenantId
      ? 'AND (ta.created_by = $1 OR ta.tenant_id = $2)'
      : 'AND ta.created_by = $1'
    : '';
  const appScopeParams = isClient ? (user.tenantId ? [user.id, user.tenantId] : [user.id]) : [];

  const tenantScopeClause = isClient
    ? user.tenantId
      ? 'AND tenant_id = $1'
      : 'AND FALSE'
    : '';
  const tenantScopeParams = isClient && user.tenantId ? [user.tenantId] : [];

  const [inquiriesRes, pendingContractsRes, expiringRes, overdueRes] = await Promise.all([
    pool.query<{
      id: string;
      tenant_name: string | null;
      encrypted_stage_data: Record<string, unknown>;
      submitted_at: Date | null;
      updated_at: Date;
    }>(
      `
        SELECT ta.id, t.name AS tenant_name, ta.encrypted_stage_data, ta.submitted_at, ta.updated_at
        FROM tenant_applications ta
        LEFT JOIN tenants t ON t.id = ta.tenant_id
        WHERE ta.status = 'INQUIRY' ${appScopeClause}
        ORDER BY COALESCE(ta.submitted_at, ta.updated_at) DESC
        LIMIT 10
      `,
      appScopeParams,
    ),
    pool.query<{
      id: string;
      tenant_name: string | null;
      contract_number: string | null;
      encrypted_stage_data: Record<string, unknown>;
      updated_at: Date;
    }>(
      `
        SELECT
          ta.id,
          t.name AS tenant_name,
          tc.contract_number,
          ta.encrypted_stage_data,
          ta.updated_at
        FROM tenant_applications ta
        LEFT JOIN tenants t ON t.id = ta.tenant_id
        LEFT JOIN tenant_contracts tc ON tc.id = ta.contract_id
        WHERE ta.status = 'CONTRACT_PENDING_SIGNATURE' ${appScopeClause}
        ORDER BY ta.updated_at DESC
        LIMIT 10
      `,
      appScopeParams,
    ),
    pool.query<{
      id: string;
      contract_number: string;
      tenant_name: string;
      end_date: string;
      days_until_expiry: number;
    }>(
      `
        SELECT
          tc.id,
          tc.contract_number,
          t.name AS tenant_name,
          tc.end_date::text AS end_date,
          (tc.end_date - CURRENT_DATE)::int AS days_until_expiry
        FROM tenant_contracts tc
        INNER JOIN tenants t ON t.id = tc.tenant_id
        WHERE tc.status = 'ACTIVE'
          AND (tc.end_date - CURRENT_DATE) BETWEEN 0 AND 30
          ${tenantScopeClause.replace('tenant_id', 'tc.tenant_id')}
        ORDER BY tc.end_date ASC
        LIMIT 10
      `,
      tenantScopeParams,
    ),
    pool.query<{
      id: string;
      invoice_number: string;
      tenant_name: string;
      due_date: string;
      total_idr: string | number;
      paid_idr: string | number;
      days_overdue: number;
    }>(
      `
        SELECT
          i.id,
          i.invoice_number,
          t.name AS tenant_name,
          i.due_date::text AS due_date,
          i.total_idr,
          i.paid_idr,
          GREATEST(1, (CURRENT_DATE - i.due_date))::int AS days_overdue
        FROM invoices i
        INNER JOIN tenants t ON t.id = i.tenant_id
        WHERE i.status IN ('ISSUED', 'PARTIAL')
          AND i.due_date < CURRENT_DATE
          ${tenantScopeClause.replace('tenant_id', 'i.tenant_id')}
        ORDER BY i.due_date ASC
        LIMIT 10
      `,
      tenantScopeParams,
    ),
  ]);

  const items: NotificationItem[] = [];

  for (const inv of overdueRes.rows) {
    const remaining = Math.max(0, Number(inv.total_idr) - Number(inv.paid_idr));
    items.push({
      id: `overdue:${inv.id}`,
      category: 'INVOICE_OVERDUE',
      severity: 'danger',
      title: `Overdue Invoice ${inv.invoice_number}`,
      description: `${inv.tenant_name} · ${formatIdr(remaining)} overdue by ${inv.days_overdue}d (due ${inv.due_date})`,
      href: `/billing?invoiceId=${inv.id}`,
      entityId: inv.id,
      timestamp: `${inv.due_date}T00:00:00.000Z`,
      meta: { daysOverdue: inv.days_overdue, remainingIdr: remaining },
    });
  }

  for (const app of inquiriesRes.rows) {
    const decrypted = decryptAllStageData(app.encrypted_stage_data);
    const companyName =
      (typeof decrypted.stage1?.companyName === 'string' && decrypted.stage1.companyName) ||
      app.tenant_name ||
      'New Tenant Inquiry';
    items.push({
      id: `inquiry:${app.id}`,
      category: 'INQUIRY_REVIEW',
      severity: 'info',
      title: isClient
        ? `Application Under Review: ${companyName}`
        : `New Inquiry Awaiting Review: ${companyName}`,
      description: isClient
        ? 'Submitted onboarding application is awaiting admin verification.'
        : 'Review decrypted profile, verify legal documents, and prepare contract.',
      href: `/onboarding/${app.id}`,
      entityId: app.id,
      timestamp: (app.submitted_at ?? app.updated_at).toISOString(),
    });
  }

  for (const app of pendingContractsRes.rows) {
    const decrypted = decryptAllStageData(app.encrypted_stage_data);
    const companyName =
      (typeof decrypted.stage1?.companyName === 'string' && decrypted.stage1.companyName) ||
      app.tenant_name ||
      'Tenant Onboarding';
    items.push({
      id: `pending-contract:${app.id}`,
      category: 'CONTRACT_PENDING_SIGNATURE',
      severity: 'warning',
      title: `Contract Pending Signature: ${app.contract_number ?? companyName}`,
      description: isClient
        ? `${companyName} — contract prepared and awaiting final signature & activation.`
        : `${companyName} — ready for final activation to lock units & issue invoices.`,
      href: `/onboarding/${app.id}`,
      entityId: app.id,
      timestamp: app.updated_at.toISOString(),
    });
  }

  for (const ctr of expiringRes.rows) {
    items.push({
      id: `expiring:${ctr.id}`,
      category: 'CONTRACT_EXPIRING_SOON',
      severity: 'warning',
      title: `Contract Expiring in ${ctr.days_until_expiry}d: ${ctr.contract_number}`,
      description: `${ctr.tenant_name} · Lease ends ${ctr.end_date}`,
      href: `/contracts?contractId=${ctr.id}`,
      entityId: ctr.id,
      timestamp: `${ctr.end_date}T00:00:00.000Z`,
      meta: { daysUntilExpiry: ctr.days_until_expiry, endDate: ctr.end_date },
    });
  }

  const response: NotificationsResponse = {
    unreadCount: items.length,
    counts: {
      inquiryReview: inquiriesRes.rows.length,
      contractPendingSignature: pendingContractsRes.rows.length,
      contractExpiringSoon: expiringRes.rows.length,
      invoiceOverdue: overdueRes.rows.length,
    },
    items,
  };

  return c.json(response, 200);
});
