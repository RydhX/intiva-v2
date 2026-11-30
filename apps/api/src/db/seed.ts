import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { createCipheriv, createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GeoJsonMultiPolygon, GeoJsonPolygon, SvgViewBox } from '@intiva/shared';
import { hashPassword } from '../lib/password.js';
import { uploadObjectToMinio, uploadSvgToMinio } from '../lib/storage.js';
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const SEED_SPATIAL_DIR = path.join(REPO_ROOT, 'data', 'seed-spatial');
const SHAPEFILE_PATH = path.join(SEED_SPATIAL_DIR, 'area', 'KawasanPusat_PTINTI_77.shp');
const GKP_SVG_DIR = path.join(SEED_SPATIAL_DIR, 'gkp');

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
    floor11: '20000000-0000-4000-8000-000000000006',
    buildingGdB1: '20000000-0000-4000-8000-000000000010',
    buildingGdB2: '20000000-0000-4000-8000-000000000011',
    floorGdB1L1: '20000000-0000-4000-8000-000000000012',
    floorGdB2L1: '20000000-0000-4000-8000-000000000013',
  },
  assets: {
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

interface ParsedShapefileResult {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: GeoJsonPolygon | GeoJsonMultiPolygon;
    properties: Record<string, unknown> & {
      nama_gedun?: string;
      area_sqm: number;
      utm_epsg: number;
      feature_index: number;
    };
  }>;
  metadata: {
    srid: number;
    source_crs: string;
    utm_epsg: number;
    feature_count: number;
    total_area_sqm: number;
    bbox: [number, number, number, number];
  };
}

interface ParsedSvgResult {
  viewBox: SvgViewBox;
  sanitizedSvg: string;
  detectedUnits: Array<{
    svgPolygonId: string;
    label: string;
    elementTag: string;
    relativeAreaRatio: number;
  }>;
}

function deterministicUuid(seedKey: string): string {
  const hex = createHash('sha256').update(`intiva-v2:${seedKey}`).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

function toMultiPolygon(geom: GeoJsonPolygon | GeoJsonMultiPolygon): GeoJsonMultiPolygon {
  if (geom.type === 'MultiPolygon') return geom;
  return {
    type: 'MultiPolygon',
    coordinates: [geom.coordinates],
  };
}

function makeBufferedSiteEnvelope(
  bbox: [number, number, number, number],
  padDeg = 0.00025,
): GeoJsonMultiPolygon {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const x0 = Number((minLon - padDeg).toFixed(7));
  const y0 = Number((minLat - padDeg).toFixed(7));
  const x1 = Number((maxLon + padDeg).toFixed(7));
  const y1 = Number((maxLat + padDeg).toFixed(7));
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
          [x0, y0],
        ],
      ],
    ],
  };
}

function resolveSpatialPython(): string {
  const winVenv = path.join(REPO_ROOT, 'apps', 'spatial', '.venv', 'Scripts', 'python.exe');
  if (existsSync(winVenv)) return winVenv;
  const unixVenv = path.join(REPO_ROOT, 'apps', 'spatial', '.venv', 'bin', 'python');
  if (existsSync(unixVenv)) return unixVenv;
  return process.platform === 'win32' ? 'python' : 'python3';
}

async function parseShapefileViaSpatial(shpPath: string): Promise<ParsedShapefileResult> {
  const spatialBaseUrl = (process.env.SPATIAL_SERVICE_URL ?? 'http://localhost:8000').replace(
    /\/+$/,
    '',
  );

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${spatialBaseUrl}/spatial/parse-shapefile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shapefile_path: shpPath }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      return (await res.json()) as ParsedShapefileResult;
    }
  } catch {
    // Fall back to direct Python invocation of apps/spatial module
  }

  const pythonBin = resolveSpatialPython();
  const spatialDir = path.join(REPO_ROOT, 'apps', 'spatial');
  const script = [
    'import json, sys',
    'from app.services.shapefile_parser import parse_shapefile_path',
    'print(json.dumps(parse_shapefile_path(sys.argv[1])))',
  ].join('; ');

  const stdout = execFileSync(pythonBin, ['-c', script, shpPath], {
    cwd: spatialDir,
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  return JSON.parse(stdout) as ParsedShapefileResult;
}

async function parseSvgViaSpatial(
  svgPath: string,
  buildingCode: string,
  floorCode: string,
): Promise<ParsedSvgResult> {
  const svgContent = readFileSync(svgPath, 'utf8');
  const spatialBaseUrl = (process.env.SPATIAL_SERVICE_URL ?? 'http://localhost:8000').replace(
    /\/+$/,
    '',
  );

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${spatialBaseUrl}/spatial/parse-svg`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        svg_content: svgContent,
        building_code: buildingCode,
        floor_code: floorCode,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      return (await res.json()) as ParsedSvgResult;
    }
  } catch {
    // Fall back to direct Python invocation of apps/spatial module
  }

  const pythonBin = resolveSpatialPython();
  const spatialDir = path.join(REPO_ROOT, 'apps', 'spatial');
  const script = [
    'import json, sys',
    'from pathlib import Path',
    'from app.services.svg_parser import parse_architectural_svg',
    'svg_xml = Path(sys.argv[1]).read_text(encoding="utf-8")',
    'print(json.dumps(parse_architectural_svg(svg_xml, building_code=sys.argv[2], floor_code=sys.argv[3])))',
  ].join('; ');

  const stdout = execFileSync(pythonBin, ['-c', script, svgPath, buildingCode, floorCode], {
    cwd: spatialDir,
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
  return JSON.parse(stdout) as ParsedSvgResult;
}

function formatIsoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function encryptStagePayload(payload: Record<string, unknown>, ivSeed: string) {
  const keyHex =
    process.env.TENANT_DATA_ENCRYPTION_KEY ??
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

interface GkpFloorSeedSpec {
  id: string;
  code: string;
  name: string;
  levelOrder: number;
  svgFilename: string;
  usage: string;
  targetFloorAreaSqm: number;
  defaultSubType: string;
  baseRatePerSqmIdr: number;
}

const GKP_FLOOR_SPECS: GkpFloorSeedSpec[] = [
  {
    id: IDS.locations.floor1,
    code: 'GKP-L1',
    name: 'Lantai 1',
    levelOrder: 1,
    svgFilename: 'GKP_L1.svg',
    usage: 'Lobby Utama & Area Komersial / Retail',
    targetFloorAreaSqm: 580,
    defaultSubType: 'RETAIL',
    baseRatePerSqmIdr: 220_000,
  },
  {
    id: IDS.locations.floor2,
    code: 'GKP-L2',
    name: 'Lantai 2',
    levelOrder: 2,
    svgFilename: 'GKP_L2.svg',
    usage: 'Ruang Perkantoran & Unit Tenant Korporat',
    targetFloorAreaSqm: 1180,
    defaultSubType: 'OFFICE',
    baseRatePerSqmIdr: 185_000,
  },
  {
    id: IDS.locations.floor3,
    code: 'GKP-L3',
    name: 'Lantai 3',
    levelOrder: 3,
    svgFilename: 'GKP_L3.svg',
    usage: 'Studio Operasional & Suite Eksekutif',
    targetFloorAreaSqm: 1220,
    defaultSubType: 'OFFICE',
    baseRatePerSqmIdr: 175_000,
  },
  {
    id: IDS.locations.floor11,
    code: 'GKP-L11',
    name: 'Lantai 11',
    levelOrder: 11,
    svgFilename: 'GKP_L11.svg',
    usage: 'Executive Boardroom & Penthouse Suites',
    targetFloorAreaSqm: 960,
    defaultSubType: 'EXECUTIVE',
    baseRatePerSqmIdr: 240_000,
  },
];

async function seed() {
  console.log('[db:seed] Starting deterministic PT INTI Bandung spatial database seed...');

  if (!existsSync(SHAPEFILE_PATH)) {
    throw new Error(`Real PT INTI Bandung Shapefile not found at ${SHAPEFILE_PATH}`);
  }

  // 1. Parse real Bandung Shapefile via apps/spatial (geopandas EPSG:32748 -> EPSG:4326)
  console.log('[db:seed] Parsing KawasanPusat_PTINTI_77.shp (EPSG:32748 -> EPSG:4326)...');
  const shpFc = await parseShapefileViaSpatial(SHAPEFILE_PATH);
  const siteGeom = makeBufferedSiteEnvelope(shpFc.metadata.bbox);

  // Map real shapefile features to buildings cleanly (handling duplicate DBF 'Gd_B')
  const buildingDefinitions = [
    {
      id: IDS.locations.buildingGkp,
      code: 'GKP',
      name: 'Gedung Kantor Pusat (Gd_A)',
      address: 'Jl. Moch. Toha No. 77, Blok A, Bandung 40253',
      grade: 'Grade A',
      totalFloors: 4,
    },
    {
      id: IDS.locations.buildingGdB1,
      code: 'GD-B1',
      name: 'Gedung Operasional B1 (Gd_B)',
      address: 'Jl. Moch. Toha No. 77, Blok B Selatan, Bandung 40253',
      grade: 'Industrial / Office',
      totalFloors: 1,
    },
    {
      id: IDS.locations.buildingGdB2,
      code: 'GD-B2',
      name: 'Gedung Penunjang B2 (Gd_B)',
      address: 'Jl. Moch. Toha No. 77, Blok B Timur, Bandung 40253',
      grade: 'Support Wing',
      totalFloors: 1,
    },
  ];

  // 2. Parse available real GKP SVG floorplans & upload sanitized SVGs to MinIO S3
  const parsedFloors: Array<{
    spec: GkpFloorSeedSpec;
    svgSourceUrl: string | null;
    parsed: ParsedSvgResult | null;
  }> = [];

  for (const spec of GKP_FLOOR_SPECS) {
    const svgPath = path.join(GKP_SVG_DIR, spec.svgFilename);
    if (existsSync(svgPath)) {
      console.log(`[db:seed] Parsing & sanitizing ${spec.svgFilename}...`);
      const parsed = await parseSvgViaSpatial(svgPath, 'GKP', spec.code);
      const { svgSourceUrl } = await uploadSvgToMinio({
        floorCode: spec.code,
        filename: spec.svgFilename,
        content: parsed.sanitizedSvg,
        deterministicKey: `floorplans/${spec.code.toLowerCase()}/${spec.svgFilename.toLowerCase()}`,
      });
      parsedFloors.push({ spec, svgSourceUrl, parsed });
    } else {
      console.log(
        `[db:seed] Note: ${spec.svgFilename} not found in data/seed-spatial/gkp/ — seeding ${spec.code} ready for SVG upload.`,
      );
      parsedFloors.push({ spec, svgSourceUrl: null, parsed: null });
    }
  }

  // Build deterministic SPACE asset records matching exact SVG room IDs
  interface SeedSpaceAsset {
    id: string;
    locationId: string;
    code: string;
    name: string;
    subType: string;
    status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
    areaSqm: string;
    basePriceIdr: number;
    svgPolygonId: string;
    specs: Record<string, unknown>;
  }

  const spaceAssets: SeedSpaceAsset[] = [];
  const assetIdBySvgId = new Map<string, string>();

  // Status & role overrides on real GKP room IDs
  const occupiedSvgIds = new Set(['L1_R01', 'L2_R01', 'L2_R02', 'L2_R03', 'L3_R01', 'L3_R02']);
  const maintenanceSvgIds = new Set(['L2_R05', 'L3_R10']);
  const retiredSvgIds = new Set(['L2_R17', 'L3_R32']);

  for (const { spec, parsed } of parsedFloors) {
    if (!parsed) continue;
    for (const unit of parsed.detectedUnits) {
      const svgId = unit.svgPolygonId;
      const roomSuffix = svgId.replace(/^L\d+[_-]?/i, '').toUpperCase();
      const assetCode = `${spec.code}-${roomSuffix}`;
      // Preserve well-known ID for L1_R01 so API tests remain clean
      const assetId =
        svgId === 'L1_R01'
          ? '30000000-0000-4000-8000-000000000101'
          : deterministicUuid(`asset:${assetCode}`);
      assetIdBySvgId.set(svgId, assetId);

      const computedArea = Math.max(
        18,
        Math.round(spec.targetFloorAreaSqm * unit.relativeAreaRatio * 100) / 100,
      );
      const computedMonthlyRate =
        Math.round((computedArea * spec.baseRatePerSqmIdr) / 500_000) * 500_000;

      let status: SeedSpaceAsset['status'] = 'AVAILABLE';
      if (occupiedSvgIds.has(svgId)) status = 'OCCUPIED';
      else if (maintenanceSvgIds.has(svgId)) status = 'MAINTENANCE';
      else if (retiredSvgIds.has(svgId)) status = 'RETIRED';

      const readableName =
        spec.levelOrder === 1
          ? `Unit Komersial ${svgId.replace('_', ' ')}`
          : spec.levelOrder === 2
            ? `Suite Kantor ${svgId.replace('_', ' ')}`
            : `Ruang Operasional ${svgId.replace('_', ' ')}`;

      spaceAssets.push({
        id: assetId,
        locationId: spec.id,
        code: assetCode,
        name: readableName,
        subType: spec.defaultSubType,
        status,
        areaSqm: computedArea.toFixed(2),
        basePriceIdr: Math.max(8_000_000, computedMonthlyRate),
        svgPolygonId: svgId,
        specs: {
          ceilingHeightM: spec.levelOrder === 1 ? 4.2 : 3.2,
          powerCapacityKva: spec.levelOrder === 1 ? 23 : 16.5,
          fiberReady: true,
          svgElementTag: unit.elementTag,
          relativeAreaRatio: unit.relativeAreaRatio,
          ...(maintenanceSvgIds.has(svgId)
            ? { maintenanceReason: 'Peremajaan ducting AC & panel kelistrikan' }
            : {}),
          ...(retiredSvgIds.has(svgId)
            ? { retiredReason: 'Dialihfungsikan menjadi ruang utilitas & arsip internal gedung' }
            : {}),
        },
      });
    }
  }

  const l1R01Id = assetIdBySvgId.get('L1_R01')!;
  const l2R01Id = assetIdBySvgId.get('L2_R01')!;
  const l2R02Id = assetIdBySvgId.get('L2_R02')!;
  const l2R03Id = assetIdBySvgId.get('L2_R03')!;
  const l2R04Id = assetIdBySvgId.get('L2_R04')!;
  const l2R05Id = assetIdBySvgId.get('L2_R05')!;
  const l3R01Id = assetIdBySvgId.get('L3_R01')!;
  const l3R02Id = assetIdBySvgId.get('L3_R02')!;
  const l3R03Id = assetIdBySvgId.get('L3_R03')!;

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

    // 1. Tenants (4 realistic Bandung / Indonesian commercial tenants)
    await tx.insert(tenants).values([
      {
        id: IDS.tenants.nusantara,
        name: 'PT Nusantara Teknologi Digital',
        legalEntityType: 'PT',
        picName: 'Andi Wijaya',
        picEmail: 'andi.wijaya@nusantaratech.co.id',
        picPhone: '+62-811-2201-8840',
        npwp: '01.345.678.9-423.000',
        address: 'Jl. Moch. Toha No. 77, Gedung GKP Lt. 2, Bandung 40253',
      },
      {
        id: IDS.tenants.kopiSenja,
        name: 'CV Kopi Senja Sejahtera',
        legalEntityType: 'CV',
        picName: 'Rina Kusuma',
        picEmail: 'rina@kopisenja.id',
        picPhone: '+62-812-9044-3120',
        npwp: '02.671.443.2-423.000',
        address: 'Jl. Braga No. 48, Sumur Bandung, Bandung 40111',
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
        npwp: '01.994.210.7-423.000',
        address: 'Jl. Ir. H. Juanda No. 88, Dago, Bandung 40132',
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

    // 3. Real Bandung Spatial Hierarchy from KawasanPusat_PTINTI_77.shp
    const buildingRows = shpFc.features.map((feat, idx) => {
      const def = buildingDefinitions[idx] ?? {
        id: deterministicUuid(`building:${idx}`),
        code: `BLDG-${idx + 1}`,
        name: String(feat.properties.nama_gedun ?? `Gedung ${idx + 1}`),
        address: 'Jl. Moch. Toha No. 77, Bandung 40253',
        grade: 'Standard',
        totalFloors: 1,
      };
      return {
        id: def.id,
        parentId: IDS.locations.site,
        code: def.code,
        name: def.name,
        type: 'BUILDING' as const,
        levelOrder: idx,
        address: def.address,
        svgSourceUrl: null,
        geom: toMultiPolygon(feat.geometry),
        metadata: {
          sourceName: feat.properties.nama_gedun ?? def.code,
          footprintAreaSqm: feat.properties.area_sqm,
          utmEpsg: feat.properties.utm_epsg,
          grade: def.grade,
          totalFloors: def.totalFloors,
          shapefileSource: 'KawasanPusat_PTINTI_77.shp',
        },
        isActive: true,
      };
    });

    const gkpFloorRows = parsedFloors.map(({ spec, svgSourceUrl, parsed }) => ({
      id: spec.id,
      parentId: IDS.locations.buildingGkp,
      code: spec.code,
      name: spec.name,
      type: 'FLOOR' as const,
      levelOrder: spec.levelOrder,
      address: null,
      svgSourceUrl,
      geom: null,
      metadata: {
        usage: spec.usage,
        netLeasableAreaSqm: spec.targetFloorAreaSqm,
        ...(parsed
          ? {
              viewBox: parsed.viewBox,
              svgUnitCount: parsed.detectedUnits.length,
              svgSourceFile: spec.svgFilename,
            }
          : { awaitingSvgUpload: true }),
      },
      isActive: true,
    }));

    const otherBuildingFloorRows = [
      {
        id: IDS.locations.floorGdB1L1,
        parentId: IDS.locations.buildingGdB1,
        code: 'GD-B1-L1',
        name: 'Lantai 1',
        type: 'FLOOR' as const,
        levelOrder: 1,
        address: null,
        svgSourceUrl: null,
        geom: null,
        metadata: {
          usage: 'Area Operasional & Produksi',
          netLeasableAreaSqm: 1100,
          awaitingSvgUpload: true,
        },
        isActive: true,
      },
      {
        id: IDS.locations.floorGdB2L1,
        parentId: IDS.locations.buildingGdB2,
        code: 'GD-B2-L1',
        name: 'Lantai 1',
        type: 'FLOOR' as const,
        levelOrder: 1,
        address: null,
        svgSourceUrl: null,
        geom: null,
        metadata: {
          usage: 'Fasilitas Penunjang & Logistik',
          netLeasableAreaSqm: 500,
          awaitingSvgUpload: true,
        },
        isActive: true,
      },
    ];

    await tx.insert(locations).values([
      {
        id: IDS.locations.site,
        parentId: null,
        code: 'SITE-BDG-INTI',
        name: 'Kawasan Pusat PT INTI — Bandung',
        type: 'SITE',
        levelOrder: 0,
        address: 'Jl. Moch. Toha No. 77, Cigereleng, Regol, Kota Bandung 40253',
        svgSourceUrl: null,
        geom: siteGeom,
        metadata: {
          city: 'Bandung',
          province: 'Jawa Barat',
          zoning: 'Kawasan Industri & Perkantoran BUMN',
          sourceCrs: shpFc.metadata.source_crs,
          totalBuildingFootprintSqm: shpFc.metadata.total_area_sqm,
        },
        isActive: true,
      },
      ...buildingRows,
      ...gkpFloorRows,
      ...otherBuildingFloorRows,
    ]);

    // 4. Polymorphic Assets: Real SVG SPACE units + 3 FACILITY assets
    await tx.insert(assets).values([
      ...spaceAssets.map((sa) => ({
        id: sa.id,
        locationId: sa.locationId,
        code: sa.code,
        name: sa.name,
        category: 'SPACE' as const,
        subType: sa.subType,
        status: sa.status,
        areaSqm: sa.areaSqm,
        basePriceIdr: sa.basePriceIdr,
        svgPolygonId: sa.svgPolygonId,
        geom: null,
        specs: sa.specs,
      })),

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
          serialNumber: 'YK-BDG-2021-88412',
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
        name: 'Air Handling Unit (AHU) GKP Lantai 2',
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
        contractNumber: 'CTR/GKP-BDG/2026/001',
        tenantId: IDS.tenants.nusantara,
        startDate: formatIsoDateOffset(-180),
        endDate: formatIsoDateOffset(185),
        totalValueIdr: 720_000_000,
        scheme: 'TERMIN',
        installmentCount: 4,
        dpPercentage: '0.00',
        utilitiesIncluded: false,
        status: 'ACTIVE',
        notes: 'Sewa 3 suite kantor GKP Lantai 2 (L2_R01, L2_R02, L2_R03) pembayaran 4 termin.',
        createdBy: IDS.users.internal,
      },
      {
        id: IDS.contracts.ctr002Expiring,
        contractNumber: 'CTR/GKP-BDG/2026/002',
        tenantId: IDS.tenants.kopiSenja,
        startDate: formatIsoDateOffset(-353),
        endDate: formatIsoDateOffset(12), // Expiring within 15 days -> triggers EXPIRING_SOON
        totalValueIdr: 432_000_000,
        scheme: 'LUNAS',
        installmentCount: 1,
        dpPercentage: '0.00',
        utilitiesIncluded: true,
        status: 'ACTIVE',
        notes: 'Kontrak area komersial GKP Lantai 1 (L1_R01) lunas di muka. Segera jatuh tempo.',
        createdBy: IDS.users.internal,
      },
      {
        id: IDS.contracts.ctr003Dp,
        contractNumber: 'CTR/GKP-BDG/2026/003',
        tenantId: IDS.tenants.ciptaKarya,
        startDate: formatIsoDateOffset(-90),
        endDate: formatIsoDateOffset(275),
        totalValueIdr: 480_000_000,
        scheme: 'DP',
        installmentCount: 3,
        dpPercentage: '30.00',
        utilitiesIncluded: false,
        status: 'ACTIVE',
        notes: 'Studio GKP Lantai 3 (L3_R01 & L3_R02) dengan skema DP 30% dan 3 kali angsuran.',
        createdBy: IDS.users.admin,
      },
      {
        id: IDS.contracts.ctr004Draft,
        contractNumber: 'CTR/GKP-BDG/2026/004',
        tenantId: IDS.tenants.finansa,
        startDate: formatIsoDateOffset(15),
        endDate: formatIsoDateOffset(380),
        totalValueIdr: 264_000_000,
        scheme: 'TERMIN',
        installmentCount: 6,
        dpPercentage: '0.00',
        utilitiesIncluded: false,
        status: 'DRAFT',
        notes: 'Draft perjanjian sewa unit GKP-L3-R03 menunggu tanda tangan direksi.',
        createdBy: IDS.users.internal,
      },
    ]);

    // 6. Contract Asset Allocations (is_active_allocation = true ONLY for ACTIVE contracts)
    await tx.insert(contractAssets).values([
      {
        contractId: IDS.contracts.ctr001,
        assetId: l2R01Id,
        agreedPriceIdr: 240_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr001,
        assetId: l2R02Id,
        agreedPriceIdr: 240_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr001,
        assetId: l2R03Id,
        agreedPriceIdr: 240_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr002Expiring,
        assetId: l1R01Id,
        agreedPriceIdr: 432_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr003Dp,
        assetId: l3R01Id,
        agreedPriceIdr: 240_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr003Dp,
        assetId: l3R02Id,
        agreedPriceIdr: 240_000_000,
        isActiveAllocation: true,
      },
      {
        contractId: IDS.contracts.ctr004Draft,
        assetId: l3R03Id,
        agreedPriceIdr: 264_000_000,
        isActiveAllocation: false,
      },
    ]);

    // 7. Invoices & Invoice Items
    await tx.insert(invoices).values([
      {
        id: IDS.invoices.inv001,
        invoiceNumber: 'INV/GKP-BDG/2026/0001',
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
        invoiceNumber: 'INV/GKP-BDG/2026/0002',
        contractId: IDS.contracts.ctr001,
        tenantId: IDS.tenants.nusantara,
        installmentNo: 1,
        issueDate: formatIsoDateOffset(-180),
        dueDate: formatIsoDateOffset(-166),
        subtotalIdr: 180_000_000,
        taxIdr: 19_800_000,
        totalIdr: 199_800_000,
        paidIdr: 199_800_000,
        status: 'PAID',
      },
      {
        id: IDS.invoices.inv003,
        invoiceNumber: 'INV/GKP-BDG/2026/0003',
        contractId: IDS.contracts.ctr001,
        tenantId: IDS.tenants.nusantara,
        installmentNo: 2,
        issueDate: formatIsoDateOffset(-20),
        dueDate: formatIsoDateOffset(10),
        subtotalIdr: 180_000_000,
        taxIdr: 19_800_000,
        totalIdr: 199_800_000,
        paidIdr: 100_000_000,
        status: 'PARTIAL',
      },
      {
        id: IDS.invoices.inv004,
        invoiceNumber: 'INV/GKP-BDG/2026/0004',
        contractId: IDS.contracts.ctr003Dp,
        tenantId: IDS.tenants.ciptaKarya,
        installmentNo: 1,
        issueDate: formatIsoDateOffset(-90),
        dueDate: formatIsoDateOffset(-76),
        subtotalIdr: 144_000_000,
        taxIdr: 15_840_000,
        totalIdr: 159_840_000,
        paidIdr: 159_840_000,
        status: 'PAID',
      },
      {
        id: IDS.invoices.inv005,
        invoiceNumber: 'INV/GKP-BDG/2026/0005',
        contractId: IDS.contracts.ctr003Dp,
        tenantId: IDS.tenants.ciptaKarya,
        installmentNo: 2,
        issueDate: formatIsoDateOffset(-5),
        dueDate: formatIsoDateOffset(25),
        subtotalIdr: 112_000_000,
        taxIdr: 12_320_000,
        totalIdr: 124_320_000,
        paidIdr: 0,
        status: 'ISSUED',
      },
    ]);

    await tx.insert(invoiceItems).values([
      {
        invoiceId: IDS.invoices.inv001,
        description: 'Sewa Tahunan Unit Komersial GKP-L1-R01 (Lunas)',
        quantity: '1.00',
        unitPriceIdr: 432_000_000,
        amountIdr: 432_000_000,
      },
      {
        invoiceId: IDS.invoices.inv002,
        description: 'Sewa Suite GKP-L2-R01..R03 — Termin 1/4',
        quantity: '1.00',
        unitPriceIdr: 180_000_000,
        amountIdr: 180_000_000,
      },
      {
        invoiceId: IDS.invoices.inv003,
        description: 'Sewa Suite GKP-L2-R01..R03 — Termin 2/4',
        quantity: '1.00',
        unitPriceIdr: 180_000_000,
        amountIdr: 180_000_000,
      },
      {
        invoiceId: IDS.invoices.inv004,
        description: 'Uang Muka (DP 30%) Studio GKP-L3-R01 & R02',
        quantity: '1.00',
        unitPriceIdr: 144_000_000,
        amountIdr: 144_000_000,
      },
      {
        invoiceId: IDS.invoices.inv005,
        description: 'Angsuran Pelunasan 1/3 Studio GKP-L3-R01 & R02',
        quantity: '1.00',
        unitPriceIdr: 112_000_000,
        amountIdr: 112_000_000,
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
        amountIdr: 199_800_000,
        paymentDate: new Date(Date.now() - 172 * 86_400_000),
        paymentMethod: 'VA',
        referenceNo: 'MDR-VA-8890012445',
        recordedBy: IDS.users.internal,
        notes: 'Pembayaran Termin 1 PT Nusantara Teknologi Digital',
      },
      {
        id: IDS.payments.pay003,
        invoiceId: IDS.invoices.inv003,
        amountIdr: 100_000_000,
        paymentDate: new Date(Date.now() - 6 * 86_400_000),
        paymentMethod: 'BANK_TRANSFER',
        referenceNo: 'BNI-TRF-2026-441092',
        recordedBy: IDS.users.internal,
        notes: 'Pembayaran parsial Termin 2, sisa menunggu kliring pekan depan',
      },
      {
        id: IDS.payments.pay004,
        invoiceId: IDS.invoices.inv004,
        amountIdr: 159_840_000,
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
              npwp: '01.345.678.9-423.000',
              expansionPurpose: 'Ekspansi ruang tim engineering di GKP Lantai 2 Bandung',
            },
            'intiva-seed-app001-stage1',
          ),
          stage2: encryptStagePayload(
            {
              picName: 'Andi Wijaya',
              picEmail: 'andi.wijaya@nusantaratech.co.id',
              picPhone: '+62-811-2201-8840',
              picTitle: 'VP Engineering',
              desiredLeaseMonths: 12,
              preferredScheme: 'TERMIN',
              requestedMoveInDate: formatIsoDateOffset(30),
            },
            'intiva-seed-app001-stage2',
          ),
        },
        requestedAssetIds: [l2R04Id],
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
        assetId: l2R05Id,
        activityType: 'MAINTENANCE',
        description: 'Peremajaan ducting AC dan panel kelistrikan unit GKP-L2-R05.',
        performedBy: IDS.users.internal,
        metadata: { contractor: 'PT Teknik Mandiri Bandung', estimatedCompletionDays: 10 },
      },
      {
        assetId: IDS.assets.facHvac02,
        activityType: 'MAINTENANCE',
        description: 'Servis berkala AHU GKP Lantai 2: pembersihan koil evaporator dan kalibrasi damper.',
        performedBy: IDS.users.internal,
        metadata: { workOrderNo: 'WO-GKP-BDG-2026-041' },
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
        details: {
          contractNumber: 'CTR/GKP-BDG/2026/001',
          assetCodes: ['GKP-L2-R01', 'GKP-L2-R02', 'GKP-L2-R03'],
        },
      },
      {
        entityType: 'CONTRACT',
        entityId: IDS.contracts.ctr002Expiring,
        action: 'ACTIVATED',
        actorId: IDS.users.admin,
        details: { contractNumber: 'CTR/GKP-BDG/2026/002', assetCodes: ['GKP-L1-R01'] },
      },
      {
        entityType: 'APPLICATION',
        entityId: IDS.applications.app001,
        action: 'SUBMITTED',
        actorId: IDS.users.client,
        details: { requestedAssetCodes: ['GKP-L2-R04'], status: 'INQUIRY' },
      },
    ]);
  });

  const seededFloorSummary = parsedFloors
    .map((f) => `${f.spec.code}(${f.parsed ? f.parsed.detectedUnits.length : 0} units)`)
    .join(', ');

  // Upload a minimal valid PDF object to MinIO so presigned download works for seeded doc001
  const minimalPdf = Buffer.from(
    '%PDF-1.4\n1 0 obj<<>>endobj\n2 0 obj<< /Type /Catalog /Pages 3 0 R >>endobj\n3 0 obj<< /Type /Pages /Kids [4 0 R] /Count 1 >>endobj\n4 0 obj<< /Type /Page /Parent 3 0 R /MediaBox [0 0 300 144] >>endobj\ntrailer<< /Root 2 0 R >>\n%%EOF\n',
    'utf8',
  );
  await uploadObjectToMinio({
    storageKey: 'onboarding/80000000-0000-4000-8000-000000000001/nib-pt-nusantara.pdf',
    content: minimalPdf,
    contentType: 'application/pdf',
  });

  console.log('[db:seed] Seed completed deterministically:');
  console.log('  - Site: Kawasan Pusat PT INTI — Bandung (EPSG:4326 from KawasanPusat_PTINTI_77.shp)');
  console.log(
    `  - Buildings: ${buildingDefinitions.slice(0, shpFc.features.length).map((b) => b.code).join(', ')} (${shpFc.features.length} real PostGIS footprints)`,
  );
  console.log(`  - GKP Floors: ${seededFloorSummary}`);
  console.log(`  - Assets: ${spaceAssets.length} real SVG SPACE units + 3 FACILITY assets`);
  console.log('  - Contracts: 3 ACTIVE (incl. L1_R01 expiring in 12d -> EXPIRING_SOON) + 1 DRAFT');
}

seed()
  .catch((err) => {
    console.error('[db:seed] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
