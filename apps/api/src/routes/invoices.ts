import {
  type InvoiceDetailResponse,
  type InvoiceItemDto,
  type InvoiceListItem,
  type PaymentDto,
  invoiceListQuerySchema,
  recordPaymentBodySchema,
  uuidSchema,
} from '@intiva/shared';
import { Hono } from 'hono';
import { pool } from '../db/index.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import { renderDocumentPdf } from '../lib/pdf.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';

export const invoicesRouter = new Hono<{ Variables: AuthVariables }>();

const EFFECTIVE_STATUS_EXPR = `
  CASE
    WHEN i.status IN ('ISSUED', 'PARTIAL') AND i.due_date < CURRENT_DATE THEN 'OVERDUE'
    ELSE i.status::text
  END
`;

interface InvoiceRow {
  id: string;
  invoice_number: string;
  contract_id: string;
  contract_number: string;
  tenant_id: string;
  tenant_name: string;
  installment_no: number;
  issue_date: string;
  due_date: string;
  subtotal_idr: string | number;
  tax_idr: string | number;
  total_idr: string | number;
  paid_idr: string | number;
  status: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
  effective_status: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
  days_overdue: number;
  item_count: number;
  payment_count: number;
  created_at: Date;
  updated_at: Date;
}

function mapInvoiceRow(row: InvoiceRow): InvoiceListItem {
  const totalIdr = Number(row.total_idr);
  const paidIdr = Number(row.paid_idr);
  const isOverdue = row.effective_status === 'OVERDUE';
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    contractId: row.contract_id,
    contractNumber: row.contract_number,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    installmentNo: Number(row.installment_no),
    issueDate: row.issue_date,
    dueDate: row.due_date,
    subtotalIdr: Number(row.subtotal_idr),
    taxIdr: Number(row.tax_idr),
    totalIdr,
    paidIdr,
    remainingIdr: Math.max(0, totalIdr - paidIdr),
    status: row.status,
    effectiveStatus: row.effective_status,
    isOverdue,
    daysOverdue: isOverdue ? Math.max(0, Number(row.days_overdue)) : 0,
    itemCount: Number(row.item_count),
    paymentCount: Number(row.payment_count),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function fetchInvoiceDetail(
  invoiceId: string,
): Promise<InvoiceDetailResponse | null> {
  interface InvoiceDetailRow extends InvoiceRow {
    legal_entity_type: string | null;
    pic_name: string;
    pic_email: string;
    pic_phone: string;
    npwp: string | null;
    address: string | null;
    contract_start_date: string;
    contract_end_date: string;
    contract_scheme: 'LUNAS' | 'TERMIN' | 'DP';
    contract_status: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED';
  }

  const [invRes, itemsRes, paymentsRes] = await Promise.all([
    pool.query<InvoiceDetailRow>(
      `
        SELECT
          i.id,
          i.invoice_number,
          i.contract_id,
          tc.contract_number,
          tc.start_date::text AS contract_start_date,
          tc.end_date::text AS contract_end_date,
          tc.scheme AS contract_scheme,
          tc.status AS contract_status,
          i.tenant_id,
          t.name AS tenant_name,
          t.legal_entity_type,
          t.pic_name,
          t.pic_email,
          t.pic_phone,
          t.npwp,
          t.address,
          i.installment_no,
          i.issue_date::text AS issue_date,
          i.due_date::text AS due_date,
          i.subtotal_idr,
          i.tax_idr,
          i.total_idr,
          i.paid_idr,
          i.status,
          ${EFFECTIVE_STATUS_EXPR} AS effective_status,
          GREATEST(0, (CURRENT_DATE - i.due_date))::int AS days_overdue,
          (SELECT COUNT(*)::int FROM invoice_items ii WHERE ii.invoice_id = i.id) AS item_count,
          (SELECT COUNT(*)::int FROM payments p WHERE p.invoice_id = i.id) AS payment_count,
          i.created_at,
          i.updated_at
        FROM invoices i
        INNER JOIN tenant_contracts tc ON tc.id = i.contract_id
        INNER JOIN tenants t ON t.id = i.tenant_id
        WHERE i.id = $1
        LIMIT 1
      `,
      [invoiceId],
    ),
    pool.query<{
      id: string;
      invoice_id: string;
      description: string;
      quantity: string | number;
      unit_price_idr: string | number;
      amount_idr: string | number;
    }>(
      `
        SELECT id, invoice_id, description, quantity, unit_price_idr, amount_idr
        FROM invoice_items
        WHERE invoice_id = $1
        ORDER BY id ASC
      `,
      [invoiceId],
    ),
    pool.query<{
      id: string;
      invoice_id: string;
      amount_idr: string | number;
      payment_date: Date;
      payment_method: string;
      reference_no: string | null;
      receipt_url: string | null;
      recorded_by: string | null;
      recorded_by_name: string | null;
      notes: string | null;
      created_at: Date;
    }>(
      `
        SELECT
          p.id,
          p.invoice_id,
          p.amount_idr,
          p.payment_date,
          p.payment_method,
          p.reference_no,
          p.receipt_url,
          p.recorded_by,
          u.full_name AS recorded_by_name,
          p.notes,
          p.created_at
        FROM payments p
        LEFT JOIN users u ON u.id = p.recorded_by
        WHERE p.invoice_id = $1
        ORDER BY p.payment_date DESC, p.created_at DESC
      `,
      [invoiceId],
    ),
  ]);

  const row = invRes.rows[0];
  if (!row) return null;

  const base = mapInvoiceRow(row);
  const items: InvoiceItemDto[] = itemsRes.rows.map((it) => ({
    id: it.id,
    invoiceId: it.invoice_id,
    description: it.description,
    quantity: Number(it.quantity),
    unitPriceIdr: Number(it.unit_price_idr),
    amountIdr: Number(it.amount_idr),
  }));

  const payments: PaymentDto[] = paymentsRes.rows.map((p) => ({
    id: p.id,
    invoiceId: p.invoice_id,
    amountIdr: Number(p.amount_idr),
    paymentDate: p.payment_date.toISOString(),
    paymentMethod: p.payment_method,
    referenceNo: p.reference_no,
    receiptUrl: p.receipt_url,
    recordedBy: p.recorded_by,
    recordedByName: p.recorded_by_name,
    notes: p.notes,
    createdAt: p.created_at.toISOString(),
  }));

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
    contract: {
      id: row.contract_id,
      contractNumber: row.contract_number,
      startDate: row.contract_start_date,
      endDate: row.contract_end_date,
      scheme: row.contract_scheme,
      status: row.contract_status,
    },
    items,
    payments,
  };
}

/**
 * GET /api/invoices
 * Billing ledger listing with live derived OVERDUE status and portfolio totals.
 */
invoicesRouter.get('/', requireAuth, async (c) => {
  const query = invoiceListQuerySchema.parse({
    status: c.req.query('status') || undefined,
    contractId: c.req.query('contractId') || undefined,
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
            totalCount: 0,
            issuedCount: 0,
            partialCount: 0,
            paidCount: 0,
            overdueCount: 0,
            totalInvoicedIdr: 0,
            totalPaidIdr: 0,
            totalOutstandingIdr: 0,
            overdueAmountIdr: 0,
          },
        },
        200,
      );
    }
    conditions.push(`i.tenant_id = ${pushParam(user.tenantId)}`);
  } else if (query.tenantId) {
    conditions.push(`i.tenant_id = ${pushParam(query.tenantId)}`);
  }

  if (query.contractId) {
    conditions.push(`i.contract_id = ${pushParam(query.contractId)}`);
  }

  if (query.status) {
    if (query.status === 'OVERDUE') {
      conditions.push(`i.status IN ('ISSUED', 'PARTIAL') AND i.due_date < CURRENT_DATE`);
    } else if (query.status === 'ISSUED' || query.status === 'PARTIAL') {
      conditions.push(`(${EFFECTIVE_STATUS_EXPR}) = ${pushParam(query.status)}`);
    } else {
      conditions.push(`i.status = ${pushParam(query.status)}`);
    }
  }

  if (query.search) {
    const p = pushParam(`%${query.search}%`);
    conditions.push(
      `(i.invoice_number ILIKE ${p} OR tc.contract_number ILIKE ${p} OR t.name ILIKE ${p})`,
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (query.page - 1) * query.pageSize;
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const summaryConditions: string[] = [];
  const summaryParams: unknown[] = [];
  if (user.role === 'client' && user.tenantId) {
    summaryParams.push(user.tenantId);
    summaryConditions.push(`i.tenant_id = $1`);
  } else if (query.tenantId) {
    summaryParams.push(query.tenantId);
    summaryConditions.push(`i.tenant_id = $1`);
  }
  if (query.contractId) {
    summaryParams.push(query.contractId);
    summaryConditions.push(`i.contract_id = $${summaryParams.length}`);
  }
  const summaryWhere =
    summaryConditions.length > 0 ? `WHERE ${summaryConditions.join(' AND ')}` : '';

  const [listRes, countRes, summaryRes] = await Promise.all([
    pool.query<InvoiceRow>(
      `
        SELECT
          i.id,
          i.invoice_number,
          i.contract_id,
          tc.contract_number,
          i.tenant_id,
          t.name AS tenant_name,
          i.installment_no,
          i.issue_date::text AS issue_date,
          i.due_date::text AS due_date,
          i.subtotal_idr,
          i.tax_idr,
          i.total_idr,
          i.paid_idr,
          i.status,
          ${EFFECTIVE_STATUS_EXPR} AS effective_status,
          GREATEST(0, (CURRENT_DATE - i.due_date))::int AS days_overdue,
          COALESCE(ii.item_count, 0)::int AS item_count,
          COALESCE(pm.payment_count, 0)::int AS payment_count,
          i.created_at,
          i.updated_at
        FROM invoices i
        INNER JOIN tenant_contracts tc ON tc.id = i.contract_id
        INNER JOIN tenants t ON t.id = i.tenant_id
        LEFT JOIN (
          SELECT invoice_id, COUNT(*)::int AS item_count FROM invoice_items GROUP BY invoice_id
        ) ii ON ii.invoice_id = i.id
        LEFT JOIN (
          SELECT invoice_id, COUNT(*)::int AS payment_count FROM payments GROUP BY invoice_id
        ) pm ON pm.invoice_id = i.id
        ${whereClause}
        ORDER BY
          CASE
            WHEN i.status IN ('ISSUED', 'PARTIAL') AND i.due_date < CURRENT_DATE THEN 0
            WHEN i.status = 'PARTIAL' THEN 1
            WHEN i.status = 'ISSUED' THEN 2
            WHEN i.status = 'PAID' THEN 3
            ELSE 4
          END,
          i.due_date ASC,
          i.invoice_number ASC
        LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      [...params, query.pageSize, offset],
    ),
    pool.query<{ total: number }>(
      `
        SELECT COUNT(*)::int AS total
        FROM invoices i
        INNER JOIN tenant_contracts tc ON tc.id = i.contract_id
        INNER JOIN tenants t ON t.id = i.tenant_id
        ${whereClause}
      `,
      params,
    ),
    pool.query<{
      total_count: number;
      issued_count: number;
      partial_count: number;
      paid_count: number;
      overdue_count: number;
      total_invoiced_idr: string | number;
      total_paid_idr: string | number;
      total_outstanding_idr: string | number;
      overdue_amount_idr: string | number;
    }>(
      `
        SELECT
          COUNT(*) FILTER (WHERE i.status <> 'VOID')::int AS total_count,
          COUNT(*) FILTER (WHERE i.status = 'ISSUED' AND i.due_date >= CURRENT_DATE)::int AS issued_count,
          COUNT(*) FILTER (WHERE i.status = 'PARTIAL' AND i.due_date >= CURRENT_DATE)::int AS partial_count,
          COUNT(*) FILTER (WHERE i.status = 'PAID')::int AS paid_count,
          COUNT(*) FILTER (WHERE i.status IN ('ISSUED', 'PARTIAL') AND i.due_date < CURRENT_DATE)::int AS overdue_count,
          COALESCE(SUM(i.total_idr) FILTER (WHERE i.status <> 'VOID'), 0)::bigint AS total_invoiced_idr,
          COALESCE(SUM(i.paid_idr) FILTER (WHERE i.status <> 'VOID'), 0)::bigint AS total_paid_idr,
          COALESCE(SUM(GREATEST(0, i.total_idr - i.paid_idr)) FILTER (WHERE i.status NOT IN ('VOID', 'PAID')), 0)::bigint AS total_outstanding_idr,
          COALESCE(SUM(GREATEST(0, i.total_idr - i.paid_idr)) FILTER (WHERE i.status IN ('ISSUED', 'PARTIAL') AND i.due_date < CURRENT_DATE), 0)::bigint AS overdue_amount_idr
        FROM invoices i
        ${summaryWhere}
      `,
      summaryParams,
    ),
  ]);

  const s = summaryRes.rows[0] ?? {
    total_count: 0,
    issued_count: 0,
    partial_count: 0,
    paid_count: 0,
    overdue_count: 0,
    total_invoiced_idr: 0,
    total_paid_idr: 0,
    total_outstanding_idr: 0,
    overdue_amount_idr: 0,
  };

  return c.json(
    {
      items: listRes.rows.map(mapInvoiceRow),
      total: countRes.rows[0]?.total ?? 0,
      page: query.page,
      pageSize: query.pageSize,
      summary: {
        totalCount: s.total_count,
        issuedCount: s.issued_count,
        partialCount: s.partial_count,
        paidCount: s.paid_count,
        overdueCount: s.overdue_count,
        totalInvoicedIdr: Number(s.total_invoiced_idr),
        totalPaidIdr: Number(s.total_paid_idr),
        totalOutstandingIdr: Number(s.total_outstanding_idr),
        overdueAmountIdr: Number(s.overdue_amount_idr),
      },
    },
    200,
  );
});

/**
 * GET /api/invoices/:id
 */
invoicesRouter.get('/:id', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid invoice ID UUID');
  }

  const user = c.get('user')!;
  const detail = await fetchInvoiceDetail(id);
  if (!detail) {
    throw new NotFoundError('Invoice not found');
  }

  if (user.role === 'client' && detail.tenantId !== user.tenantId) {
    throw new ForbiddenError('You are only permitted to access your own tenant invoices');
  }

  return c.json({ invoice: detail }, 200);
});

/**
 * POST /api/invoices/:id/payments
 * Records a payment transactionally with overpayment guard (`400`), recalculates `paid_idr`,
 * transitions status (`ISSUED` -> `PARTIAL` -> `PAID`), and writes `audit_logs`.
 */
invoicesRouter.post('/:id/payments', requireAuth, requireRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid invoice ID UUID');
  }

  const body = await c.req.json();
  const parsed = recordPaymentBodySchema.parse(body);
  const user = c.get('user')!;

  const client = await pool.connect();
  let createdPaymentId: string;

  try {
    await client.query('BEGIN');

    // Lock invoice row for consistent balance check
    const invRes = await client.query<{
      id: string;
      invoice_number: string;
      total_idr: string | number;
      paid_idr: string | number;
      status: string;
    }>(
      `
        SELECT id, invoice_number, total_idr, paid_idr, status
        FROM invoices
        WHERE id = $1
        FOR UPDATE
      `,
      [id],
    );

    const inv = invRes.rows[0];
    if (!inv) {
      throw new NotFoundError('Invoice not found');
    }
    if (inv.status === 'VOID' || inv.status === 'DRAFT') {
      throw new BadRequestError(`Cannot record payment for invoice with status ${inv.status}`);
    }

    const totalIdr = Number(inv.total_idr);
    const currentPaidIdr = Number(inv.paid_idr);
    const remainingIdr = totalIdr - currentPaidIdr;

    if (inv.status === 'PAID' || remainingIdr <= 0) {
      throw new BadRequestError('Invoice is already fully paid');
    }

    if (parsed.amountIdr > remainingIdr) {
      throw new BadRequestError(
        `Overpayment rejected: payment of ${parsed.amountIdr} IDR exceeds remaining balance of ${remainingIdr} IDR`,
        {
          attemptedAmountIdr: parsed.amountIdr,
          remainingBalanceIdr: remainingIdr,
          totalIdr,
          paidIdr: currentPaidIdr,
        },
      );
    }

    const payRes = await client.query<{ id: string }>(
      `
        INSERT INTO payments (
          invoice_id,
          amount_idr,
          payment_date,
          payment_method,
          reference_no,
          receipt_url,
          recorded_by,
          notes
        )
        VALUES ($1, $2, COALESCE($3::timestamptz, NOW()), $4, $5, $6, $7, $8)
        RETURNING id
      `,
      [
        id,
        parsed.amountIdr,
        parsed.paymentDate ?? null,
        parsed.paymentMethod,
        parsed.referenceNo ?? null,
        parsed.receiptUrl ?? null,
        user.id,
        parsed.notes ?? null,
      ],
    );

    createdPaymentId = payRes.rows[0]!.id;

    // Recalculate authoritative paid_idr from ledger
    const sumRes = await client.query<{ sum_paid: string | number }>(
      `SELECT COALESCE(SUM(amount_idr), 0)::bigint AS sum_paid FROM payments WHERE invoice_id = $1`,
      [id],
    );
    const newPaidIdr = Number(sumRes.rows[0]?.sum_paid ?? 0);
    const nextStatus = newPaidIdr >= totalIdr ? 'PAID' : 'PARTIAL';

    await client.query(
      `
        UPDATE invoices
        SET paid_idr = $1, status = $2, updated_at = NOW()
        WHERE id = $3
      `,
      [newPaidIdr, nextStatus, id],
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('PAYMENT', $1, 'RECORDED', $2, $3::jsonb)
      `,
      [
        createdPaymentId,
        user.id,
        JSON.stringify({
          invoiceId: id,
          invoiceNumber: inv.invoice_number,
          amountIdr: parsed.amountIdr,
          paymentMethod: parsed.paymentMethod,
          referenceNo: parsed.referenceNo ?? null,
          previousStatus: inv.status,
          newStatus: nextStatus,
          newPaidIdr,
          totalIdr,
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

  const detail = await fetchInvoiceDetail(id);
  const payment = detail?.payments.find((p) => p.id === createdPaymentId) ?? null;

  return c.json({ payment, invoice: detail }, 201);
});

/**
 * GET /api/invoices/:id/pdf
 * Authenticated PDF proxy calling apps/spatial `POST /documents/render` with RBAC/tenant ownership check.
 */
invoicesRouter.get('/:id/pdf', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid invoice ID UUID');
  }

  const user = c.get('user')!;
  const detail = await fetchInvoiceDetail(id);
  if (!detail) {
    throw new NotFoundError('Invoice not found');
  }

  if (user.role === 'client' && detail.tenantId !== user.tenantId) {
    throw new ForbiddenError('You are only permitted to download PDFs for your own tenant invoices');
  }

  const safeNum = detail.invoiceNumber.replace(/[^A-Za-z0-9_.-]+/g, '_');
  const rendered = await renderDocumentPdf(
    'invoice',
    {
      invoice_number: detail.invoiceNumber,
      contract_number: detail.contractNumber,
      installment_no: detail.installmentNo,
      issue_date: detail.issueDate,
      due_date: detail.dueDate,
      payment_scheme: detail.contract.scheme,
      effective_status: detail.effectiveStatus,
      tenant_name: detail.tenant.name,
      tenant_legal_entity: detail.tenant.legalEntityType,
      tenant_pic_name: detail.tenant.picName,
      tenant_pic_email: detail.tenant.picEmail,
      tenant_pic_phone: detail.tenant.picPhone,
      tenant_npwp: detail.tenant.npwp,
      tenant_address: detail.tenant.address,
      subtotal_idr: detail.subtotalIdr,
      tax_idr: detail.taxIdr,
      total_idr: detail.totalIdr,
      paid_idr: detail.paidIdr,
      remaining_idr: detail.remainingIdr,
      items: detail.items.map((it) => ({
        description: it.description,
        quantity: it.quantity,
        unit_price_idr: it.unitPriceIdr,
        amount_idr: it.amountIdr,
      })),
      payments: detail.payments.map((p) => ({
        payment_date: p.paymentDate.slice(0, 10),
        payment_method: p.paymentMethod,
        reference_no: p.referenceNo,
        amount_idr: p.amountIdr,
      })),
    },
    `INTIVA_INVOICE_${safeNum}.pdf`,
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
