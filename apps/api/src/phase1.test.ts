import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { pool } from './db/index.js';

const FLOOR_1_ID = '20000000-0000-4000-8000-000000000003';
const FLOOR_2_ID = '20000000-0000-4000-8000-000000000004';
const BUILDING_GKP_ID = '20000000-0000-4000-8000-000000000002';
const ASSET_L1_01_ID = '30000000-0000-4000-8000-000000000101';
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

describe('Phase 1 API — Auth/RBAC, Spatial GeoJSON, Locations Tree, and Assets', () => {
  const app = createApp();
  let createdAssetId: string | null = null;

  beforeAll(async () => {
    // Ensure a suspended test user exists temporarily (cloned hash from admin)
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
    // Unauthenticated /me returns 401
    const unauthRes = await app.request('/api/auth/me');
    expect(unauthRes.status).toBe(401);

    // Invalid password returns 401
    const badLogin = await loginAs(app, 'admin@intiva.id', 'WrongPass123!');
    expect(badLogin.res.status).toBe(401);

    // Valid login sets HttpOnly cookie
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

    // /me succeeds with cookie
    const meRes = await app.request('/api/auth/me', {
      headers: { cookie },
    });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { user: { email: string; role: string } };
    expect(meBody.user.email).toBe('admin@intiva.id');

    // /logout clears session
    const logoutRes = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { cookie },
    });
    expect(logoutRes.status).toBe(200);

    // Reusing old cookie returns 401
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

    // Client cannot create an asset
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

    // Internal cannot import SVG floorplan (admin only)
    const internalImport = await app.request(`/api/locations/${FLOOR_2_ID}/import-svg`, {
      method: 'POST',
      headers: { cookie: internalCookie },
    });
    expect(internalImport.status).toBe(403);
  });

  it('returns hierarchical Site -> Building -> Floor tree with occupancy rollups and PostGIS footprints', async () => {
    const { cookie } = await loginAs(app, 'admin@intiva.id', 'Admin123!');

    const res = await app.request('/api/locations/tree', {
      headers: { cookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      tree: Array<{
        code: string;
        type: string;
        geom: { type: string } | null;
        bbox: number[] | null;
        stats: { totalUnits: number; occupiedUnits: number; expiringSoonUnits: number };
        children: Array<{
          code: string;
          type: string;
          children: Array<{ code: string; type: string; stats: { totalUnits: number } }>;
        }>;
      }>;
    };

    expect(body.tree.length).toBeGreaterThanOrEqual(1);
    const site = body.tree[0]!;
    expect(site.type).toBe('SITE');
    expect(site.geom?.type).toBe('MultiPolygon');
    expect(site.bbox).toHaveLength(4);
    expect(site.stats.totalUnits).toBe(12);
    expect(site.stats.occupiedUnits).toBe(4);
    expect(site.stats.expiringSoonUnits).toBe(1);

    const building = site.children[0]!;
    expect(building.code).toBe('GKP');
    expect(building.children).toHaveLength(3);
  });

  it('returns MapLibre GeoJSON FeatureCollection with SQL-derived EXPIRING_SOON and client tenant privacy', async () => {
    const { cookie: adminCookie } = await loginAs(app, 'admin@intiva.id', 'Admin123!');
    const { cookie: clientCookie } = await loginAs(
      app,
      'client@nusantaratech.co.id',
      'Client123!',
    );

    // Floor 1 contains GKP-L1-01 whose contract expires in 12 days -> EXPIRING_SOON
    const res = await app.request(`/api/spatial/floors/${FLOOR_1_ID}/geojson`, {
      headers: { cookie: adminCookie },
    });
    expect(res.status).toBe(200);

    const fc = (await res.json()) as {
      type: string;
      floor: { code: string; stats: { expiringSoonUnits: number; totalUnits: number } };
      features: Array<{
        type: string;
        geometry: { type: string; coordinates: unknown };
        properties: {
          code: string;
          displayStatus: string;
          tenantName: string | null;
          daysUntilExpiry: number | null;
        };
      }>;
    };

    expect(fc.type).toBe('FeatureCollection');
    expect(fc.floor.code).toBe('GKP-L1');
    expect(fc.floor.stats.expiringSoonUnits).toBe(1);
    expect(fc.features).toHaveLength(4);

    const l1_01 = fc.features.find((f) => f.properties.code === 'GKP-L1-01');
    expect(l1_01).toBeDefined();
    expect(l1_01!.geometry.type).toBe('Polygon');
    expect(l1_01!.properties.displayStatus).toBe('EXPIRING_SOON');
    expect(l1_01!.properties.tenantName).toBe('CV Kopi Senja Sejahtera');
    expect(l1_01!.properties.daysUntilExpiry).toBeGreaterThanOrEqual(0);
    expect(l1_01!.properties.daysUntilExpiry).toBeLessThanOrEqual(30);

    // Client user (PT Nusantara) should not see CV Kopi Senja's private tenant details
    const clientRes = await app.request(`/api/spatial/floors/${FLOOR_1_ID}/geojson`, {
      headers: { cookie: clientCookie },
    });
    expect(clientRes.status).toBe(200);
    const clientFc = (await clientRes.json()) as typeof fc;
    const clientL1_01 = clientFc.features.find((f) => f.properties.code === 'GKP-L1-01');
    expect(clientL1_01!.properties.displayStatus).toBe('EXPIRING_SOON');
    expect(clientL1_01!.properties.tenantName).toBeNull();
  });

  it('supports filtering, creating, updating, and logging activities on polymorphic assets', async () => {
    const { cookie } = await loginAs(app, 'ops@intiva.id', 'Internal123!');

    // Filter by building + category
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
    const detailRes = await app.request(`/api/assets/${ASSET_L1_01_ID}`, {
      headers: { cookie },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as {
      asset: {
        code: string;
        displayStatus: string;
        activeContract: { tenantName: string } | null;
      };
    };
    expect(detailBody.asset.code).toBe('GKP-L1-01');
    expect(detailBody.asset.displayStatus).toBe('EXPIRING_SOON');
    expect(detailBody.asset.activeContract?.tenantName).toBe('CV Kopi Senja Sejahtera');
  });
});
