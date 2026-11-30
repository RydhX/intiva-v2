import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { pool } from './db/index.js';

const FLOOR_2_ID = '20000000-0000-4000-8000-000000000004';
const TENANT_NUSANTARA_ID = '40000000-0000-4000-8000-000000000001';
const TENANT_KOPI_SENJA_ID = '40000000-0000-4000-8000-000000000002';
const SEEDED_CTR_001_ID = '50000000-0000-4000-8000-000000000001'; // Nusantara
const SEEDED_CTR_002_ID = '50000000-0000-4000-8000-000000000002'; // Kopi Senja
const SEEDED_INV_001_ID = '60000000-0000-4000-8000-000000000001'; // Kopi Senja
const SEEDED_INV_002_ID = '60000000-0000-4000-8000-000000000002'; // Nusantara

function extractCookieHeader(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return '';
  return setCookie.split(';')[0] ?? '';
}

async function loginAs(
  app: ReturnType<typeof createApp>,
  email: string,
  password: string,
): Promise<{ res: Response; cookie: string }> {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return { res, cookie: extractCookieHeader(res) };
}

describe('Phase 2 Commercial Engine — Anti Double-Booking, Exact IDR Billing, Payments, PDF & Live Dashboard', () => {
  const app = createApp();
  let adminCookie = '';
  let internalCookie = '';
  let clientCookie = '';

  const createdTenantIds: string[] = [];
  const createdAssetIds: string[] = [];
  const createdContractIds: string[] = [];

  async function createTestSpaceAsset(code: string, areaSqm = 80): Promise<string> {
    const res = await pool.query<{ id: string }>(
      `
        INSERT INTO assets (location_id, code, name, category, sub_type, status, area_sqm, base_price_idr)
        VALUES ($1, $2, $3, 'SPACE', 'OFFICE', 'AVAILABLE', $4, 15000000)
        RETURNING id
      `,
      [FLOOR_2_ID, code, `Phase2 Test Room ${code}`, areaSqm.toFixed(2)],
    );
    const id = res.rows[0]!.id;
    createdAssetIds.push(id);
    return id;
  }

  beforeAll(async () => {
    const [admin, internal, client] = await Promise.all([
      loginAs(app, 'admin@intiva.id', 'Admin123!'),
      loginAs(app, 'ops@intiva.id', 'Internal123!'),
      loginAs(app, 'client@nusantaratech.co.id', 'Client123!'),
    ]);
    expect(admin.res.status).toBe(200);
    expect(internal.res.status).toBe(200);
    expect(client.res.status).toBe(200);
    adminCookie = admin.cookie;
    internalCookie = internal.cookie;
    clientCookie = client.cookie;
  });

  afterAll(async () => {
    // Clean up all Phase 2 test records in strict FK order so seeded DB remains clean
    if (createdContractIds.length > 0) {
      await pool.query(
        `DELETE FROM payments WHERE invoice_id IN (SELECT id FROM invoices WHERE contract_id = ANY($1::uuid[]))`,
        [createdContractIds],
      );
      await pool.query(
        `DELETE FROM invoice_items WHERE invoice_id IN (SELECT id FROM invoices WHERE contract_id = ANY($1::uuid[]))`,
        [createdContractIds],
      );
      await pool.query(`DELETE FROM invoices WHERE contract_id = ANY($1::uuid[])`, [
        createdContractIds,
      ]);
      await pool.query(`DELETE FROM contract_assets WHERE contract_id = ANY($1::uuid[])`, [
        createdContractIds,
      ]);
      await pool.query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[])`, [
        createdContractIds,
      ]);
      await pool.query(`DELETE FROM tenant_contracts WHERE id = ANY($1::uuid[])`, [
        createdContractIds,
      ]);
    }
    if (createdAssetIds.length > 0) {
      await pool.query(`DELETE FROM asset_activities WHERE asset_id = ANY($1::uuid[])`, [
        createdAssetIds,
      ]);
      await pool.query(`DELETE FROM assets WHERE id = ANY($1::uuid[])`, [createdAssetIds]);
    }
    if (createdTenantIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[])`, [
        createdTenantIds,
      ]);
      await pool.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [createdTenantIds]);
    }
  });

  it('supports Tenants CRUD for admin, read-only for internal, and tenant isolation for client', async () => {
    // Internal can read tenants list
    const listInternal = await app.request('/api/tenants', {
      headers: { cookie: internalCookie },
    });
    expect(listInternal.status).toBe(200);
    const listBody = (await listInternal.json()) as { items: Array<{ id: string }> };
    expect(listBody.items.length).toBeGreaterThanOrEqual(4);

    // Internal cannot create tenant (read-only RBAC)
    const createInternal = await app.request('/api/tenants', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: internalCookie },
      body: JSON.stringify({
        name: 'PT Forbidden Internal',
        legalEntityType: 'PT',
        picName: 'Ops User',
        picEmail: 'ops@example.com',
        picPhone: '+62-811-0000-0001',
      }),
    });
    expect(createInternal.status).toBe(403);

    // Admin creates & patches a tenant
    const uniqueName = `PT Phase2 Test Tenant ${Date.now()}`;
    const createRes = await app.request('/api/tenants', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        name: uniqueName,
        legalEntityType: 'PT',
        picName: 'Dian Pratiwi',
        picEmail: 'dian@phase2test.co.id',
        picPhone: '+62-811-9988-7766',
        npwp: '09.111.222.3-423.000',
        address: 'Jl. Moch. Toha 77, Bandung',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { tenant: { id: string; picName: string } };
    createdTenantIds.push(created.tenant.id);
    expect(created.tenant.picName).toBe('Dian Pratiwi');

    const patchRes = await app.request(`/api/tenants/${created.tenant.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ picName: 'Dian Pratiwi Updated' }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { tenant: { picName: string } };
    expect(patched.tenant.picName).toBe('Dian Pratiwi Updated');

    // Client can read own tenant but gets 403 on another tenant
    const ownTenant = await app.request(`/api/tenants/${TENANT_NUSANTARA_ID}`, {
      headers: { cookie: clientCookie },
    });
    expect(ownTenant.status).toBe(200);
    const ownBody = (await ownTenant.json()) as {
      tenant: { totalLeasedAreaSqm: number; contracts: unknown[]; leasedAssets: unknown[] };
    };
    expect(ownBody.tenant.totalLeasedAreaSqm).toBeGreaterThan(0);
    expect(ownBody.tenant.leasedAssets.length).toBeGreaterThan(0);

    const otherTenant = await app.request(`/api/tenants/${TENANT_KOPI_SENJA_ID}`, {
      headers: { cookie: clientCookie },
    });
    expect(otherTenant.status).toBe(403);
  });

  it('prevents double-booking with 409 Conflict under both sequential and concurrent activation, and releases asset on terminate', async () => {
    const suffix = Date.now();
    const roomA = await createTestSpaceAsset(`P2-LOCK-A-${suffix}`);
    const roomB = await createTestSpaceAsset(`P2-LOCK-B-${suffix}`);

    // Create two DRAFT contracts targeting roomA
    const mkDraft = async (num: string, assetId: string) => {
      const res = await app.request('/api/contracts', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({
          contractNumber: num,
          tenantId: TENANT_NUSANTARA_ID,
          startDate: '2026-12-01',
          endDate: '2027-11-30',
          totalValueIdr: 120_000_000,
          scheme: 'LUNAS',
          installmentCount: 1,
          dpPercentage: 0,
          utilitiesIncluded: false,
          assets: [{ assetId, agreedPriceIdr: 120_000_000 }],
        }),
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as { contract: { id: string } };
      createdContractIds.push(body.contract.id);
      return body.contract.id;
    };

    const ctr1 = await mkDraft(`CTR/P2-SEQ-1/${suffix}`, roomA);
    const ctr2 = await mkDraft(`CTR/P2-SEQ-2/${suffix}`, roomA);

    // Sequential: first activation succeeds (200)
    const act1 = await app.request(`/api/contracts/${ctr1}/activate`, {
      method: 'POST',
      headers: { cookie: adminCookie },
    });
    expect(act1.status).toBe(200);
    const act1Body = (await act1.json()) as {
      contract: { status: string; assets: Array<{ status: string; isActiveAllocation: boolean }> };
    };
    expect(act1Body.contract.status).toBe('ACTIVE');
    expect(act1Body.contract.assets[0]!.status).toBe('OCCUPIED');
    expect(act1Body.contract.assets[0]!.isActiveAllocation).toBe(true);

    // Sequential: second overlapping activation MUST fail with 409 Conflict
    const act2 = await app.request(`/api/contracts/${ctr2}/activate`, {
      method: 'POST',
      headers: { cookie: adminCookie },
    });
    expect(act2.status).toBe(409);

    // Editing an ACTIVE contract must fail with 409 Conflict
    const editActive = await app.request(`/api/contracts/${ctr1}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ notes: 'Should be blocked' }),
    });
    expect(editActive.status).toBe(409);

    // Concurrent race on roomB: exactly ONE 200 and ONE 409
    const race1 = await mkDraft(`CTR/P2-RACE-1/${suffix}`, roomB);
    const race2 = await mkDraft(`CTR/P2-RACE-2/${suffix}`, roomB);
    const [r1, r2] = await Promise.all([
      app.request(`/api/contracts/${race1}/activate`, {
        method: 'POST',
        headers: { cookie: adminCookie },
      }),
      app.request(`/api/contracts/${race2}/activate`, {
        method: 'POST',
        headers: { cookie: adminCookie },
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Terminate ctr1 -> releases roomA back to AVAILABLE
    const termRes = await app.request(`/api/contracts/${ctr1}/terminate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ reason: 'Early termination test' }),
    });
    expect(termRes.status).toBe(200);
    const termBody = (await termRes.json()) as {
      contract: { status: string; assets: Array<{ status: string; isActiveAllocation: boolean }> };
    };
    expect(termBody.contract.status).toBe('TERMINATED');
    expect(termBody.contract.assets[0]!.status).toBe('AVAILABLE');
    expect(termBody.contract.assets[0]!.isActiveAllocation).toBe(false);

    // Now ctr2 CAN activate cleanly on the released roomA!
    const act2Retry = await app.request(`/api/contracts/${ctr2}/activate`, {
      method: 'POST',
      headers: { cookie: adminCookie },
    });
    expect(act2Retry.status).toBe(200);
  });

  it('auto-generates invoices matching total_value_idr to the exact Rupiah for LUNAS, TERMIN, and DP', async () => {
    const suffix = Date.now();
    const roomLunas = await createTestSpaceAsset(`P2-LUNAS-${suffix}`);
    const roomTermin = await createTestSpaceAsset(`P2-TERMIN-${suffix}`);
    const roomDp = await createTestSpaceAsset(`P2-DP-${suffix}`);

    // 1. LUNAS
    const lunasTotal = 185_500_000;
    const cLunas = await app.request('/api/contracts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        contractNumber: `CTR/P2-LUNAS/${suffix}`,
        tenantId: TENANT_NUSANTARA_ID,
        startDate: '2026-12-01',
        endDate: '2027-11-30',
        totalValueIdr: lunasTotal,
        scheme: 'LUNAS',
        installmentCount: 1,
        dpPercentage: 0,
        assets: [{ assetId: roomLunas, agreedPriceIdr: lunasTotal }],
      }),
    });
    expect(cLunas.status).toBe(201);
    const lunasId = ((await cLunas.json()) as { contract: { id: string } }).contract.id;
    createdContractIds.push(lunasId);

    const actLunas = await app.request(`/api/contracts/${lunasId}/activate`, {
      method: 'POST',
      headers: { cookie: adminCookie },
    });
    expect(actLunas.status).toBe(200);
    const lunasDetail = (
      (await actLunas.json()) as { contract: { invoices: Array<{ totalIdr: number }> } }
    ).contract;
    expect(lunasDetail.invoices).toHaveLength(1);
    expect(lunasDetail.invoices.reduce((s, i) => s + i.totalIdr, 0)).toBe(lunasTotal);

    // 2. TERMIN with non-divisible Rupiah (100,000,001 / 3)
    const terminTotal = 100_000_001;
    const cTermin = await app.request('/api/contracts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        contractNumber: `CTR/P2-TERMIN/${suffix}`,
        tenantId: TENANT_NUSANTARA_ID,
        startDate: '2026-12-01',
        endDate: '2027-11-30',
        totalValueIdr: terminTotal,
        scheme: 'TERMIN',
        installmentCount: 3,
        dpPercentage: 0,
        assets: [{ assetId: roomTermin, agreedPriceIdr: terminTotal }],
      }),
    });
    expect(cTermin.status).toBe(201);
    const terminId = ((await cTermin.json()) as { contract: { id: string } }).contract.id;
    createdContractIds.push(terminId);

    const actTermin = await app.request(`/api/contracts/${terminId}/activate`, {
      method: 'POST',
      headers: { cookie: adminCookie },
    });
    expect(actTermin.status).toBe(200);
    const terminDetail = (
      (await actTermin.json()) as { contract: { invoices: Array<{ totalIdr: number }> } }
    ).contract;
    expect(terminDetail.invoices).toHaveLength(3);
    expect(terminDetail.invoices.reduce((s, i) => s + i.totalIdr, 0)).toBe(terminTotal);

    // 3. DP with tricky percentage (33.33% DP + 3 installments on 100,000,001)
    const dpTotal = 100_000_001;
    const cDp = await app.request('/api/contracts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        contractNumber: `CTR/P2-DP/${suffix}`,
        tenantId: TENANT_NUSANTARA_ID,
        startDate: '2026-12-01',
        endDate: '2027-11-30',
        totalValueIdr: dpTotal,
        scheme: 'DP',
        installmentCount: 3,
        dpPercentage: 33.33,
        assets: [{ assetId: roomDp, agreedPriceIdr: dpTotal }],
      }),
    });
    expect(cDp.status).toBe(201);
    const dpId = ((await cDp.json()) as { contract: { id: string } }).contract.id;
    createdContractIds.push(dpId);

    const actDp = await app.request(`/api/contracts/${dpId}/activate`, {
      method: 'POST',
      headers: { cookie: adminCookie },
    });
    expect(actDp.status).toBe(200);
    const dpDetail = (
      (await actDp.json()) as { contract: { invoices: Array<{ totalIdr: number }> } }
    ).contract;
    expect(dpDetail.invoices).toHaveLength(4); // 1 DP + 3 installments
    expect(dpDetail.invoices.reduce((s, i) => s + i.totalIdr, 0)).toBe(dpTotal);
  });

  it('handles PARTIAL -> PAID transitions, rejects overpayment with 400, enforces RBAC, and derives OVERDUE status', async () => {
    const suffix = Date.now();
    const roomPay = await createTestSpaceAsset(`P2-PAY-${suffix}`);

    // Create a contract with past startDate so invoice #1 is immediately OVERDUE
    const ctrRes = await app.request('/api/contracts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        contractNumber: `CTR/P2-PAY/${suffix}`,
        tenantId: TENANT_NUSANTARA_ID,
        startDate: '2025-01-01',
        endDate: '2027-12-31',
        totalValueIdr: 50_000_000,
        scheme: 'LUNAS',
        installmentCount: 1,
        dpPercentage: 0,
        assets: [{ assetId: roomPay, agreedPriceIdr: 50_000_000 }],
      }),
    });
    expect(ctrRes.status).toBe(201);
    const ctrId = ((await ctrRes.json()) as { contract: { id: string } }).contract.id;
    createdContractIds.push(ctrId);

    const actRes = await app.request(`/api/contracts/${ctrId}/activate`, {
      method: 'POST',
      headers: { cookie: adminCookie },
    });
    expect(actRes.status).toBe(200);
    const invoiceId = (
      (await actRes.json()) as { contract: { invoices: Array<{ id: string }> } }
    ).contract.invoices[0]!.id;

    // Verify derived OVERDUE status via GET /api/invoices?status=OVERDUE
    const overdueRes = await app.request('/api/invoices?status=OVERDUE', {
      headers: { cookie: adminCookie },
    });
    expect(overdueRes.status).toBe(200);
    const overdueBody = (await overdueRes.json()) as {
      items: Array<{ id: string; effectiveStatus: string; isOverdue: boolean }>;
    };
    const foundOverdue = overdueBody.items.find((i) => i.id === invoiceId);
    expect(foundOverdue).toBeDefined();
    expect(foundOverdue!.effectiveStatus).toBe('OVERDUE');
    expect(foundOverdue!.isOverdue).toBe(true);

    // Internal user cannot record payment (403)
    const internalPay = await app.request(`/api/invoices/${invoiceId}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: internalCookie },
      body: JSON.stringify({
        amountIdr: 10_000_000,
        paymentMethod: 'BANK_TRANSFER',
      }),
    });
    expect(internalPay.status).toBe(403);

    // Record partial payment (20M of 50M) -> transitions to PARTIAL
    const pay1 = await app.request(`/api/invoices/${invoiceId}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        amountIdr: 20_000_000,
        paymentMethod: 'BANK_TRANSFER',
        referenceNo: `TRF-P1-${suffix}`,
      }),
    });
    expect(pay1.status).toBe(201);
    const pay1Body = (await pay1.json()) as {
      invoice: { status: string; paidIdr: number; remainingIdr: number };
    };
    expect(pay1Body.invoice.status).toBe('PARTIAL');
    expect(pay1Body.invoice.paidIdr).toBe(20_000_000);
    expect(pay1Body.invoice.remainingIdr).toBe(30_000_000);

    // Attempt overpayment (35M > 30M remaining) -> 400 Bad Request
    const overpay = await app.request(`/api/invoices/${invoiceId}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        amountIdr: 35_000_000,
        paymentMethod: 'VA',
      }),
    });
    expect(overpay.status).toBe(400);

    // Record exact remaining balance (30M) -> transitions to PAID
    const pay2 = await app.request(`/api/invoices/${invoiceId}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        amountIdr: 30_000_000,
        paymentMethod: 'VA',
        referenceNo: `VA-P2-${suffix}`,
      }),
    });
    expect(pay2.status).toBe(201);
    const pay2Body = (await pay2.json()) as {
      invoice: { status: string; effectiveStatus: string; paidIdr: number; remainingIdr: number };
    };
    expect(pay2Body.invoice.status).toBe('PAID');
    expect(pay2Body.invoice.effectiveStatus).toBe('PAID');
    expect(pay2Body.invoice.paidIdr).toBe(50_000_000);
    expect(pay2Body.invoice.remainingIdr).toBe(0);

    // Further payment on PAID invoice rejected (400)
    const afterPaid = await app.request(`/api/invoices/${invoiceId}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ amountIdr: 1_000, paymentMethod: 'CASH' }),
    });
    expect(afterPaid.status).toBe(400);
  });

  it('serves authenticated PDF proxies with %PDF bytes and enforces client ownership RBAC', async () => {
    // Admin downloads invoice & contract PDFs
    const invPdf = await app.request(`/api/invoices/${SEEDED_INV_002_ID}/pdf`, {
      headers: { cookie: adminCookie },
    });
    expect(invPdf.status).toBe(200);
    expect(invPdf.headers.get('content-type')).toContain('application/pdf');
    const invBytes = new Uint8Array(await invPdf.arrayBuffer());
    expect(Buffer.from(invBytes.slice(0, 4)).toString('ascii')).toBe('%PDF');
    expect(invBytes.length).toBeGreaterThan(1000);

    const ctrPdf = await app.request(`/api/contracts/${SEEDED_CTR_001_ID}/pdf`, {
      headers: { cookie: internalCookie },
    });
    expect(ctrPdf.status).toBe(200);
    expect(ctrPdf.headers.get('content-type')).toContain('application/pdf');
    const ctrBytes = new Uint8Array(await ctrPdf.arrayBuffer());
    expect(Buffer.from(ctrBytes.slice(0, 4)).toString('ascii')).toBe('%PDF');
    expect(ctrBytes.length).toBeGreaterThan(1000);

    // Client can download their OWN invoice PDF, but gets 403 on another tenant's invoice & contract PDF
    const clientOwnInvPdf = await app.request(`/api/invoices/${SEEDED_INV_002_ID}/pdf`, {
      headers: { cookie: clientCookie },
    });
    expect(clientOwnInvPdf.status).toBe(200);

    const clientOtherInvPdf = await app.request(`/api/invoices/${SEEDED_INV_001_ID}/pdf`, {
      headers: { cookie: clientCookie },
    });
    expect(clientOtherInvPdf.status).toBe(403);

    const clientOtherCtrPdf = await app.request(`/api/contracts/${SEEDED_CTR_002_ID}/pdf`, {
      headers: { cookie: clientCookie },
    });
    expect(clientOtherCtrPdf.status).toBe(403);
  });

  it('computes 100% live Executive Dashboard overview aggregations and enforces RBAC', async () => {
    const clientDash = await app.request('/api/dashboard/overview', {
      headers: { cookie: clientCookie },
    });
    expect(clientDash.status).toBe(403);

    const dashRes = await app.request('/api/dashboard/overview', {
      headers: { cookie: internalCookie },
    });
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as {
      portfolio: { totalSpaces: number; occupiedSpaces: number; totalAreaSqm: number };
      buildings: Array<{ buildingCode: string; floors: unknown[] }>;
      commercial: {
        activeContractValueIdr: number;
        totalInvoicedIdr: number;
        totalCollectedIdr: number;
        collectionRatePercent: number;
      };
      expiringContracts: Array<{ contractNumber: string; daysUntilExpiry: number }>;
      recentAuditLogs: unknown[];
    };

    expect(dash.portfolio.totalSpaces).toBeGreaterThan(0);
    expect(dash.portfolio.totalAreaSqm).toBeGreaterThan(0);
    expect(dash.buildings.length).toBeGreaterThanOrEqual(1);
    expect(dash.commercial.activeContractValueIdr).toBeGreaterThan(0);
    expect(dash.commercial.totalInvoicedIdr).toBeGreaterThan(0);
    expect(dash.commercial.totalCollectedIdr).toBeGreaterThan(0);
    expect(dash.commercial.collectionRatePercent).toBeGreaterThan(0);
    expect(dash.expiringContracts.length).toBeGreaterThanOrEqual(1);
    expect(dash.recentAuditLogs.length).toBeGreaterThan(0);
  });
});
