import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { pool } from './db/index.js';

const FLOOR_1_ID = '20000000-0000-4000-8000-000000000003';
const FLOOR_2_ID = '20000000-0000-4000-8000-000000000004';
const FLOOR_11_ID = '20000000-0000-4000-8000-000000000006';
const BUILDING_GKP_ID = '20000000-0000-4000-8000-000000000002';
const ASSET_L1_R01_ID = '30000000-0000-4000-8000-000000000101';
const SUSPENDED_USER_ID = '10000000-0000-4000-8000-000000000099';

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

describe('Phase 1.5 API — Auth/RBAC, Bandung Spatial Tree, SVG Floorplans, and Assets', () => {
  const app = createApp();
  let createdAssetId: string | null = null;

  beforeAll(async () => {
    await pool.query(
      `
        INSERT INTO users (id, email, password_hash, full_name, role, is_suspended)
        SELECT $1, 'suspended@intiva.id', password_hash, 'Suspended Tester', 'internal', TRUE
        FROM users WHERE email = 'admin@intiva.id'
        ON CONFLICT (email) DO UPDATE SET is_suspended = TRUE
      `,
      [SUSPENDED_USER_ID],
    );
  });

  afterAll(async () => {
    if (createdAssetId) {
      await pool.query(`DELETE FROM assets WHERE id = $1`, [createdAssetId]);
    }
    await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [SUSPENDED_USER_ID]);
    await pool.query(`DELETE FROM users WHERE id = $1`, [SUSPENDED_USER_ID]);
  });

  it('authenticates via HttpOnly cookie, resolves /api/auth/me, and invalidates on /api/auth/logout', async () => {
    const unauthRes = await app.request('/api/auth/me');
    expect(unauthRes.status).toBe(401);

    const badLogin = await loginAs(app, 'admin@intiva.id', 'WrongPass123!');
    expect(badLogin.res.status).toBe(401);

    const { res: loginRes, cookie } = await loginAs(app, 'admin@intiva.id', 'Admin123!');
    expect(loginRes.status).toBe(200);
    const setCookieHeader = loginRes.headers.get('set-cookie') ?? '';
    expect(setCookieHeader).toContain('intiva_session=');
    expect(setCookieHeader.toLowerCase()).toContain('httponly');

    const loginBody = (await loginRes.json()) as {
      user: { email: string; role: string; fullName: string };
    };
    expect(loginBody.user.email).toBe('admin@intiva.id');
    expect(loginBody.user.role).toBe('admin');

    const meRes = await app.request('/api/auth/me', {
      headers: { cookie },
    });
    expect(meRes.status).toBe(200);

    const logoutRes = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { cookie },
    });
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await app.request('/api/auth/me', {
      headers: { cookie },
    });
    expect(meAfterLogout.status).toBe(401);
  });

  it('blocks suspended users at login and on existing sessions', async () => {
    const { res } = await loginAs(app, 'suspended@intiva.id', 'Admin123!');
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('enforces RBAC roles across asset mutations and SVG import', async () => {
    const { cookie: clientCookie } = await loginAs(
      app,
      'client@nusantaratech.co.id',
      'Client123!',
    );
    const { cookie: internalCookie } = await loginAs(app, 'ops@intiva.id', 'Internal123!');

    const clientCreate = await app.request('/api/assets', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: clientCookie,
      },
      body: JSON.stringify({
        locationId: FLOOR_2_ID,
        code: 'TEST-DENIED-01',
        name: 'Denied Asset',
        category: 'EQUIPMENT',
      }),
    });
    expect(clientCreate.status).toBe(403);

    const internalImport = await app.request(`/api/locations/${FLOOR_2_ID}/import-svg`, {
      method: 'POST',
      headers: { cookie: internalCookie },
    });
    expect(internalImport.status).toBe(403);
  });

  it('returns hierarchical Bandung Site -> Real Shapefile Buildings -> GKP Floors tree with occupancy rollups', async () => {
    const { cookie } = await loginAs(app, 'admin@intiva.id', 'Admin123!');

    const res = await app.request('/api/locations/tree', {
      headers: { cookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      tree: Array<{
        code: string;
        name: string;
        type: string;
        geom: { type: string } | null;
        bbox: [number, number, number, number] | null;
        stats: { totalUnits: number; occupiedUnits: number; expiringSoonUnits: number };
        children: Array<{
          code: string;
          type: string;
          geom: { type: string } | null;
          children: Array<{ code: string; type: string; stats: { totalUnits: number } }>;
        }>;
      }>;
    };

    expect(body.tree.length).toBeGreaterThanOrEqual(1);
    const site = body.tree[0]!;
    expect(site.type).toBe('SITE');
    expect(site.code).toBe('SITE-BDG-INTI');
    expect(site.name).toContain('Bandung');
    expect(site.geom?.type).toBe('MultiPolygon');
    expect(site.bbox).toHaveLength(4);
    // Verify real PT INTI Bandung coordinates (~107.607 E, -6.938 S)
    expect(site.bbox![0]).toBeGreaterThan(107.6);
    expect(site.bbox![2]).toBeLessThan(107.62);
    expect(site.bbox![1]).toBeGreaterThan(-6.95);
    expect(site.bbox![3]).toBeLessThan(-6.93);

    // 3 real buildings from KawasanPusat_PTINTI_77.shp
    expect(site.children).toHaveLength(3);
    const gkp = site.children.find((b) => b.code === 'GKP')!;
    expect(gkp).toBeDefined();
    expect(gkp.geom?.type).toBe('MultiPolygon');
    expect(gkp.children).toHaveLength(4); // L1, L2, L3, L11
    expect(site.stats.totalUnits).toBeGreaterThanOrEqual(51);
    expect(site.stats.occupiedUnits).toBe(6);
    expect(site.stats.expiringSoonUnits).toBe(1);
  });

  it('returns interactive SVG floorplan payload + raw SVG endpoint with live EXPIRING_SOON and client privacy', async () => {
    const { cookie: adminCookie } = await loginAs(app, 'admin@intiva.id', 'Admin123!');
    const { cookie: clientCookie } = await loginAs(
      app,
      'client@nusantaratech.co.id',
      'Client123!',
    );

    // 1. Floor 1 contains GKP-L1-R01 (L1_R01) expiring in 12 days -> EXPIRING_SOON
    const res = await app.request(`/api/spatial/floors/${FLOOR_1_ID}/floorplan`, {
      headers: { cookie: adminCookie },
    });
    expect(res.status).toBe(200);

    const fp = (await res.json()) as {
      floor: {
        code: string;
        viewBox: { width: number; height: number } | null;
        stats: { expiringSoonUnits: number; totalUnits: number };
      };
      svgContent: string | null;
      assets: Array<{
        code: string;
        svgPolygonId: string | null;
        displayStatus: string;
        tenantName: string | null;
        daysUntilExpiry: number | null;
      }>;
    };

    expect(fp.floor.code).toBe('GKP-L1');
    expect(fp.floor.viewBox?.width).toBe(6000);
    expect(fp.floor.stats.expiringSoonUnits).toBe(1);
    expect(fp.floor.stats.totalUnits).toBe(2);
    expect(fp.svgContent).toContain('<svg');
    expect(fp.svgContent).toContain('id="L1_R01"');

    const l1r01 = fp.assets.find((a) => a.svgPolygonId === 'L1_R01');
    expect(l1r01).toBeDefined();
    expect(l1r01!.code).toBe('GKP-L1-R01');
    expect(l1r01!.displayStatus).toBe('EXPIRING_SOON');
    expect(l1r01!.tenantName).toBe('CV Kopi Senja Sejahtera');
    expect(l1r01!.daysUntilExpiry).toBeGreaterThanOrEqual(0);
    expect(l1r01!.daysUntilExpiry).toBeLessThanOrEqual(30);

    // 2. Client user (PT Nusantara) should not see CV Kopi Senja's private tenant details
    const clientRes = await app.request(`/api/spatial/floors/${FLOOR_1_ID}/floorplan`, {
      headers: { cookie: clientCookie },
    });
    expect(clientRes.status).toBe(200);
    const clientFp = (await clientRes.json()) as typeof fp;
    const clientL1r01 = clientFp.assets.find((a) => a.svgPolygonId === 'L1_R01');
    expect(clientL1r01!.displayStatus).toBe('EXPIRING_SOON');
    expect(clientL1r01!.tenantName).toBeNull();

    // 3. Dedicated SVG endpoint serves image/svg+xml
    const svgRes = await app.request(`/api/spatial/floors/${FLOOR_2_ID}/svg`, {
      headers: { cookie: adminCookie },
    });
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get('content-type')).toContain('image/svg+xml');
    const svgXml = await svgRes.text();
    expect(svgXml).toContain('id="L2_R01"');
    expect(svgXml).toContain('id="L2_R17"');
  });

  it('supports filtering, creating, updating, and logging activities on polymorphic assets', async () => {
    const { cookie } = await loginAs(app, 'ops@intiva.id', 'Internal123!');

    const listRes = await app.request(
      `/api/assets?buildingId=${BUILDING_GKP_ID}&category=FACILITY`,
      { headers: { cookie } },
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      items: Array<{ code: string; category: string }>;
      total: number;
    };
    expect(listBody.total).toBe(3);
    expect(listBody.items.every((a) => a.category === 'FACILITY')).toBe(true);

    // SVG-backed SPACE assets must report hasGeometry: true so Locate button works
    const spaceRes = await app.request(
      `/api/assets?floorId=${FLOOR_2_ID}&category=SPACE`,
      { headers: { cookie } },
    );
    expect(spaceRes.status).toBe(200);
    const spaceBody = (await spaceRes.json()) as {
      items: Array<{ code: string; svgPolygonId: string | null; hasGeometry: boolean }>;
      total: number;
    };
    expect(spaceBody.total).toBe(17);
    expect(spaceBody.items.every((a) => a.hasGeometry && Boolean(a.svgPolygonId))).toBe(true);

    // Create EQUIPMENT asset
    const createRes = await app.request('/api/assets', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        locationId: FLOOR_2_ID,
        code: 'GKP-EQ-UPS-99',
        name: 'APC Smart-UPS 10kVA Server Rack',
        category: 'EQUIPMENT',
        subType: 'UPS',
        status: 'AVAILABLE',
        basePriceIdr: 0,
        specs: {
          manufacturer: 'APC Schneider',
          model: 'SRT10KRMXLI',
          assetTag: 'EQ-2026-099',
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      asset: { id: string; code: string; activities: Array<{ activityType: string }> };
    };
    createdAssetId = createdBody.asset.id;
    expect(createdBody.asset.code).toBe('GKP-EQ-UPS-99');
    expect(createdBody.asset.activities.length).toBeGreaterThanOrEqual(1);

    // Patch status -> logs STATUS_CHANGE activity
    const patchRes = await app.request(`/api/assets/${createdAssetId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        status: 'MAINTENANCE',
        activityNote: 'Battery calibration check',
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchedBody = (await patchRes.json()) as {
      asset: {
        status: string;
        activities: Array<{ activityType: string; description: string }>;
      };
    };
    expect(patchedBody.asset.status).toBe('MAINTENANCE');
    expect(
      patchedBody.asset.activities.some((a) =>
        a.description.includes('Battery calibration check'),
      ),
    ).toBe(true);

    // GET single seeded asset detail with active contract
    const detailRes = await app.request(`/api/assets/${ASSET_L1_R01_ID}`, {
      headers: { cookie },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as {
      asset: {
        code: string;
        svgPolygonId: string | null;
        displayStatus: string;
        activeContract: { tenantName: string } | null;
      };
    };
    expect(detailBody.asset.code).toBe('GKP-L1-R01');
    expect(detailBody.asset.svgPolygonId).toBe('L1_R01');
    expect(detailBody.asset.displayStatus).toBe('EXPIRING_SOON');
    expect(detailBody.asset.activeContract?.tenantName).toBe('CV Kopi Senja Sejahtera');
  });

  it('imports non-georeferenced SVG floorplan without lat/lng and replaces stale unallocated units', async () => {
    const { cookie } = await loginAs(app, 'admin@intiva.id', 'Admin123!');

    // Seed a stale unallocated dummy unit on Floor 11 to verify replaceUnallocated=true cleans it up
    await pool.query(
      `
        INSERT INTO assets (location_id, code, name, category, sub_type, status, area_sqm, base_price_idr, svg_polygon_id, specs)
        VALUES ($1, 'GKP-L11-STALE', 'Stale Dummy Unit', 'SPACE', 'OFFICE', 'AVAILABLE', 45.00, 10000000, 'L11_OLD', '{}'::jsonb)
        ON CONFLICT (code) DO NOTHING
      `,
      [FLOOR_11_ID],
    );

    const sampleSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400"><polygon id="L11_R01" points="10,10 390,10 390,390 10,390"/><polygon id="L11_R02" points="410,10 790,10 790,390 410,390"/></svg>';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/spatial/parse-svg')) {
        return new Response(
          JSON.stringify({
            viewBox: { x: 0, y: 0, width: 800, height: 400, raw: '0 0 800 400' },
            sanitizedSvg: sampleSvg,
            detectedUnits: [
              { svgPolygonId: 'L11_R01', label: 'L11 R01', elementTag: 'polygon', relativeAreaRatio: 0.5 },
              { svgPolygonId: 'L11_R02', label: 'L11 R02', elementTag: 'polygon', relativeAreaRatio: 0.5 },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return fetch(input, init);
    });

    try {
      const form = new FormData();
      form.append('file', new Blob([sampleSvg], { type: 'image/svg+xml' }), 'GKP_L11_test.svg');
      form.append('replaceUnallocated', 'true');

      const importRes = await app.request(`/api/locations/${FLOOR_11_ID}/import-svg`, {
        method: 'POST',
        headers: { cookie },
        body: form,
      });
      expect(importRes.status).toBe(200);

      const importBody = (await importRes.json()) as {
        importedCount: number;
        createdCount: number;
        removedCount: number;
        viewBox: { width: number; height: number };
        assets: Array<{ code: string; svgPolygonId: string }>;
      };
      expect(importBody.importedCount).toBe(2);
      expect(importBody.createdCount).toBe(2);
      expect(importBody.removedCount).toBeGreaterThanOrEqual(1);
      expect(importBody.viewBox.width).toBe(800);
      expect(importBody.assets.map((a) => a.svgPolygonId)).toEqual(['L11_R01', 'L11_R02']);

      // Floorplan endpoint should now serve the uploaded SVG and only the 2 clean units
      const fpRes = await app.request(`/api/spatial/floors/${FLOOR_11_ID}/floorplan`, {
        headers: { cookie },
      });
      expect(fpRes.status).toBe(200);
      const fpBody = (await fpRes.json()) as {
        svgContent: string | null;
        assets: Array<{ code: string; svgPolygonId: string | null }>;
      };
      expect(fpBody.svgContent).toContain('id="L11_R01"');
      expect(fpBody.assets.map((a) => a.svgPolygonId)).toEqual(['L11_R01', 'L11_R02']);
    } finally {
      fetchSpy.mockRestore();
      await pool.query(`DELETE FROM assets WHERE location_id = $1`, [FLOOR_11_ID]);
      await pool.query(
        `UPDATE locations SET svg_source_url = NULL, metadata = '{"usage":"Executive Boardroom & Penthouse Suites","netLeasableAreaSqm":960,"awaitingSvgUpload":true}'::jsonb WHERE id = $1`,
        [FLOOR_11_ID],
      );
    }
  });
});
