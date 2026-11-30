import 'dotenv/config';
import { createCipheriv, createHash } from 'node:crypto';
import type { GeoJsonMultiPolygon, GeoJsonPolygon } from '@intiva/shared';
import { db, pool } from './index.js';
import {
  assetActivities,
  assets,
  auditLogs,
  contractAssets,
  invoiceItems,
  invoices,
  locations,
  payments,
  sessions,
  tenantApplicationDocuments,
  tenantApplications,
  tenantContracts,
  tenantOnboardingSettings,
  tenants,
  uploadRateLimits,
  users,
} from './schema.js';
import { hashPassword } from '../lib/password.js';

// Deterministic UUID constants so repeated seed runs produce identical IDs
const IDS = {
  users: {
    admin: '10000000-0000-4000-8000-000000000001',
    internal: '10000000-0000-4000-8000-000000000002',
    client: '10000000-0000-4000-8000-000000000003',
  },
  locations: {
    site: '20000000-0000-4000-8000-000000000001',
    buildingGkp: '20000000-0000-4000-8000-000000000002',
    floor1: '20000000-0000-4000-8000-000000000003',
    floor2: '20000000-0000-4000-8000-000000000004',
    floor3: '20000000-0000-4000-8000-000000000005',
  },
  assets: {
    l1_01: '30000000-0000-4000-8000-000000000101',
    l1_02: '30000000-0000-4000-8000-000000000102',
    l1_03: '30000000-0000-4000-8000-000000000103',
    l1_04: '30000000-0000-4000-8000-000000000104',
    l2_01: '30000000-0000-4000-8000-000000000201',
    l2_02: '30000000-0000-4000-8000-000000000202',
    l2_03: '30000000-0000-4000-8000-000000000203',
    l2_04: '30000000-0000-4000-8000-000000000204',
    l3_01: '30000000-0000-4000-8000-000000000301',
    l3_02: '30000000-0000-4000-8000-000000000302',
    l3_03: '30000000-0000-4000-8000-000000000303',
    l3_04: '30000000-0000-4000-8000-000000000304',
    facHvac01: '30000000-0000-4000-8000-000000000901',
    facGen01: '30000000-0000-4000-8000-000000000902',
    facHvac02: '30000000-0000-4000-8000-000000000903',
  },
  tenants: {
    nusantara: '40000000-0000-4000-8000-000000000001',
    kopiSenja: '40000000-0000-4000-8000-000000000002',
    ciptaKarya: '40000000-0000-4000-8000-000000000003',
    finansa: '40000000-0000-4000-8000-000000000004',
  },
  contracts: {
    ctr001: '50000000-0000-4000-8000-000000000001',
    ctr002Expiring: '50000000-0000-4000-8000-000000000002',
    ctr003Dp: '50000000-0000-4000-8000-000000000003',
    ctr004Draft: '50000000-0000-4000-8000-000000000004',
  },
  invoices: {
    inv001: '60000000-0000-4000-8000-000000000001',
    inv002: '60000000-0000-4000-8000-000000000002',
    inv003: '60000000-0000-4000-8000-000000000003',
    inv004: '60000000-0000-4000-8000-000000000004',
    inv005: '60000000-0000-4000-8000-000000000005',
  },
  payments: {
    pay001: '70000000-0000-4000-8000-000000000001',
    pay002: '70000000-0000-4000-8000-000000000002',
    pay003: '70000000-0000-4000-8000-000000000003',
    pay004: '70000000-0000-4000-8000-000000000004',
  },
  applications: {
    app001: '80000000-0000-4000-8000-000000000001',
  },
  documents: {
    doc001: '81000000-0000-4000-8000-000000000001',
  },
} as const;

function makeRectPolygon(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number,
): GeoJsonPolygon {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat],
      ],
    ],
  };
}

function makeRectMultiPolygon(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number,
): GeoJsonMultiPolygon {
  return {
    type: 'MultiPolygon',
    coordinates: [makeRectPolygon(minLon, minLat, maxLon, maxLat).coordinates],
  };
}

function formatIsoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function encryptStagePayload(payload: Record<string, unknown>, ivSeed: string) {
  const keyHex =
    process.env.ONBOARDING_ENCRYPTION_KEY ??
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const key = Buffer.from(keyHex.slice(0, 64), 'hex');
  const iv = createHash('sha256').update(ivSeed).digest().subarray(0, 12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return {
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

// Sudirman CBD, Jakarta Selatan WGS84 coordinates
// Site boundary: ~120m x 90m; Building GKP footprint: ~66m x 44m strictly inside Site
const SITE_GEOM = makeRectMultiPolygon(106.8222, -6.2093, 106.8234, -6.2085);
const BUILDING_GKP_GEOM = makeRectMultiPolygon(106.8225, -6.2091, 106.8231, -6.2087);

// 4 non-overlapping room polygons strictly inside BUILDING_GKP_GEOM
// Outer wall buffer = 0.00002 deg; central corridor gap = 0.00004 deg
const FLOOR_QUADRANTS = {
  sw: makeRectPolygon(106.82252, -6.20908, 106.82278, -6.20892),
  se: makeRectPolygon(106.82282, -6.20908, 106.82308, -6.20892),
  nw: makeRectPolygon(106.82252, -6.20888, 106.82278, -6.20872),
  ne: makeRectPolygon(106.82282, -6.20888, 106.82308, -6.20872),
};

async function seed() {
  console.log('[db:seed] Starting deterministic INTIVA v2 database seed...');

  await db.transaction(async (tx) => {
    // Clear existing data in strict foreign-key order for 100% deterministic re-runs
    await tx.delete(auditLogs);
    await tx.delete(uploadRateLimits);
    await tx.delete(tenantOnboardingSettings);
    await tx.delete(tenantApplicationDocuments);
    await tx.delete(tenantApplications);
    await tx.delete(payments);
    await tx.delete(invoiceItems);
    await tx.delete(invoices);
    await tx.delete(contractAssets);
    await tx.delete(tenantContracts);
    await tx.delete(assetActivities);
    await tx.delete(assets);
    await tx.delete(locations);
    await tx.delete(sessions);
    await tx.delete(users);
    await tx.delete(tenants);

    // 1. Tenants (4 realistic Indonesian commercial tenants)
    await tx.insert(tenants).values([
      {
        id: IDS.tenants.nusantara,
        name: 'PT Nusantara Teknologi Digital',
        legalEntityType: 'PT',
        picName: 'Andi Wijaya',
        picEmail: 'andi.wijaya@nusantaratech.co.id',
        picPhone: '+62-811-2201-8840',
        npwp: '01.345.678.9-012.000',
        address: 'Jl. Jenderal Sudirman Kav. 52-53, Jakarta Selatan 12190',
      },
      {
        id: IDS.tenants.kopiSenja,
        name: 'CV Kopi Senja Sejahtera',
        legalEntityType: 'CV',
        picName: 'Rina Kusuma',
        picEmail: 'rina@kopisenja.id',
        picPhone: '+62-812-9044-3120',
        npwp: '02.671.443.2-015.000',
        address: 'Jl. Senopati No. 48, Kebayoran Baru, Jakarta Selatan 12110',
      },
      {
        id: IDS.tenants.ciptaKarya,
        name: 'PT Cipta Karya Arsitektur',
        legalEntityType: 'PT',
        picName: 'Ir. Hendra Pratama',
        picEmail: 'hendra@ciptakarya-arch.co.id',
        picPhone: '+62-813-2209-7712',
        npwp: '03.882.190.4-423.000',
        address: 'Jl. Asia Afrika No. 112, Bandung 40261',
      },
      {
        id: IDS.tenants.finansa,
        name: 'PT Finansa Solusi Mandiri',
        legalEntityType: 'PT',
        picName: 'Dewi Kartika',
        picEmail: 'dewi.kartika@finansa.co.id',
        picPhone: '+62-815-7812-4409',
        npwp: '01.994.210.7-021.000',
        address: 'Jl. HR Rasuna Said Blok X-5, Kuningan, Jakarta Selatan 12950',
      },
    ]);

    // 2. Users (3 roles: admin, internal, client) with deterministic scrypt password hashes
    await tx.insert(users).values([
      {
        id: IDS.users.admin,
        email: 'admin@intiva.id',
        passwordHash: hashPassword('Admin123!', '00112233445566778899aabbccddeeff'),
        fullName: 'Budi Santoso',
        role: 'admin',
        isSuspended: false,
        tenantId: null,
      },
      {
        id: IDS.users.internal,
        email: 'ops@intiva.id',
        passwordHash: hashPassword('Internal123!', '112233445566778899aabbccddeeff00'),
        fullName: 'Siti Rahmawati',
        role: 'internal',
        isSuspended: false,
        tenantId: null,
      },
      {
        id: IDS.users.client,
        email: 'client@nusantaratech.co.id',
        passwordHash: hashPassword('Client123!', '2233445566778899aabbccddeeff0011'),
        fullName: 'Andi Wijaya',
        role: 'client',
        isSuspended: false,
        tenantId: IDS.tenants.nusantara,
      },
    ]);

    // 3. Spatial Hierarchy: 1 Site -> 1 Building (GKP) -> 3 Floors
    await tx.insert(locations).values([
      {
        id: IDS.locations.site,
        parentId: null,
        code: 'SITE-JKT-01',
        name: 'Kawasan Bisnis Sudirman',
        type: 'SITE',
        levelOrder: 0,
        address: 'Jl. Jenderal Sudirman Kav. 52-53, Senayan, Jakarta Selatan 12190',
        geom: SITE_GEOM,
        metadata: { city: 'Jakarta Selatan', zoning: 'Commercial CBD', totalLandSqm: 10800 },
        isActive: true,
      },
      {
        id: IDS.locations.buildingGkp,
        parentId: IDS.locations.site,
        code: 'GKP',
        name: 'Gedung Kantor Pusat',
        type: 'BUILDING',
        levelOrder: 0,
        address: 'Jl. Jenderal Sudirman Kav. 52, Jakarta Selatan 12190',
        geom: BUILDING_GKP_GEOM,
        metadata: {
          grade: 'Grade A',
          yearBuilt: 2021,
          totalFloors: 3,
          grossFloorAreaSqm: 2850,
        },
        isActive: true,
      },
      {
        id: IDS.locations.floor1,
        parentId: IDS.locations.buildingGkp,
        code: 'GKP-L1',
        name: 'Lantai 1',
        type: 'FLOOR',
        levelOrder: 1,
        svgSourceUrl: 's3://intiva-assets/floorplans/gkp-l1.svg',
        geom: BUILDING_GKP_GEOM,
        metadata: { usage: 'Lobby & Retail Commercial', netLeasableAreaSqm: 445.5 },
        isActive: true,
      },
      {
        id: IDS.locations.floor2,
        parentId: IDS.locations.buildingGkp,
        code: 'GKP-L2',
        name: 'Lantai 2',
        type: 'FLOOR',
        levelOrder: 2,
        svgSourceUrl: 's3://intiva-assets/floorplans/gkp-l2.svg',
        geom: BUILDING_GKP_GEOM,
        metadata: { usage: 'Tech & Corporate Office Suites', netLeasableAreaSqm: 512.0 },
        isActive: true,
      },
      {
        id: IDS.locations.floor3,
        parentId: IDS.locations.buildingGkp,
        code: 'GKP-L3',
        name: 'Lantai 3',
        type: 'FLOOR',
        levelOrder: 3,
        svgSourceUrl: 's3://intiva-assets/floorplans/gkp-l3.svg',
        geom: BUILDING_GKP_GEOM,
        metadata: { usage: 'Executive & Studio Suites', netLeasableAreaSqm: 486.0 },
        isActive: true,
      },
    ]);

    // 4. Polymorphic Assets: 12 SPACE assets (4 per floor) + 3 FACILITY assets
    await tx.insert(assets).values([
      // --- Lantai 1 (Retail / Commercial) ---
      {
        id: IDS.assets.l1_01,
        locationId: IDS.locations.floor1,
        code: 'GKP-L1-01',
        name: 'Unit Retail Lobby Barat',
        category: 'SPACE',
        subType: 'RETAIL',
        status: 'OCCUPIED', // Allocated to CTR-002 (expiring within 15 days -> EXPIRING_SOON)
        areaSqm: '98.50',
        basePriceIdr: 36_000_000,
        svgPolygonId: 'poly_gkp_l1_01',
        geom: FLOOR_QUADRANTS.sw,
        specs: {
          ceilingHeightM: 4.2,
          powerCapacityKva: 16.5,
          waterDrainage: true,
          frontage: 'Main Lobby Glass Facade',
        },
      },
      {
        id: IDS.assets.l1_02,
        locationId: IDS.locations.floor1,
        code: 'GKP-L1-02',
        name: 'Unit Retail Lobby Timur',
        category: 'SPACE',
        subType: 'RETAIL',
        status: 'AVAILABLE',
        areaSqm: '112.00',
        basePriceIdr: 42_000_000,
        svgPolygonId: 'poly_gkp_l1_02',
        geom: FLOOR_QUADRANTS.se,
        specs: {
          ceilingHeightM: 4.2,
          powerCapacityKva: 23,
          waterDrainage: true,
          frontage: 'Sudirman Pedestrian Plaza',
        },
      },
      {
        id: IDS.assets.l1_03,
        locationId: IDS.locations.floor1,
        code: 'GKP-L1-03',
        name: 'Ruang Layanan & Galeri Utara',
        category: 'SPACE',
        subType: 'RETAIL',
        status: 'AVAILABLE',
        areaSqm: '120.00',
        basePriceIdr: 38_500_000,
        svgPolygonId: 'poly_gkp_l1_03',
        geom: FLOOR_QUADRANTS.nw,
        specs: { ceilingHeightM: 3.8, powerCapacityKva: 16.5, acZone: 'Z-L1-N' },
      },
      {
        id: IDS.assets.l1_04,
        locationId: IDS.locations.floor1,
        code: 'GKP-L1-04',
        name: 'Unit Komersial Timur Laut',
        category: 'SPACE',
        subType: 'RETAIL',
        status: 'MAINTENANCE',
        areaSqm: '115.00',
        basePriceIdr: 37_000_000,
        svgPolygonId: 'poly_gkp_l1_04',
        geom: FLOOR_QUADRANTS.ne,
        specs: {
          ceilingHeightM: 3.8,
          powerCapacityKva: 16.5,
          maintenanceReason: 'Flooring & MEP panel upgrade',
        },
      },

      // --- Lantai 2 (Office Suites) ---
      {
        id: IDS.assets.l2_01,
        locationId: IDS.locations.floor2,
        code: 'GKP-L2-01',
        name: 'Suite Kantor 201 (Barat Daya)',
        category: 'SPACE',
        subType: 'OFFICE',
        status: 'OCCUPIED', // Allocated to CTR-001
        areaSqm: '132.50',
        basePriceIdr: 45_000_000,
        svgPolygonId: 'poly_gkp_l2_01',
        geom: FLOOR_QUADRANTS.sw,
        specs: { ceilingHeightM: 3.2, powerCapacityKva: 23, fiberReady: true, acZone: 'Z-L2-SW' },
      },
      {
        id: IDS.assets.l2_02,
        locationId: IDS.locations.floor2,
        code: 'GKP-L2-02',
        name: 'Suite Kantor 202 (Tenggara)',
        category: 'SPACE',
        subType: 'OFFICE',
        status: 'OCCUPIED', // Allocated to CTR-001
        areaSqm: '128.00',
        basePriceIdr: 44_000_000,
        svgPolygonId: 'poly_gkp_l2_02',
        geom: FLOOR_QUADRANTS.se,
        specs: { ceilingHeightM: 3.2, powerCapacityKva: 23, fiberReady: true, acZone: 'Z-L2-SE' },
      },
      {
        id: IDS.assets.l2_03,
        locationId: IDS.locations.floor2,
        code: 'GKP-L2-03',
        name: 'Suite Kantor 203 (Barat Laut)',
        category: 'SPACE',
        subType: 'OFFICE',
        status: 'AVAILABLE', // Requested in INQUIRY application
        areaSqm: '124.50',
        basePriceIdr: 43_000_000,
        svgPolygonId: 'poly_gkp_l2_03',
        geom: FLOOR_QUADRANTS.nw,
        specs: { ceilingHeightM: 3.2, powerCapacityKva: 16.5, fiberReady: true, acZone: 'Z-L2-NW' },
      },
      {
        id: IDS.assets.l2_04,
        locationId: IDS.locations.floor2,
        code: 'GKP-L2-04',
        name: 'Suite Kantor 204 (Timur Laut)',
        category: 'SPACE',
        subType: 'OFFICE',
        status: 'AVAILABLE',
        areaSqm: '127.00',
        basePriceIdr: 43_500_000,
        svgPolygonId: 'poly_gkp_l2_04',
        geom: FLOOR_QUADRANTS.ne,
        specs: { ceilingHeightM: 3.2, powerCapacityKva: 16.5, fiberReady: true, acZone: 'Z-L2-NE' },
      },

      // --- Lantai 3 (Executive & Studio Suites) ---
      {
        id: IDS.assets.l3_01,
        locationId: IDS.locations.floor3,
        code: 'GKP-L3-01',
        name: 'Studio Arsitektur 301',
        category: 'SPACE',
        subType: 'OFFICE',
        status: 'OCCUPIED', // Allocated to CTR-003
        areaSqm: '140.00',
        basePriceIdr: 52_000_000,
        svgPolygonId: 'poly_gkp_l3_01',
        geom: FLOOR_QUADRANTS.sw,
        specs: { ceilingHeightM: 3.5, naturalLight: 'Dual-aspect corner', fiberReady: true },
      },
      {
        id: IDS.assets.l3_02,
        locationId: IDS.locations.floor3,
        code: 'GKP-L3-02',
        name: 'Suite Eksekutif 302',
        category: 'SPACE',
        subType: 'OFFICE',
        status: 'AVAILABLE', // Linked to DRAFT CTR-004 (is_active_allocation = false)
        areaSqm: '126.00',
        basePriceIdr: 48_000_000,
        svgPolygonId: 'poly_gkp_l3_02',
        geom: FLOOR_QUADRANTS.se,
        specs: { ceilingHeightM: 3.5, meetingRoomBuiltIn: true, fiberReady: true },
      },
      {
        id: IDS.assets.l3_03,
        locationId: IDS.locations.floor3,
        code: 'GKP-L3-03',
        name: 'Suite Eksekutif 303',
        category: 'SPACE',
        subType: 'OFFICE',
        status: 'AVAILABLE',
        areaSqm: '118.00',
        basePriceIdr: 45_000_000,
        svgPolygonId: 'poly_gkp_l3_03',
        geom: FLOOR_QUADRANTS.nw,
        specs: { ceilingHeightM: 3.5, fiberReady: true, acZone: 'Z-L3-NW' },
      },
      {
        id: IDS.assets.l3_04,
        locationId: IDS.locations.floor3,
        code: 'GKP-L3-04',
        name: 'Ruang Arsip & Cadangan 304',
        category: 'SPACE',
        subType: 'OFFICE',
        status: 'RETIRED',
        areaSqm: '102.00',
        basePriceIdr: 32_000_000,
        svgPolygonId: 'poly_gkp_l3_04',
        geom: FLOOR_QUADRANTS.ne,
        specs: { ceilingHeightM: 3.2, retiredReason: 'Converted to building server & archive core' },
      },

      // --- 3 FACILITY Assets (Polymorphism proof: HVAC & Genset) ---
      {
        id: IDS.assets.facHvac01,
        locationId: IDS.locations.buildingGkp,
        code: 'GKP-FAC-HVAC-01',
        name: 'Chiller Sentral York 250 TR',
        category: 'FACILITY',
        subType: 'HVAC',
        status: 'AVAILABLE',
        areaSqm: null,
        basePriceIdr: 0,
        svgPolygonId: null,
        geom: null,
        specs: {
          manufacturer: 'York / Johnson Controls',
          model: 'YVAA-0250',
          coolingCapacityTr: 250,
          refrigerant: 'R-134a',
          serialNumber: 'YK-2021-88412',
          maintenanceIntervalDays: 90,
        },
      },
      {
        id: IDS.assets.facGen01,
        locationId: IDS.locations.buildingGkp,
        code: 'GKP-FAC-GEN-01',
        name: 'Genset Caterpillar C15 500 kVA',
        category: 'FACILITY',
        subType: 'GENERATOR',
        status: 'AVAILABLE',
        areaSqm: null,
        basePriceIdr: 0,
        svgPolygonId: null,
        geom: null,
        specs: {
          manufacturer: 'Caterpillar',
          model: 'C15 ACERT',
          ratedPowerKva: 500,
          fuelTankLiters: 1200,
          atsEquipped: true,
          lastLoadTestDate: formatIsoDateOffset(-20),
        },
      },
      {
        id: IDS.assets.facHvac02,
        locationId: IDS.locations.floor2,
        code: 'GKP-FAC-HVAC-02',
        name: 'Air Handling Unit (AHU) Lantai 2',
        category: 'FACILITY',
        subType: 'HVAC',
        status: 'MAINTENANCE',
        areaSqm: null,
        basePriceIdr: 0,
        svgPolygonId: null,
        geom: null,
        specs: {
          manufacturer: 'Daikin',
          airflowCfm: 14500,
          filterGrade: 'MERV-13',
          servedFloor: 'GKP-L2',
          scheduledServiceNotes: 'Belt tensioning and coil flushing in progress',
        },
      },
    ]);

    // 5. Contracts: 3 ACTIVE (incl. 1 expiring in 12 days -> EXPIRING_SOON) + 1 DRAFT
    await tx.insert(tenantContracts).values([
      {
        id: IDS.contracts.ctr001,
        contractNumber: 'CTR/GKP/2026/001',
        tenantId: IDS.tenants.nusantara,
        startDate: formatIsoDateOffset(-180),
        endDate: formatIsoDateOffset(185),
        totalValueIdr: 1_068_000_000,
        scheme: 'TERMIN',
        installmentCount: 4,
        dpPercentage: '0.00',
        utilitiesIncluded: false,
        status: 'ACTIVE',
        notes: 'Sewa 2 unit kantor Lantai 2 (GKP-L2-01 & GKP-L2-02) pembayaran 4 termin triwulan.',
        createdBy: IDS.users.internal,
      },
      {
        id: IDS.contracts.ctr002Expiring,
        contractNumber: 'CTR/GKP/2026/002',
        tenantId: IDS.tenants.kopiSenja,
        startDate: formatIsoDateOffset(-353),
        endDate: formatIsoDateOffset(12), // Expiring within 15 days -> triggers EXPIRING_SOON
        totalValueIdr: 432_000_000,
        scheme: 'LUNAS',
        installmentCount: 1,
        dpPercentage: '0.00',
        utilitiesIncluded: true,
        status: 'ACTIVE',
        notes: 'Kontrak retail lobby barat lunas di muka. Segera jatuh tempo untuk perpanjangan.',
        createdBy: IDS.users.internal,
      },
      {
        id: IDS.contracts.ctr003Dp,
        contractNumber: 'CTR/GKP/2026/003',
        tenantId: IDS.tenants.ciptaKarya,
        startDate: formatIsoDateOffset(-90),
        endDate: formatIsoDateOffset(275),
        totalValueIdr: 624_000_000,
        scheme: 'DP',
        installmentCount: 3,
        dpPercentage: '30.00',
        utilitiesIncluded: false,
        status: 'ACTIVE',
        notes: 'Studio Lantai 3 dengan skema DP 30% dan 3 kali angsuran pelunasan.',
        createdBy: IDS.users.admin,
      },
      {
        id: IDS.contracts.ctr004Draft,
        contractNumber: 'CTR/GKP/2026/004',
        tenantId: IDS.tenants.finansa,
        startDate: formatIsoDateOffset(15),
        endDate: formatIsoDateOffset(380),
        totalValueIdr: 576_000_000,
        scheme: 'TERMIN',
        installmentCount: 6,
        dpPercentage: '0.00',
        utilitiesIncluded: false,
        status: 'DRAFT',
        notes: 'Draft perjanjian sewa Suite Eksekutif 302 menunggu tanda tangan direksi.',
        createdBy: IDS.users.internal,
      },
    ]);

    // 6. Contract Asset Allocations (is_active_allocation = true ONLY for ACTIVE contracts)
    await tx.insert(contractAssets).values([
      {
        contractId: IDS.contracts.ctr001,
        assetId: IDS.assets.l2_01,
        agreedPriceIdr: 540_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr001,
        assetId: IDS.assets.l2_02,
        agreedPriceIdr: 528_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr002Expiring,
        assetId: IDS.assets.l1_01,
        agreedPriceIdr: 432_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr003Dp,
        assetId: IDS.assets.l3_01,
        agreedPriceIdr: 624_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr004Draft,
        assetId: IDS.assets.l3_02,
        agreedPriceIdr: 576_000_000,
        isActiveAllocation: false,
      },
    ]);

    // 7. Invoices & Invoice Items
    await tx.insert(invoices).values([
      {
        id: IDS.invoices.inv001,
        invoiceNumber: 'INV/GKP/2026/0001',
        contractId: IDS.contracts.ctr002Expiring,
        tenantId: IDS.tenants.kopiSenja,
        installmentNo: 1,
        issueDate: formatIsoDateOffset(-353),
        dueDate: formatIsoDateOffset(-339),
        subtotalIdr: 432_000_000,
        taxIdr: 47_520_000,
        totalIdr: 479_520_000,
        paidIdr: 479_520_000,
        status: 'PAID',
      },
      {
        id: IDS.invoices.inv002,
        invoiceNumber: 'INV/GKP/2026/0002',
        contractId: IDS.contracts.ctr001,
        tenantId: IDS.tenants.nusantara,
        installmentNo: 1,
        issueDate: formatIsoDateOffset(-180),
        dueDate: formatIsoDateOffset(-166),
        subtotalIdr: 267_000_000,
        taxIdr: 29_370_000,
        totalIdr: 296_370_000,
        paidIdr: 296_370_000,
        status: 'PAID',
      },
      {
        id: IDS.invoices.inv003,
        invoiceNumber: 'INV/GKP/2026/0003',
        contractId: IDS.contracts.ctr001,
        tenantId: IDS.tenants.nusantara,
        installmentNo: 2,
        issueDate: formatIsoDateOffset(-20),
        dueDate: formatIsoDateOffset(10),
        subtotalIdr: 267_000_000,
        taxIdr: 29_370_000,
        totalIdr: 296_370_000,
        paidIdr: 150_000_000,
        status: 'PARTIAL',
      },
      {
        id: IDS.invoices.inv004,
        invoiceNumber: 'INV/GKP/2026/0004',
        contractId: IDS.contracts.ctr003Dp,
        tenantId: IDS.tenants.ciptaKarya,
        installmentNo: 1,
        issueDate: formatIsoDateOffset(-90),
        dueDate: formatIsoDateOffset(-76),
        subtotalIdr: 187_200_000,
        taxIdr: 20_592_000,
        totalIdr: 207_792_000,
        paidIdr: 207_792_000,
        status: 'PAID',
      },
      {
        id: IDS.invoices.inv005,
        invoiceNumber: 'INV/GKP/2026/0005',
        contractId: IDS.contracts.ctr003Dp,
        tenantId: IDS.tenants.ciptaKarya,
        installmentNo: 2,
        issueDate: formatIsoDateOffset(-5),
        dueDate: formatIsoDateOffset(25),
        subtotalIdr: 145_600_000,
        taxIdr: 16_016_000,
        totalIdr: 161_616_000,
        paidIdr: 0,
        status: 'ISSUED',
      },
    ]);

    await tx.insert(invoiceItems).values([
      {
        invoiceId: IDS.invoices.inv001,
        description: 'Sewa Tahunan Unit Retail GKP-L1-01 (Lunas)',
        quantity: '1.00',
        unitPriceIdr: 432_000_000,
        amountIdr: 432_000_000,
      },
      {
        invoiceId: IDS.invoices.inv002,
        description: 'Sewa Suite GKP-L2-01 & GKP-L2-02 — Termin 1/4',
        quantity: '1.00',
        unitPriceIdr: 267_000_000,
        amountIdr: 267_000_000,
      },
      {
        invoiceId: IDS.invoices.inv003,
        description: 'Sewa Suite GKP-L2-01 & GKP-L2-02 — Termin 2/4',
        quantity: '1.00',
        unitPriceIdr: 267_000_000,
        amountIdr: 267_000_000,
      },
      {
        invoiceId: IDS.invoices.inv004,
        description: 'Uang Muka (DP 30%) Studio GKP-L3-01',
        quantity: '1.00',
        unitPriceIdr: 187_200_000,
        amountIdr: 187_200_000,
      },
      {
        invoiceId: IDS.invoices.inv005,
        description: 'Angsuran Pelunasan 1/3 Studio GKP-L3-01',
        quantity: '1.00',
        unitPriceIdr: 145_600_000,
        amountIdr: 145_600_000,
      },
    ]);

    // 8. Payments Ledger
    await tx.insert(payments).values([
      {
        id: IDS.payments.pay001,
        invoiceId: IDS.invoices.inv001,
        amountIdr: 479_520_000,
        paymentDate: new Date(Date.now() - 345 * 86_400_000),
        paymentMethod: 'BANK_TRANSFER',
        referenceNo: 'BCA-TRF-2026-009182',
        recordedBy: IDS.users.internal,
        notes: 'Pelunasan penuh kontrak tahunan CV Kopi Senja Sejahtera',
      },
      {
        id: IDS.payments.pay002,
        invoiceId: IDS.invoices.inv002,
        amountIdr: 296_370_000,
        paymentDate: new Date(Date.now() - 172 * 86_400_000),
        paymentMethod: 'VA',
        referenceNo: 'MDR-VA-8890012445',
        recordedBy: IDS.users.internal,
        notes: 'Pembayaran Termin 1 PT Nusantara Teknologi Digital',
      },
      {
        id: IDS.payments.pay003,
        invoiceId: IDS.invoices.inv003,
        amountIdr: 150_000_000,
        paymentDate: new Date(Date.now() - 6 * 86_400_000),
        paymentMethod: 'BANK_TRANSFER',
        referenceNo: 'BNI-TRF-2026-441092',
        recordedBy: IDS.users.internal,
        notes: 'Pembayaran parsial Termin 2, sisa menunggu kliring pekan depan',
      },
      {
        id: IDS.payments.pay004,
        invoiceId: IDS.invoices.inv004,
        amountIdr: 207_792_000,
        paymentDate: new Date(Date.now() - 82 * 86_400_000),
        paymentMethod: 'BANK_TRANSFER',
        referenceNo: 'BCA-TRF-2026-310944',
        recordedBy: IDS.users.admin,
        notes: 'Pelunasan DP 30% PT Cipta Karya Arsitektur',
      },
    ]);

    // 9. Tenant Onboarding: 1 INQUIRY application + 1 pending document + settings
    await tx.insert(tenantApplications).values([
      {
        id: IDS.applications.app001,
        tenantId: IDS.tenants.nusantara,
        contractId: null,
        status: 'INQUIRY',
        currentStage: 3,
        encryptedStageData: {
          stage1: encryptStagePayload(
            {
              companyName: 'PT Nusantara Teknologi Digital',
              legalEntityType: 'PT',
              npwp: '01.345.678.9-012.000',
              expansionPurpose: 'Penambahan ruang tim engineering & produk (25 personel)',
            },
            'intiva-seed-app001-stage1',
          ),
          stage2: encryptStagePayload(
            {
              desiredLeaseMonths: 12,
              preferredScheme: 'TERMIN',
              requestedMoveInDate: formatIsoDateOffset(30),
            },
            'intiva-seed-app001-stage2',
          ),
        },
        requestedAssetIds: [IDS.assets.l2_03],
        consentAcceptedAt: new Date(Date.now() - 3 * 86_400_000),
        submittedAt: new Date(Date.now() - 2 * 86_400_000),
        reviewedBy: null,
        reviewNotes: null,
        createdBy: IDS.users.client,
      },
    ]);

    await tx.insert(tenantApplicationDocuments).values([
      {
        id: IDS.documents.doc001,
        applicationId: IDS.applications.app001,
        documentType: 'NIB',
        storageKey: 'onboarding/80000000-0000-4000-8000-000000000001/nib-pt-nusantara.pdf',
        originalFilename: 'NIB_PT_Nusantara_Teknologi_Digital.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 428_512,
        verificationStatus: 'PENDING',
        uploadedBy: IDS.users.client,
      },
    ]);

    await tx.insert(tenantOnboardingSettings).values([
      {
        settingKey: 'required_documents',
        settingValue: {
          PT: ['NIB', 'AKTA_PENDIRIAN', 'NPWP', 'KTP_DIREKTUR'],
          CV: ['NIB', 'NPWP', 'KTP_PENANGGUNG_JAWAB'],
          PERORANGAN: ['KTP', 'NPWP'],
        },
        updatedBy: IDS.users.admin,
      },
      {
        settingKey: 'upload_limits',
        settingValue: {
          maxFileSizeBytes: 10_485_760,
          maxUploadsPerHour: 20,
          allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
        },
        updatedBy: IDS.users.admin,
      },
    ]);

    // 10. Asset Activities & Audit Logs
    await tx.insert(assetActivities).values([
      {
        assetId: IDS.assets.l1_04,
        activityType: 'MAINTENANCE',
        description: 'Peremajaan panel kelistrikan dan penggantian lantai granit lobby timur laut.',
        performedBy: IDS.users.internal,
        metadata: { contractor: 'PT Teknik Mandiri', estimatedCompletionDays: 10 },
      },
      {
        assetId: IDS.assets.facHvac02,
        activityType: 'MAINTENANCE',
        description: 'Servis berkala AHU Lantai 2: pembersihan koil evaporator dan kalibrasi damper.',
        performedBy: IDS.users.internal,
        metadata: { workOrderNo: 'WO-GKP-2026-041' },
      },
      {
        assetId: IDS.assets.facGen01,
        activityType: 'INSPECTION',
        description: 'Uji beban (load bank test) Genset 500 kVA selama 2 jam — seluruh parameter normal.',
        performedBy: IDS.users.admin,
        metadata: { loadPercent: 80, voltageStable: true },
      },
    ]);

    await tx.insert(auditLogs).values([
      {
        entityType: 'CONTRACT',
        entityId: IDS.contracts.ctr001,
        action: 'ACTIVATED',
        actorId: IDS.users.admin,
        details: { contractNumber: 'CTR/GKP/2026/001', assetCodes: ['GKP-L2-01', 'GKP-L2-02'] },
      },
      {
        entityType: 'CONTRACT',
        entityId: IDS.contracts.ctr002Expiring,
        action: 'ACTIVATED',
        actorId: IDS.users.admin,
        details: { contractNumber: 'CTR/GKP/2026/002', assetCodes: ['GKP-L1-01'] },
      },
      {
        entityType: 'APPLICATION',
        entityId: IDS.applications.app001,
        action: 'SUBMITTED',
        actorId: IDS.users.client,
        details: { requestedAssetCodes: ['GKP-L2-03'], status: 'INQUIRY' },
      },
    ]);
  });

  console.log('[db:seed] Seed completed deterministically:');
  console.log('  - 3 users (admin@intiva.id, ops@intiva.id, client@nusantaratech.co.id)');
  console.log('  - 5 locations (1 Site -> 1 Building GKP -> 3 Floors)');
  console.log('  - 15 assets (12 SPACE polygons inside GKP footprint + 3 FACILITY HVAC/Genset)');
  console.log('  - 4 tenants, 4 contracts (3 ACTIVE incl. 1 expiring in 12d, 1 DRAFT)');
  console.log('  - 5 invoices, 5 invoice items, 4 payments');
  console.log('  - 1 INQUIRY tenant application + 1 document + onboarding settings');
}

seed()
  .catch((err) => {
    console.error('[db:seed] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
