import { z } from 'zod';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  APPLICATION_STATUSES,
  ASSET_ACTIVITY_TYPES,
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  AUDIT_ENTITY_TYPES,
  CONTRACT_STATUSES,
  DOC_VERIFICATION_STATUSES,
  INVOICE_STATUSES,
  LEGAL_ENTITY_TYPES,
  LOCATION_TYPES,
  PAYMENT_METHODS,
  PAYMENT_SCHEMES,
  SPATIAL_STATUSES,
  USER_ROLES,
} from '../enums.js';

// ==========================================
// 1. Primitive & Enum Schemas
// ==========================================
export const uuidSchema = z.string().uuid();
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be an ISO date (YYYY-MM-DD)');
export const nonNegativeIdrSchema = z.coerce
  .number()
  .int('Amount must be an integer in IDR')
  .min(0, 'Amount cannot be negative');
export const positiveIdrSchema = z.coerce
  .number()
  .int('Amount must be an integer in IDR')
  .positive('Amount must be greater than zero');

export const userRoleSchema = z.enum(USER_ROLES);
export const locationTypeSchema = z.enum(LOCATION_TYPES);
export const assetCategorySchema = z.enum(ASSET_CATEGORIES);
export const assetStatusSchema = z.enum(ASSET_STATUSES);
export const spatialStatusSchema = z.enum(SPATIAL_STATUSES);
export const contractStatusSchema = z.enum(CONTRACT_STATUSES);
export const paymentSchemeSchema = z.enum(PAYMENT_SCHEMES);
export const invoiceStatusSchema = z.enum(INVOICE_STATUSES);
export const applicationStatusSchema = z.enum(APPLICATION_STATUSES);
export const docVerificationStatusSchema = z.enum(DOC_VERIFICATION_STATUSES);
export const legalEntityTypeSchema = z.enum(LEGAL_ENTITY_TYPES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export const assetActivityTypeSchema = z.enum(ASSET_ACTIVITY_TYPES);
export const auditEntityTypeSchema = z.enum(AUDIT_ENTITY_TYPES);
export const allowedDocumentMimeTypeSchema = z.enum(ALLOWED_DOCUMENT_MIME_TYPES);

// ==========================================
// 2. GeoJSON Geometry Schemas (WGS84 / SRID 4326)
// ==========================================
export const positionSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);

export const linearRingSchema = z
  .array(positionSchema)
  .min(4, 'A polygon ring requires at least 4 coordinate positions')
  .refine(
    (ring) => {
      const first = ring[0];
      const last = ring[ring.length - 1];
      return (
        first !== undefined &&
        last !== undefined &&
        first[0] === last[0] &&
        first[1] === last[1]
      );
    },
    { message: 'Polygon linear ring must be closed (first === last position)' },
  );

export const geoJsonPolygonSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z.array(linearRingSchema).min(1),
});

export const geoJsonMultiPolygonSchema = z.object({
  type: z.literal('MultiPolygon'),
  coordinates: z.array(z.array(linearRingSchema).min(1)).min(1),
});

export type GeoJsonPolygon = z.infer<typeof geoJsonPolygonSchema>;
export type GeoJsonMultiPolygon = z.infer<typeof geoJsonMultiPolygonSchema>;

// ==========================================
// 3. Auth & Users
// ==========================================
export const loginInputSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8),
});

export const createUserSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  fullName: z.string().trim().min(2).max(120),
  role: userRoleSchema.default('internal'),
  tenantId: uuidSchema.nullable().optional(),
});

export const authUserSchema = z.object({
  id: uuidSchema,
  email: z.string().email(),
  fullName: z.string(),
  role: userRoleSchema,
  isSuspended: z.boolean(),
  tenantId: uuidSchema.nullable(),
});

export type LoginInput = z.infer<typeof loginInputSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type AuthUser = z.infer<typeof authUserSchema>;

// ==========================================
// 4. Locations & Polymorphic Assets
// ==========================================
export const createLocationSchema = z.object({
  parentId: uuidSchema.nullable().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[A-Z0-9_-]+$/, 'Code must be uppercase alphanumeric with - or _'),
  name: z.string().trim().min(2).max(160),
  type: locationTypeSchema,
  levelOrder: z.number().int().default(0),
  address: z.string().trim().max(500).nullable().optional(),
  svgSourceUrl: z.string().url().nullable().optional(),
  geom: geoJsonMultiPolygonSchema.nullable().optional(),
  metadata: z.record(z.unknown()).default({}),
  isActive: z.boolean().default(true),
});

export const spaceSpecsSchema = z
  .object({
    ceilingHeightM: z.coerce.number().positive().optional(),
    powerCapacityKva: z.coerce.number().positive().optional(),
    acZone: z.string().trim().max(64).optional(),
    fiberReady: z.boolean().optional(),
    waterDrainage: z.boolean().optional(),
    frontage: z.string().trim().max(160).optional(),
    meetingRoomBuiltIn: z.boolean().optional(),
    naturalLight: z.string().trim().max(120).optional(),
    maintenanceReason: z.string().trim().max(300).optional(),
    retiredReason: z.string().trim().max(300).optional(),
  })
  .passthrough();

export const facilitySpecsSchema = z
  .object({
    manufacturer: z.string().trim().max(120).optional(),
    model: z.string().trim().max(120).optional(),
    serialNumber: z.string().trim().max(120).optional(),
    coolingCapacityTr: z.coerce.number().positive().optional(),
    ratedPowerKva: z.coerce.number().positive().optional(),
    airflowCfm: z.coerce.number().positive().optional(),
    maintenanceIntervalDays: z.coerce.number().int().positive().optional(),
    servedFloor: z.string().trim().max(64).optional(),
    lastLoadTestDate: z.string().trim().max(32).optional(),
    scheduledServiceNotes: z.string().trim().max(500).optional(),
  })
  .passthrough();

export const equipmentSpecsSchema = z
  .object({
    manufacturer: z.string().trim().max(120).optional(),
    model: z.string().trim().max(120).optional(),
    serialNumber: z.string().trim().max(120).optional(),
    assetTag: z.string().trim().max(64).optional(),
    warrantyExpiry: z.string().trim().max(32).optional(),
    condition: z.string().trim().max(64).optional(),
  })
  .passthrough();

export const assetSpecsSchema = z.record(z.unknown());

export const createAssetSchema = z.object({
  locationId: uuidSchema,
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Z0-9_-]+$/, 'Code must be uppercase alphanumeric with - or _'),
  name: z.string().trim().min(2).max(160),
  category: assetCategorySchema.default('SPACE'),
  subType: z.string().trim().max(64).nullable().optional(),
  status: assetStatusSchema.default('AVAILABLE'),
  areaSqm: z.coerce.number().positive().max(1_000_000).nullable().optional(),
  basePriceIdr: nonNegativeIdrSchema.default(0),
  svgPolygonId: z.string().trim().max(128).nullable().optional(),
  geom: geoJsonPolygonSchema.nullable().optional(),
  specs: assetSpecsSchema.default({}),
});

export const updateAssetSchema = z.object({
  locationId: uuidSchema.optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Z0-9_-]+$/, 'Code must be uppercase alphanumeric with - or _')
    .optional(),
  name: z.string().trim().min(2).max(160).optional(),
  category: assetCategorySchema.optional(),
  subType: z.string().trim().max(64).nullable().optional(),
  status: assetStatusSchema.optional(),
  areaSqm: z.coerce.number().positive().max(1_000_000).nullable().optional(),
  basePriceIdr: nonNegativeIdrSchema.optional(),
  svgPolygonId: z.string().trim().max(128).nullable().optional(),
  geom: geoJsonPolygonSchema.nullable().optional(),
  specs: assetSpecsSchema.optional(),
  activityNote: z.string().trim().max(500).optional(),
});

export const createAssetActivitySchema = z.object({
  assetId: uuidSchema,
  activityType: assetActivityTypeSchema,
  description: z.string().trim().min(3).max(2000),
  metadata: z.record(z.unknown()).default({}),
});

export const createAssetActivityBodySchema = createAssetActivitySchema.omit({
  assetId: true,
});

export const assetListQuerySchema = z.object({
  buildingId: uuidSchema.optional(),
  floorId: uuidSchema.optional(),
  locationId: uuidSchema.optional(),
  category: assetCategorySchema.optional(),
  status: spatialStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(100),
});

// Spatial Georeferencing & Map DTOs
export const geoBboxSchema = z
  .tuple([
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
  ])
  .refine(([minLng, minLat, maxLng, maxLat]) => maxLng > minLng && maxLat > minLat, {
    message: 'Bounding box must satisfy maxLng > minLng and maxLat > minLat',
  });

export const svgAnchorPointSchema = z.object({
  svg_x: z.number(),
  svg_y: z.number(),
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
});

export const occupancyStatsSchema = z.object({
  totalUnits: z.number().int().nonnegative(),
  availableUnits: z.number().int().nonnegative(),
  occupiedUnits: z.number().int().nonnegative(),
  expiringSoonUnits: z.number().int().nonnegative(),
  maintenanceUnits: z.number().int().nonnegative(),
  retiredUnits: z.number().int().nonnegative(),
  occupancyRate: z.number().min(0).max(100),
  totalAreaSqm: z.number().nonnegative(),
  occupiedAreaSqm: z.number().nonnegative(),
});

export type GeoBbox = z.infer<typeof geoBboxSchema>;
export type SvgAnchorPoint = z.infer<typeof svgAnchorPointSchema>;
export type OccupancyStats = z.infer<typeof occupancyStatsSchema>;

export interface LocationTreeNode {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  type: 'SITE' | 'BUILDING' | 'FLOOR' | 'ZONE';
  levelOrder: number;
  address: string | null;
  svgSourceUrl: string | null;
  geom: GeoJsonMultiPolygon | null;
  bbox: GeoBbox | null;
  metadata: Record<string, unknown>;
  isActive: boolean;
  stats: OccupancyStats;
  children: LocationTreeNode[];
}

export interface FloorFeatureProperties {
  id: string;
  locationId: string;
  code: string;
  name: string;
  category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
  subType: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
  displayStatus: 'AVAILABLE' | 'OCCUPIED' | 'EXPIRING_SOON' | 'MAINTENANCE' | 'RETIRED' | 'INACTIVE';
  areaSqm: number | null;
  basePriceIdr: number;
  svgPolygonId: string | null;
  specs: Record<string, unknown>;
  tenantId: string | null;
  tenantName: string | null;
  contractId: string | null;
  contractNumber: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  daysUntilExpiry: number | null;
}

export interface FloorGeoJsonFeature {
  type: 'Feature';
  id: string;
  geometry: GeoJsonPolygon;
  properties: FloorFeatureProperties;
}

export interface FloorGeoJsonResponse {
  type: 'FeatureCollection';
  floor: {
    id: string;
    code: string;
    name: string;
    levelOrder: number;
    buildingId: string | null;
    buildingCode: string | null;
    buildingName: string | null;
    svgSourceUrl: string | null;
    bbox: GeoBbox | null;
    geom: GeoJsonMultiPolygon | null;
    stats: OccupancyStats;
  };
  features: FloorGeoJsonFeature[];
}

export interface AssetListItem {
  id: string;
  locationId: string;
  locationCode: string;
  locationName: string;
  locationType: 'SITE' | 'BUILDING' | 'FLOOR' | 'ZONE';
  buildingId: string | null;
  buildingCode: string | null;
  buildingName: string | null;
  code: string;
  name: string;
  category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
  subType: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
  displayStatus: 'AVAILABLE' | 'OCCUPIED' | 'EXPIRING_SOON' | 'MAINTENANCE' | 'RETIRED' | 'INACTIVE';
  areaSqm: number | null;
  basePriceIdr: number;
  svgPolygonId: string | null;
  hasGeometry: boolean;
  specs: Record<string, unknown>;
  tenantName: string | null;
  contractNumber: string | null;
  contractEndDate: string | null;
  daysUntilExpiry: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssetActivityItem {
  id: string;
  assetId: string;
  activityType: string;
  description: string;
  performedBy: string | null;
  performedByName: string | null;
  performedAt: string;
  metadata: Record<string, unknown>;
}

export interface AssetDetailResponse extends AssetListItem {
  geom: GeoJsonPolygon | null;
  bbox: GeoBbox | null;
  activeContract: {
    contractId: string;
    contractNumber: string;
    tenantId: string;
    tenantName: string;
    picName: string | null;
    picPhone: string | null;
    startDate: string;
    endDate: string;
    daysUntilExpiry: number;
    agreedPriceIdr: number;
    scheme: string;
  } | null;
  activities: AssetActivityItem[];
}

export interface SvgViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
  raw: string;
}

export interface FloorplanAssetItem {
  id: string;
  locationId: string;
  code: string;
  name: string;
  category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
  subType: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
  displayStatus: 'AVAILABLE' | 'OCCUPIED' | 'EXPIRING_SOON' | 'MAINTENANCE' | 'RETIRED' | 'INACTIVE';
  areaSqm: number | null;
  basePriceIdr: number;
  svgPolygonId: string | null;
  specs: Record<string, unknown>;
  tenantId: string | null;
  tenantName: string | null;
  contractId: string | null;
  contractNumber: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  daysUntilExpiry: number | null;
}

export interface FloorplanResponse {
  floor: {
    id: string;
    code: string;
    name: string;
    levelOrder: number;
    buildingId: string | null;
    buildingCode: string | null;
    buildingName: string | null;
    svgSourceUrl: string | null;
    viewBox: SvgViewBox | null;
    stats: OccupancyStats;
  };
  svgContent: string | null;
  assets: FloorplanAssetItem[];
}

export interface SvgImportResponse {
  floorId: string;
  floorCode: string;
  svgSourceUrl: string;
  storageKey: string;
  viewBox: SvgViewBox;
  importedCount: number;
  createdCount: number;
  updatedCount: number;
  removedCount: number;
  totalAreaSqm: number;
  assets: Array<{
    id: string;
    code: string;
    name: string;
    svgPolygonId: string;
    areaSqm: number | null;
    relativeAreaRatio: number;
    action: 'created' | 'updated';
  }>;
}

export type CreateLocationInput = z.infer<typeof createLocationSchema>;
export type CreateAssetInput = z.infer<typeof createAssetSchema>;
export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;
export type CreateAssetActivityInput = z.infer<typeof createAssetActivitySchema>;
export type CreateAssetActivityBody = z.infer<typeof createAssetActivityBodySchema>;
export type AssetListQuery = z.infer<typeof assetListQuerySchema>;

// ==========================================
// 5. Tenants & Contracts (Strict LUNAS / TERMIN / DP Rules)
// ==========================================
export const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(200),
  legalEntityType: legalEntityTypeSchema.nullable().optional(),
  picName: z.string().trim().min(2).max(120),
  picEmail: z.string().trim().email(),
  picPhone: z.string().trim().min(8).max(30),
  npwp: z.string().trim().max(32).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
});

export const contractAssetAllocationSchema = z.object({
  assetId: uuidSchema,
  agreedPriceIdr: nonNegativeIdrSchema,
});

const contractBaseSchema = z.object({
  contractNumber: z.string().trim().min(3).max(64),
  tenantId: uuidSchema,
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  totalValueIdr: nonNegativeIdrSchema,
  scheme: paymentSchemeSchema,
  installmentCount: z.coerce.number().int().min(1).max(24),
  dpPercentage: z.coerce.number().min(0).max(100).default(0),
  utilitiesIncluded: z.boolean().default(false),
  status: contractStatusSchema.default('DRAFT'),
  notes: z.string().trim().max(2000).nullable().optional(),
  assets: z.array(contractAssetAllocationSchema).min(1, 'At least one asset must be allocated'),
});

/**
 * Mirrors PostgreSQL `chk_contract_dates` and `chk_payment_scheme_rules` exactly:
 * - endDate >= startDate
 * - LUNAS:  installmentCount === 1 && dpPercentage === 0
 * - TERMIN: installmentCount between 2..24 && dpPercentage === 0
 * - DP:     installmentCount between 1..24 && dpPercentage > 0 && dpPercentage < 100
 */
export const createContractSchema = contractBaseSchema.superRefine((data, ctx) => {
  if (data.endDate < data.startDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endDate'],
      message: 'Contract end date must be on or after start date',
    });
  }

  if (data.scheme === 'LUNAS') {
    if (data.installmentCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['installmentCount'],
        message: 'LUNAS scheme requires installmentCount to be exactly 1',
      });
    }
    if (data.dpPercentage !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dpPercentage'],
        message: 'LUNAS scheme requires dpPercentage to be 0',
      });
    }
  } else if (data.scheme === 'TERMIN') {
    if (data.installmentCount < 2 || data.installmentCount > 24) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['installmentCount'],
        message: 'TERMIN scheme requires installmentCount between 2 and 24',
      });
    }
    if (data.dpPercentage !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dpPercentage'],
        message: 'TERMIN scheme requires dpPercentage to be 0',
      });
    }
  } else if (data.scheme === 'DP') {
    if (data.installmentCount < 1 || data.installmentCount > 24) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['installmentCount'],
        message: 'DP scheme requires installmentCount between 1 and 24',
      });
    }
    if (data.dpPercentage <= 0 || data.dpPercentage >= 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dpPercentage'],
        message: 'DP scheme requires dpPercentage strictly between 0 and 100',
      });
    }
  }
});

export type CreateTenantInput = z.infer<typeof createTenantSchema>;
export type CreateContractInput = z.infer<typeof createContractSchema>;

export const updateTenantSchema = createTenantSchema.partial();
export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;

export const tenantListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  legalEntityType: legalEntityTypeSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type TenantListQuery = z.infer<typeof tenantListQuerySchema>;

export interface TenantListItem {
  id: string;
  name: string;
  legalEntityType: string | null;
  picName: string;
  picEmail: string;
  picPhone: string;
  npwp: string | null;
  address: string | null;
  activeContractCount: number;
  totalContractCount: number;
  leasedAssetCount: number;
  totalLeasedAreaSqm: number;
  totalActiveContractValueIdr: number;
  createdAt: string;
  updatedAt: string;
}

export interface TenantLeasedAssetItem {
  assetId: string;
  code: string;
  name: string;
  category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
  subType: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
  areaSqm: number | null;
  locationCode: string;
  locationName: string;
  buildingCode: string | null;
  buildingName: string | null;
  contractId: string;
  contractNumber: string;
  contractEndDate: string;
  agreedPriceIdr: number;
}

export interface TenantContractSummary {
  id: string;
  contractNumber: string;
  startDate: string;
  endDate: string;
  daysUntilExpiry: number;
  isExpiringSoon: boolean;
  totalValueIdr: number;
  scheme: 'LUNAS' | 'TERMIN' | 'DP';
  installmentCount: number;
  dpPercentage: number;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED';
  assetCount: number;
  totalAreaSqm: number;
  assetCodes: string[];
}

export interface TenantDetailResponse extends TenantListItem {
  contracts: TenantContractSummary[];
  leasedAssets: TenantLeasedAssetItem[];
}

export const updateContractSchema = z.object({
  contractNumber: z.string().trim().min(3).max(64).optional(),
  tenantId: uuidSchema.optional(),
  startDate: isoDateSchema.optional(),
  endDate: isoDateSchema.optional(),
  totalValueIdr: nonNegativeIdrSchema.optional(),
  scheme: paymentSchemeSchema.optional(),
  installmentCount: z.coerce.number().int().min(1).max(24).optional(),
  dpPercentage: z.coerce.number().min(0).max(100).optional(),
  utilitiesIncluded: z.boolean().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  assets: z
    .array(contractAssetAllocationSchema)
    .min(1, 'At least one asset must be allocated')
    .optional(),
});
export type UpdateContractInput = z.infer<typeof updateContractSchema>;

export const CONTRACT_FILTER_STATUSES = [
  'DRAFT',
  'ACTIVE',
  'EXPIRING_SOON',
  'COMPLETED',
  'TERMINATED',
] as const;
export type ContractFilterStatus = (typeof CONTRACT_FILTER_STATUSES)[number];

export const contractListQuerySchema = z.object({
  status: z.enum(CONTRACT_FILTER_STATUSES).optional(),
  tenantId: uuidSchema.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type ContractListQuery = z.infer<typeof contractListQuerySchema>;

export const terminateContractSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
  complete: z.boolean().default(false),
});
export type TerminateContractInput = z.infer<typeof terminateContractSchema>;

export interface ContractAssetItem {
  assetId: string;
  code: string;
  name: string;
  category: 'SPACE' | 'FACILITY' | 'EQUIPMENT';
  subType: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
  areaSqm: number | null;
  locationId: string;
  locationCode: string;
  locationName: string;
  buildingCode: string | null;
  buildingName: string | null;
  agreedPriceIdr: number;
  isActiveAllocation: boolean;
}

export interface ContractInvoiceSummary {
  id: string;
  invoiceNumber: string;
  installmentNo: number;
  issueDate: string;
  dueDate: string;
  totalIdr: number;
  paidIdr: number;
  remainingIdr: number;
  status: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
  effectiveStatus: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
}

export interface ContractListItem {
  id: string;
  contractNumber: string;
  tenantId: string;
  tenantName: string;
  legalEntityType: string | null;
  startDate: string;
  endDate: string;
  daysUntilExpiry: number;
  isExpiringSoon: boolean;
  totalValueIdr: number;
  scheme: 'LUNAS' | 'TERMIN' | 'DP';
  installmentCount: number;
  dpPercentage: number;
  utilitiesIncluded: boolean;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED';
  notes: string | null;
  assetCount: number;
  totalAreaSqm: number;
  assetCodes: string[];
  invoicedTotalIdr: number;
  paidTotalIdr: number;
  createdAt: string;
  updatedAt: string;
}

export interface ContractDetailResponse extends ContractListItem {
  tenant: {
    id: string;
    name: string;
    legalEntityType: string | null;
    picName: string;
    picEmail: string;
    picPhone: string;
    npwp: string | null;
    address: string | null;
  };
  assets: ContractAssetItem[];
  invoices: ContractInvoiceSummary[];
}

// ==========================================
// 6. Billing: Invoices & Payments
// ==========================================
export const invoiceItemInputSchema = z.object({
  description: z.string().trim().min(2).max(300),
  quantity: z.coerce.number().positive().default(1),
  unitPriceIdr: nonNegativeIdrSchema,
  amountIdr: nonNegativeIdrSchema,
});

export const createInvoiceSchema = z.object({
  invoiceNumber: z.string().trim().min(3).max(64),
  contractId: uuidSchema,
  tenantId: uuidSchema,
  installmentNo: z.coerce.number().int().min(1).default(1),
  issueDate: isoDateSchema,
  dueDate: isoDateSchema,
  subtotalIdr: nonNegativeIdrSchema,
  taxIdr: nonNegativeIdrSchema.default(0),
  totalIdr: nonNegativeIdrSchema,
  status: invoiceStatusSchema.default('ISSUED'),
  items: z.array(invoiceItemInputSchema).min(1),
});

export const recordPaymentSchema = z.object({
  invoiceId: uuidSchema,
  amountIdr: positiveIdrSchema,
  paymentDate: z.string().datetime().optional(),
  paymentMethod: paymentMethodSchema,
  referenceNo: z.string().trim().max(120).nullable().optional(),
  receiptUrl: z.string().url().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const recordPaymentBodySchema = recordPaymentSchema.omit({ invoiceId: true });

export const invoiceListQuerySchema = z.object({
  status: invoiceStatusSchema.optional(),
  contractId: uuidSchema.optional(),
  tenantId: uuidSchema.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type RecordPaymentBody = z.infer<typeof recordPaymentBodySchema>;
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;

export interface InvoiceItemDto {
  id: string;
  invoiceId: string;
  description: string;
  quantity: number;
  unitPriceIdr: number;
  amountIdr: number;
}

export interface PaymentDto {
  id: string;
  invoiceId: string;
  amountIdr: number;
  paymentDate: string;
  paymentMethod: string;
  referenceNo: string | null;
  receiptUrl: string | null;
  recordedBy: string | null;
  recordedByName: string | null;
  notes: string | null;
  createdAt: string;
}

export interface InvoiceListItem {
  id: string;
  invoiceNumber: string;
  contractId: string;
  contractNumber: string;
  tenantId: string;
  tenantName: string;
  installmentNo: number;
  issueDate: string;
  dueDate: string;
  subtotalIdr: number;
  taxIdr: number;
  totalIdr: number;
  paidIdr: number;
  remainingIdr: number;
  status: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
  effectiveStatus: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'VOID';
  isOverdue: boolean;
  daysOverdue: number;
  itemCount: number;
  paymentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceDetailResponse extends InvoiceListItem {
  tenant: {
    id: string;
    name: string;
    legalEntityType: string | null;
    picName: string;
    picEmail: string;
    picPhone: string;
    npwp: string | null;
    address: string | null;
  };
  contract: {
    id: string;
    contractNumber: string;
    startDate: string;
    endDate: string;
    scheme: 'LUNAS' | 'TERMIN' | 'DP';
    status: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED';
  };
  items: InvoiceItemDto[];
  payments: PaymentDto[];
}

// ==========================================
// 6b. Executive Dashboard Overview DTO
// ==========================================
export interface DashboardFloorBreakdown {
  floorId: string;
  floorCode: string;
  floorName: string;
  levelOrder: number;
  buildingId: string;
  buildingCode: string;
  buildingName: string;
  totalSpaces: number;
  occupiedSpaces: number;
  availableSpaces: number;
  expiringSoonSpaces: number;
  maintenanceSpaces: number;
  occupancyRate: number;
  totalAreaSqm: number;
  occupiedAreaSqm: number;
  availableAreaSqm: number;
}

export interface DashboardBuildingBreakdown {
  buildingId: string;
  buildingCode: string;
  buildingName: string;
  totalSpaces: number;
  occupiedSpaces: number;
  availableSpaces: number;
  expiringSoonSpaces: number;
  maintenanceSpaces: number;
  occupancyRate: number;
  totalAreaSqm: number;
  occupiedAreaSqm: number;
  availableAreaSqm: number;
  floors: DashboardFloorBreakdown[];
}

export interface DashboardBillingBucket {
  status: 'PAID' | 'PARTIAL' | 'ISSUED' | 'OVERDUE' | 'DRAFT' | 'VOID';
  count: number;
  totalIdr: number;
  paidIdr: number;
  outstandingIdr: number;
}

export interface DashboardExpiringContract {
  id: string;
  contractNumber: string;
  tenantId: string;
  tenantName: string;
  endDate: string;
  daysUntilExpiry: number;
  totalValueIdr: number;
  assetCodes: string[];
  totalAreaSqm: number;
}

export interface DashboardAuditLogItem {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface DashboardOverviewResponse {
  generatedAt: string;
  portfolio: {
    totalSpaces: number;
    occupiedSpaces: number;
    availableSpaces: number;
    expiringSoonSpaces: number;
    maintenanceSpaces: number;
    retiredSpaces: number;
    occupancyRate: number;
    totalAreaSqm: number;
    occupiedAreaSqm: number;
    availableAreaSqm: number;
  };
  buildings: DashboardBuildingBreakdown[];
  commercial: {
    activeContractCount: number;
    draftContractCount: number;
    expiringSoonCount: number;
    totalTenants: number;
    activeContractValueIdr: number;
    totalInvoicedIdr: number;
    totalCollectedIdr: number;
    totalOutstandingIdr: number;
    collectionRatePercent: number;
    overdueInvoiceCount: number;
    overdueAmountIdr: number;
    billingByStatus: DashboardBillingBucket[];
  };
  expiringContracts: DashboardExpiringContract[];
  recentAuditLogs: DashboardAuditLogItem[];
}

// ==========================================
// 7. 5-Stage Tenant Onboarding & Documents
// ==========================================
export const MAX_DOCUMENT_SIZE_BYTES = 10_485_760; // 10 MiB

export const stage1CompanyProfileSchema = z
  .object({
    companyName: z.string().trim().min(2, 'Company name is required').max(200),
    legalEntityType: legalEntityTypeSchema,
    businessSector: z.string().trim().max(160).optional(),
    npwp: z.string().trim().max(32).optional(),
    address: z.string().trim().max(500).optional(),
    expansionPurpose: z.string().trim().max(1000).optional(),
  })
  .passthrough();

export const stage2PicLegalSchema = z
  .object({
    picName: z.string().trim().min(2, 'PIC name is required').max(120).optional(),
    picEmail: z.string().trim().email('Valid PIC email is required').optional(),
    picPhone: z.string().trim().min(8, 'PIC phone must be at least 8 characters').max(30).optional(),
    picTitle: z.string().trim().max(120).optional(),
    desiredLeaseMonths: z.coerce.number().int().min(1).max(60).optional(),
    preferredScheme: paymentSchemeSchema.optional(),
    requestedMoveInDate: isoDateSchema.optional(),
  })
  .passthrough();

export const stage3SpaceSelectionSchema = z
  .object({
    notes: z.string().trim().max(1000).optional(),
    preferredFloor: z.string().trim().max(64).optional(),
  })
  .passthrough();

export const stage4DocumentsSchema = z
  .object({
    notes: z.string().trim().max(1000).optional(),
  })
  .passthrough();

export const stage5ReviewConsentSchema = z
  .object({
    consentAccepted: z.boolean().optional(),
    additionalNotes: z.string().trim().max(1000).optional(),
  })
  .passthrough();

export const createApplicationSchema = z.object({
  requestedAssetIds: z.array(uuidSchema).default([]),
  currentStage: z.number().int().min(1).max(5).default(1),
  stageData: z.record(z.unknown()).default({}),
  tenantId: uuidSchema.nullable().optional(),
  consentAccepted: z.boolean().optional(),
});

export const updateApplicationStageSchema = z.object({
  stage: z.coerce.number().int().min(1).max(5),
  data: z.record(z.unknown()).default({}),
  requestedAssetIds: z.array(uuidSchema).optional(),
  consentAccepted: z.boolean().optional(),
});

export const submitApplicationSchema = z.object({
  consentAccepted: z.boolean().optional(),
  additionalNotes: z.string().trim().max(1000).optional(),
});

export const reviewApplicationSchema = z.object({
  status: z.enum(['REJECTED', 'CANCELLED', 'PAUSED']),
  reviewNotes: z.string().trim().min(3, 'Review notes are required (min 3 chars)').max(2000),
});

export const prepareContractFromApplicationSchema = z.object({
  contractNumber: z.string().trim().min(3).max(64).optional(),
  startDate: isoDateSchema.optional(),
  endDate: isoDateSchema.optional(),
  totalValueIdr: nonNegativeIdrSchema.optional(),
  scheme: paymentSchemeSchema.optional(),
  installmentCount: z.coerce.number().int().min(1).max(24).optional(),
  dpPercentage: z.coerce.number().min(0).max(100).optional(),
  utilitiesIncluded: z.boolean().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  assetPrices: z.record(uuidSchema, nonNegativeIdrSchema).optional(),
});

export const applicationListQuerySchema = z.object({
  status: applicationStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export const presignDocumentUploadSchema = z.object({
  documentType: z.string().trim().min(2).max(64),
  originalFilename: z.string().trim().min(1).max(255),
  mimeType: allowedDocumentMimeTypeSchema,
  sizeBytes: z.coerce.number().int().min(1).max(MAX_DOCUMENT_SIZE_BYTES),
});

export const uploadApplicationDocumentSchema = z.object({
  applicationId: uuidSchema,
  documentType: z.string().trim().min(2).max(64),
  storageKey: z.string().trim().min(3).max(500).optional(),
  originalFilename: z.string().trim().min(1).max(255),
  mimeType: allowedDocumentMimeTypeSchema,
  sizeBytes: z.coerce.number().int().min(1).max(MAX_DOCUMENT_SIZE_BYTES),
});

export const registerApplicationDocumentBodySchema = z.object({
  documentType: z.string().trim().min(2).max(64),
  storageKey: z.string().trim().min(3).max(500),
  originalFilename: z.string().trim().min(1).max(255),
  mimeType: allowedDocumentMimeTypeSchema,
  sizeBytes: z.coerce.number().int().min(1).max(MAX_DOCUMENT_SIZE_BYTES),
});

export const verifyApplicationDocumentSchema = z.object({
  verificationStatus: z.enum(['VALID', 'REVISION_REQUIRED']),
  reviewerNotes: z.string().trim().max(1000).nullable().optional(),
});

export const updateOnboardingSettingsSchema = z.object({
  requiredDocuments: z.record(z.string(), z.array(z.string().trim().min(1))).optional(),
  uploadLimits: z
    .object({
      maxFileSizeBytes: z.coerce.number().int().min(1024).max(MAX_DOCUMENT_SIZE_BYTES),
      maxUploadsPerHour: z.coerce.number().int().min(1).max(500),
      allowedMimeTypes: z.array(allowedDocumentMimeTypeSchema).min(1),
    })
    .optional(),
});

export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;
export type UpdateApplicationStageInput = z.infer<typeof updateApplicationStageSchema>;
export type SubmitApplicationInput = z.infer<typeof submitApplicationSchema>;
export type ReviewApplicationInput = z.infer<typeof reviewApplicationSchema>;
export type PrepareContractFromApplicationInput = z.infer<
  typeof prepareContractFromApplicationSchema
>;
export type ApplicationListQuery = z.infer<typeof applicationListQuerySchema>;
export type PresignDocumentUploadInput = z.infer<typeof presignDocumentUploadSchema>;
export type UploadApplicationDocumentInput = z.infer<typeof uploadApplicationDocumentSchema>;
export type RegisterApplicationDocumentBody = z.infer<
  typeof registerApplicationDocumentBodySchema
>;
export type VerifyApplicationDocumentInput = z.infer<typeof verifyApplicationDocumentSchema>;
export type UpdateOnboardingSettingsInput = z.infer<typeof updateOnboardingSettingsSchema>;

export interface ApplicationStageData {
  stage1?: Record<string, unknown>;
  stage2?: Record<string, unknown>;
  stage3?: Record<string, unknown>;
  stage4?: Record<string, unknown>;
  stage5?: Record<string, unknown>;
}

export interface ApplicationRequestedAssetItem {
  id: string;
  code: string;
  name: string;
  subType: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
  areaSqm: number | null;
  basePriceIdr: number;
  locationCode: string;
  locationName: string;
  buildingCode: string | null;
  buildingName: string | null;
}

export interface ApplicationDocumentDto {
  id: string;
  applicationId: string;
  documentType: string;
  storageKey: string;
  originalFilename: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png';
  sizeBytes: number;
  verificationStatus: 'PENDING' | 'VALID' | 'REVISION_REQUIRED';
  reviewerNotes: string | null;
  uploadedBy: string;
  uploadedByName: string | null;
  reviewedBy: string | null;
  reviewedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationListItem {
  id: string;
  tenantId: string | null;
  tenantName: string | null;
  contractId: string | null;
  contractNumber: string | null;
  contractStatus: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED' | null;
  status:
    | 'DRAFT'
    | 'INQUIRY'
    | 'CONTRACT_PENDING_SIGNATURE'
    | 'ACTIVE'
    | 'REJECTED'
    | 'CANCELLED'
    | 'PAUSED';
  currentStage: number;
  companyName: string | null;
  legalEntityType: string | null;
  picName: string | null;
  picEmail: string | null;
  requestedAssetIds: string[];
  requestedAssetCodes: string[];
  documentCount: number;
  validDocumentCount: number;
  pendingDocumentCount: number;
  revisionDocumentCount: number;
  consentAcceptedAt: string | null;
  submittedAt: string | null;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewNotes: string | null;
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationDetailResponse extends ApplicationListItem {
  stageData: ApplicationStageData;
  requestedAssets: ApplicationRequestedAssetItem[];
  documents: ApplicationDocumentDto[];
}

export interface OnboardingSettingsDto {
  requiredDocuments: Record<string, string[]>;
  uploadLimits: {
    maxFileSizeBytes: number;
    maxUploadsPerHour: number;
    allowedMimeTypes: ('application/pdf' | 'image/jpeg' | 'image/png')[];
  };
}

// ==========================================
// 7b. Admin Accounts, Audit Logs & Notifications
// ==========================================
export const updateAccountStatusSchema = z.object({
  isSuspended: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const accountListQuerySchema = z.object({
  role: userRoleSchema.optional(),
  isSuspended: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export const auditLogListQuerySchema = z.object({
  entityType: z.string().trim().max(64).optional(),
  action: z.string().trim().max(64).optional(),
  actorId: uuidSchema.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type UpdateAccountStatusInput = z.infer<typeof updateAccountStatusSchema>;
export type AccountListQuery = z.infer<typeof accountListQuerySchema>;
export type AuditLogListQuery = z.infer<typeof auditLogListQuerySchema>;

export interface AccountItem {
  id: string;
  email: string;
  fullName: string;
  role: 'admin' | 'internal' | 'client';
  isSuspended: boolean;
  tenantId: string | null;
  tenantName: string | null;
  activeSessionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogItem {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export type NotificationCategory =
  | 'INQUIRY_REVIEW'
  | 'CONTRACT_PENDING_SIGNATURE'
  | 'CONTRACT_EXPIRING_SOON'
  | 'INVOICE_OVERDUE';

export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  severity: 'info' | 'warning' | 'danger';
  title: string;
  description: string;
  href: string;
  entityId: string;
  timestamp: string;
  meta?: Record<string, unknown>;
}

export interface NotificationsResponse {
  unreadCount: number;
  counts: {
    inquiryReview: number;
    contractPendingSignature: number;
    contractExpiringSoon: number;
    invoiceOverdue: number;
  };
  items: NotificationItem[];
}

// ==========================================
// 8. Standard API Error & Health DTOs
// ==========================================
export const apiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string().optional(),
  }),
});

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
  database: z.object({
    connected: z.boolean(),
    latencyMs: z.number().nullable(),
    postgisVersion: z.string().nullable(),
  }),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
