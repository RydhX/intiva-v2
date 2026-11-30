import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { pool } from './db/index.js';

const FLOOR_2_ID = '20000000-0000-4000-8000-000000000004';
const TENANT_KOPI_SENJA_ID = '40000000-0000-4000-8000-000000000002';
const SEEDED_APP_001_ID = '80000000-0000-4000-8000-000000000001'; // Owned by Client A (Nusantara)
const SEEDED_DOC_001_ID = '81000000-0000-4000-8000-000000000001'; // Doc on app001
const SEEDED_CTR_001_ID = '50000000-0000-4000-8000-000000000001'; // Nusantara contract
const SEEDED_CTR_002_ID = '50000000-0000-4000-8000-000000000002'; // Kopi Senja contract
const SEEDED_INV_001_ID = '60000000-0000-4000-8000-000000000001'; // Kopi Senja invoice
const SEEDED_INV_002_ID = '60000000-0000-4000-8000-000000000002'; // Nusantara invoice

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

describe('Phase 3 — 5-Stage Onboarding, AES-256-GCM, Presigned MinIO + 429 Rate Limiting, Accounts, Audit Logs & Client Isolation', () => {
  const app = createApp();
  let adminCookie = '';
  let internalCookie = '';
  let clientACookie = '';

  const createdApplicationIds: string[] = [];
  const createdContractIds: string[] = [];
  const createdTenantIds: string[] = [];
  const createdAssetIds: string[] = [];
  const createdUserIds: string[] = [];

  async function createTestSpaceAsset(code: string): Promise<string> {
    const res = await pool.query<{ id: string }>(
      `
        INSERT INTO assets (location_id, code, name, category, sub_type, status, area_sqm, base_price_idr)
        VALUES ($1, $2, $3, 'SPACE', 'OFFICE', 'AVAILABLE', '75.00', 12000000)
        RETURNING id
      `,
      [FLOOR_2_ID, code, `Phase3 Test Space ${code}`],
    );
    const id = res.rows[0]!.id;
    createdAssetIds.push(id);
    return id;
  }

  beforeAll(async () => {
    const [admin, internal, clientA] = await Promise.all([
      loginAs(app, 'admin@intiva.id', 'Admin123!'),
      loginAs(app, 'ops@intiva.id', 'Internal123!'),
      loginAs(app, 'client@nusantaratech.co.id', 'Client123!'),
    ]);
    expect(admin.res.status).toBe(200);
    expect(internal.res.status).toBe(200);
    expect(clientA.res.status).toBe(200);
    adminCookie = admin.cookie;
    internalCookie = internal.cookie;
    clientACookie = clientA.cookie;
  });

  afterAll(async () => {
    // Clean up all Phase 3 test artifacts in strict FK order
    if (createdApplicationIds.length > 0) {
      await pool.query(`DELETE FROM tenant_application_documents WHERE application_id = ANY($1::uuid[])`, [
        createdApplicationIds,
      ]);
      await pool.query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[])`, [
        createdApplicationIds,
      ]);
      await pool.query(`DELETE FROM tenant_applications WHERE id = ANY($1::uuid[])`, [
        createdApplicationIds,
      ]);
    }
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
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM upload_rate_limits WHERE user_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[]) OR actor_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdTenantIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[])`, [
        createdTenantIds,
      ]);
      await pool.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [createdTenantIds]);
    }
    // Restore default upload limits just in case
    await pool.query(
      `
        UPDATE tenant_onboarding_settings
        SET setting_value = '{"maxFileSizeBytes":10485760,"maxUploadsPerHour":20,"allowedMimeTypes":["application/pdf","image/jpeg","image/png"]}'::jsonb
        WHERE setting_key = 'upload_limits'
      `,
    );
  });

  it('encrypts sensitive stage payloads with AES-256-GCM in PostgreSQL and decrypts only in API', async () => {
    const secretCompany = 'PT Enkripsi Rahasia Nusantara 991';
    const secretNpwp = '99.888.777.6-423.000';
    const secretPhone = '+62-819-7777-4444';

    const createRes = await app.request('/api/applications', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: clientACookie },
      body: JSON.stringify({
        currentStage: 1,
        stageData: {
          stage1: {
            companyName: secretCompany,
            legalEntityType: 'PT',
            npwp: secretNpwp,
            address: 'Jl. Rahasia Bandung No. 1',
          },
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      application: { id: string; stageData: { stage1?: Record<string, unknown> } };
    };
    const appId = created.application.id;
    createdApplicationIds.push(appId);

    // Stage 2 update with sensitive PIC phone
    const stage2Res = await app.request(`/api/applications/${appId}/stage`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: clientACookie },
      body: JSON.stringify({
        stage: 2,
        data: {
          picName: 'Bambang Rahasia',
          picEmail: 'bambang@rahasia.co.id',
          picPhone: secretPhone,
          desiredLeaseMonths: 12,
          preferredScheme: 'TERMIN',
        },
      }),
    });
    expect(stage2Res.status).toBe(200);

    // Inspect raw PostgreSQL JSONB column directly
    const rawDb = await pool.query<{ encrypted_stage_data: Record<string, unknown> }>(
      `SELECT encrypted_stage_data FROM tenant_applications WHERE id = $1`,
      [appId],
    );
    const rawJson = JSON.stringify(rawDb.rows[0]?.encrypted_stage_data ?? {});
    expect(rawJson).toContain('"alg":"aes-256-gcm"');
    expect(rawJson).toContain('"ciphertext"');
    expect(rawJson).toContain('"iv"');
    expect(rawJson).toContain('"tag"');
    // Plaintext MUST NEVER appear in the database row
    expect(rawJson).not.toContain(secretCompany);
    expect(rawJson).not.toContain(secretNpwp);
    expect(rawJson).not.toContain(secretPhone);

    // Authorized API returns decrypted JSON
    const getRes = await app.request(`/api/applications/${appId}`, {
      headers: { cookie: clientACookie },
    });
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      application: {
        companyName: string;
        stageData: { stage1: { npwp: string }; stage2: { picPhone: string } };
      };
    };
    expect(getBody.application.companyName).toBe(secretCompany);
    expect(getBody.application.stageData.stage1.npwp).toBe(secretNpwp);
    expect(getBody.application.stageData.stage2.picPhone).toBe(secretPhone);
  });

  it('rejects disallowed MIME types / >10MB files and returns 429 Too Many Requests past upload rate limit', async () => {
    const suffix = Date.now();
    // Create a dedicated test user so rate-limit state is completely isolated
    const userRes = await app.request('/api/accounts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        fullName: 'Rate Limit Tester',
        email: `ratelimit-${suffix}@intiva.id`,
        password: 'TestUser123!',
        role: 'client',
      }),
    });
    expect(userRes.status).toBe(201);
    const userBody = (await userRes.json()) as { account: { id: string } };
    createdUserIds.push(userBody.account.id);

    const { cookie: rlCookie } = await loginAs(
      app,
      `ratelimit-${suffix}@intiva.id`,
      'TestUser123!',
    );

    const appRes = await app.request('/api/applications', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: rlCookie },
      body: JSON.stringify({ currentStage: 1 }),
    });
    expect(appRes.status).toBe(201);
    const appId = ((await appRes.json()) as { application: { id: string } }).application.id;
    createdApplicationIds.push(appId);

    // 1. Disallowed MIME type -> 400
    const badMimeRes = await app.request(`/api/applications/${appId}/documents/presign`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: rlCookie },
      body: JSON.stringify({
        documentType: 'NIB',
        originalFilename: 'malware.exe',
        mimeType: 'application/x-msdownload',
        sizeBytes: 1024,
      }),
    });
    expect(badMimeRes.status).toBe(400);

    // 2. Oversized file (>10MB) -> 400
    const oversizedRes = await app.request(`/api/applications/${appId}/documents/presign`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: rlCookie },
      body: JSON.stringify({
        documentType: 'NIB',
        originalFilename: 'huge.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 10_485_761,
      }),
    });
    expect(oversizedRes.status).toBe(400);

    // 3. Lower maxUploadsPerHour temporarily to 3 via admin settings PATCH & verify 429 on 4th call
    const patchSettings = await app.request('/api/onboarding/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        uploadLimits: {
          maxFileSizeBytes: 10_485_760,
          maxUploadsPerHour: 3,
          allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
        },
      }),
    });
    expect(patchSettings.status).toBe(200);

    // Non-admin cannot PATCH settings
    const nonAdminPatch = await app.request('/api/onboarding/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: rlCookie },
      body: JSON.stringify({
        uploadLimits: {
          maxFileSizeBytes: 10_485_760,
          maxUploadsPerHour: 100,
          allowedMimeTypes: ['application/pdf'],
        },
      }),
    });
    expect(nonAdminPatch.status).toBe(403);

    for (let i = 1; i <= 3; i++) {
      const okRes = await app.request(`/api/applications/${appId}/documents/presign`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: rlCookie },
        body: JSON.stringify({
          documentType: 'NIB',
          originalFilename: `doc-${i}.pdf`,
          mimeType: 'application/pdf',
          sizeBytes: 2048,
        }),
      });
      expect(okRes.status).toBe(200);
    }

    // 4th presign request in the same hour MUST return 429 Too Many Requests
    const throttledRes = await app.request(`/api/applications/${appId}/documents/presign`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: rlCookie },
      body: JSON.stringify({
        documentType: 'NIB',
        originalFilename: 'doc-4.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
      }),
    });
    expect(throttledRes.status).toBe(429);
    expect(throttledRes.headers.get('retry-after')).toBeTruthy();

    // Restore standard limit
    await app.request('/api/onboarding/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        uploadLimits: {
          maxFileSizeBytes: 10_485_760,
          maxUploadsPerHour: 20,
          allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
        },
      }),
    });
  });

  it('executes full onboarding lifecycle: DRAFT -> INQUIRY -> doc upload & verification -> prepare-contract -> activate locks room OCCUPIED & generates exact-IDR invoices', async () => {
    const suffix = Date.now();
    const roomId = await createTestSpaceAsset(`P3-ONB-${suffix}`);
    const companyName = `PT Lifecycle Test ${suffix}`;

    // 1. Create DRAFT
    const createRes = await app.request('/api/applications', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        currentStage: 1,
        stageData: {
          stage1: {
            companyName,
            legalEntityType: 'PT',
            npwp: '01.555.444.3-423.000',
            address: 'Jl. Asia Afrika No. 99, Bandung',
          },
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const appId = ((await createRes.json()) as { application: { id: string } }).application.id;
    createdApplicationIds.push(appId);

    // 2. Stage 2 (PIC & Terms)
    const s2Res = await app.request(`/api/applications/${appId}/stage`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        stage: 2,
        data: {
          picName: 'Dian Purnama',
          picEmail: `dian-${suffix}@lifecycle.co.id`,
          picPhone: '+62-812-1100-2200',
          desiredLeaseMonths: 12,
          preferredScheme: 'TERMIN',
          requestedMoveInDate: '2026-12-01',
        },
      }),
    });
    expect(s2Res.status).toBe(200);

    // 3. Stage 3 (Space Selection)
    const s3Res = await app.request(`/api/applications/${appId}/stage`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        stage: 3,
        data: { notes: 'Fiber drop requested' },
        requestedAssetIds: [roomId],
      }),
    });
    expect(s3Res.status).toBe(200);

    // 4. Stage 4 (Real MinIO presigned PUT + register + download)
    const pdfContent = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n', 'utf8');
    const presignRes = await app.request(`/api/applications/${appId}/documents/presign`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        documentType: 'NIB',
        originalFilename: 'NIB_Lifecycle.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdfContent.length,
      }),
    });
    expect(presignRes.status).toBe(200);
    const presignBody = (await presignRes.json()) as { uploadUrl: string; storageKey: string };
    expect(presignBody.uploadUrl).toContain('http');

    // Execute real PUT against local MinIO
    const putRes = await fetch(presignBody.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: pdfContent,
    });
    expect(putRes.ok).toBe(true);

    const regRes = await app.request(`/api/applications/${appId}/documents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        documentType: 'NIB',
        storageKey: presignBody.storageKey,
        originalFilename: 'NIB_Lifecycle.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdfContent.length,
      }),
    });
    expect(regRes.status).toBe(201);
    const docId = ((await regRes.json()) as { document: { id: string } }).document.id;

    // Presigned GET download works against MinIO
    const dlRes = await app.request(`/api/applications/${appId}/documents/${docId}/download`, {
      headers: { cookie: adminCookie },
    });
    expect(dlRes.status).toBe(200);
    const dlBody = (await dlRes.json()) as { downloadUrl: string };
    const fetchedObj = await fetch(dlBody.downloadUrl);
    expect(fetchedObj.ok).toBe(true);
    expect(await fetchedObj.text()).toContain('%PDF-1.4');

    // 5. Submit (DRAFT -> INQUIRY)
    const submitRes = await app.request(`/api/applications/${appId}/submit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ consentAccepted: true }),
    });
    expect(submitRes.status).toBe(200);
    expect(((await submitRes.json()) as { application: { status: string } }).application.status).toBe(
      'INQUIRY',
    );

    // 6. Admin verifies document (PENDING -> VALID)
    const verifyRes = await app.request(`/api/applications/${appId}/documents/${docId}/verify`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ verificationStatus: 'VALID', reviewerNotes: 'NIB verified cleanly' }),
    });
    expect(verifyRes.status).toBe(200);
    expect(
      ((await verifyRes.json()) as { document: { verificationStatus: string } }).document
        .verificationStatus,
    ).toBe('VALID');

    // 7. Admin prepares contract (INQUIRY -> CONTRACT_PENDING_SIGNATURE)
    const exactTotalIdr = 100_000_001; // Odd IDR to verify exact-Rupiah invoice remainder distribution
    const prepRes = await app.request(`/api/applications/${appId}/prepare-contract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        contractNumber: `CTR/P3/${suffix}`,
        startDate: '2026-12-01',
        endDate: '2027-12-01',
        scheme: 'TERMIN',
        installmentCount: 3,
        dpPercentage: 0,
        totalValueIdr: exactTotalIdr,
      }),
    });
    expect(prepRes.status).toBe(201);
    const prepBody = (await prepRes.json()) as {
      application: { status: string; tenantId: string; contractId: string };
      contract: { id: string; status: string };
    };
    expect(prepBody.application.status).toBe('CONTRACT_PENDING_SIGNATURE');
    expect(prepBody.contract.status).toBe('DRAFT');
    createdContractIds.push(prepBody.contract.id);
    createdTenantIds.push(prepBody.application.tenantId);

    // 8. Admin activates application -> delegates to Phase 2 engine!
    const actRes = await app.request(`/api/applications/${appId}/activate`, {
      method: 'POST',
      headers: { cookie: adminCookie },
    });
    expect(actRes.status).toBe(200);
    const actBody = (await actRes.json()) as {
      application: { status: string };
      contract: { status: string; invoices: Array<{ totalIdr: number }> };
      generatedInvoiceCount: number;
    };
    expect(actBody.application.status).toBe('ACTIVE');
    expect(actBody.contract.status).toBe('ACTIVE');
    expect(actBody.generatedInvoiceCount).toBe(3);

    // Exact IDR sum matches totalValueIdr to the exact Rupiah
    const invoiceSum = actBody.contract.invoices.reduce((sum, inv) => sum + inv.totalIdr, 0);
    expect(invoiceSum).toBe(exactTotalIdr);

    // Verify room is locked OCCUPIED in DB
    const assetDb = await pool.query<{ status: string }>(
      `SELECT status FROM assets WHERE id = $1`,
      [roomId],
    );
    expect(assetDb.rows[0]?.status).toBe('OCCUPIED');

    // Deleting a document once application is ACTIVE MUST be blocked (409)
    const delBlockedRes = await app.request(`/api/applications/${appId}/documents/${docId}`, {
      method: 'DELETE',
      headers: { cookie: adminCookie },
    });
    expect(delBlockedRes.status).toBe(409);
  });

  it('suspending an account immediately invalidates existing session cookies (403) and writes audit_logs', async () => {
    const suffix = Date.now();
    const email = `suspend-test-${suffix}@intiva.id`;

    const createRes = await app.request('/api/accounts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        fullName: 'Session Revoke Tester',
        email,
        password: 'ValidPassword123!',
        role: 'internal',
      }),
    });
    expect(createRes.status).toBe(201);
    const userId = ((await createRes.json()) as { account: { id: string } }).account.id;
    createdUserIds.push(userId);

    // Login & verify active session works
    const { res: loginRes, cookie: userCookie } = await loginAs(app, email, 'ValidPassword123!');
    expect(loginRes.status).toBe(200);

    const meBefore = await app.request('/api/auth/me', { headers: { cookie: userCookie } });
    expect(meBefore.status).toBe(200);

    // Admin suspends the user
    const suspendRes = await app.request(`/api/accounts/${userId}/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ isSuspended: true, reason: 'Security audit test' }),
    });
    expect(suspendRes.status).toBe(200);
    const suspendBody = (await suspendRes.json()) as {
      account: { isSuspended: boolean };
      revokedSessionsCount: number;
    };
    expect(suspendBody.account.isSuspended).toBe(true);
    expect(suspendBody.revokedSessionsCount).toBeGreaterThanOrEqual(1);

    // Active sessions count in DB is immediately 0
    const activeSess = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM sessions WHERE user_id = $1 AND expires_at > NOW()`,
      [userId],
    );
    expect(activeSess.rows[0]?.cnt).toBe(0);

    // Presenting existing session cookie MUST immediately return 403 ACCOUNT_SUSPENDED
    const meAfterSuspend = await app.request('/api/auth/me', { headers: { cookie: userCookie } });
    expect(meAfterSuspend.status).toBe(403);
    const meErr = (await meAfterSuspend.json()) as { error: { code: string } };
    expect(meErr.error.code).toBe('ACCOUNT_SUSPENDED');

    // Audit log captured SUSPENDED action
    const auditRes = await app.request(
      `/api/audit-logs?entityType=USER&action=SUSPENDED`,
      { headers: { cookie: adminCookie } },
    );
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as {
      items: Array<{ entityId: string; action: string }>;
    };
    expect(auditBody.items.some((item) => item.entityId === userId && item.action === 'SUSPENDED')).toBe(
      true,
    );

    // Non-admin roles cannot access /api/accounts or /api/audit-logs
    const internalAccounts = await app.request('/api/accounts', {
      headers: { cookie: internalCookie },
    });
    expect(internalAccounts.status).toBe(403);
    const internalAudit = await app.request('/api/audit-logs', {
      headers: { cookie: internalCookie },
    });
    expect(internalAudit.status).toBe(403);
  });

  it('enforces strict client isolation across applications, documents, contracts, invoices, and notifications', async () => {
    const suffix = Date.now();
    const clientBEmail = `client-b-${suffix}@kopisenja.id`;

    // Create Client B linked to Tenant B (CV Kopi Senja Sejahtera)
    const createClientB = await app.request('/api/accounts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        fullName: 'Rina Kopi Senja',
        email: clientBEmail,
        password: 'ClientBPass123!',
        role: 'client',
        tenantId: TENANT_KOPI_SENJA_ID,
      }),
    });
    expect(createClientB.status).toBe(201);
    const clientBId = ((await createClientB.json()) as { account: { id: string } }).account.id;
    createdUserIds.push(clientBId);

    const { cookie: clientBCookie } = await loginAs(app, clientBEmail, 'ClientBPass123!');

    // Client B creates an application
    const appBRes = await app.request('/api/applications', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: clientBCookie },
      body: JSON.stringify({
        currentStage: 1,
        stageData: {
          stage1: { companyName: 'CV Kopi Senja Expansion', legalEntityType: 'CV' },
        },
      }),
    });
    expect(appBRes.status).toBe(201);
    const appBId = ((await appBRes.json()) as { application: { id: string } }).application.id;
    createdApplicationIds.push(appBId);

    // Client A CANNOT read Client B's application (403)
    const aReadAppB = await app.request(`/api/applications/${appBId}`, {
      headers: { cookie: clientACookie },
    });
    expect(aReadAppB.status).toBe(403);

    // Client B CANNOT read Client A's seeded application or download its document (403)
    const bReadAppA = await app.request(`/api/applications/${SEEDED_APP_001_ID}`, {
      headers: { cookie: clientBCookie },
    });
    expect(bReadAppA.status).toBe(403);

    const bDownloadDocA = await app.request(
      `/api/applications/${SEEDED_APP_001_ID}/documents/${SEEDED_DOC_001_ID}/download`,
      { headers: { cookie: clientBCookie } },
    );
    expect(bDownloadDocA.status).toBe(403);

    // Client A CANNOT read Client B's contract or invoice (403)
    const aReadCtrB = await app.request(`/api/contracts/${SEEDED_CTR_002_ID}`, {
      headers: { cookie: clientACookie },
    });
    expect(aReadCtrB.status).toBe(403);

    const aReadInvB = await app.request(`/api/invoices/${SEEDED_INV_001_ID}`, {
      headers: { cookie: clientACookie },
    });
    expect(aReadInvB.status).toBe(403);

    // Client B CANNOT read Client A's contract or invoice (403)
    const bReadCtrA = await app.request(`/api/contracts/${SEEDED_CTR_001_ID}`, {
      headers: { cookie: clientBCookie },
    });
    expect(bReadCtrA.status).toBe(403);

    const bReadInvA = await app.request(`/api/invoices/${SEEDED_INV_002_ID}`, {
      headers: { cookie: clientBCookie },
    });
    expect(bReadInvA.status).toBe(403);

    // Notifications are strictly role-scoped
    const [adminNotif, clientANotif, clientBNotif] = await Promise.all([
      app.request('/api/notifications', { headers: { cookie: adminCookie } }),
      app.request('/api/notifications', { headers: { cookie: clientACookie } }),
      app.request('/api/notifications', { headers: { cookie: clientBCookie } }),
    ]);
    expect(adminNotif.status).toBe(200);
    expect(clientANotif.status).toBe(200);
    expect(clientBNotif.status).toBe(200);

    const clientANotifBody = (await clientANotif.json()) as {
      items: Array<{ entityId: string }>;
    };
    const clientBNotifBody = (await clientBNotif.json()) as {
      items: Array<{ entityId: string }>;
    };

    // Client A must NOT see Kopi Senja's expiring contract in notifications
    expect(clientANotifBody.items.some((i) => i.entityId === SEEDED_CTR_002_ID)).toBe(false);
    // Client B MUST see Kopi Senja's expiring contract, and must NOT see Nusantara's seeded app001
    expect(clientBNotifBody.items.some((i) => i.entityId === SEEDED_CTR_002_ID)).toBe(true);
    expect(clientBNotifBody.items.some((i) => i.entityId === SEEDED_APP_001_ID)).toBe(false);
  });
});
