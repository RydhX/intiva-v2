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

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

// ==========================================
// 7. 5-Stage Tenant Onboarding & Documents
// ==========================================
export const MAX_DOCUMENT_SIZE_BYTES = 10_485_760; // 10 MiB

export const createApplicationSchema = z.object({
  requestedAssetIds: z.array(uuidSchema).min(1, 'Select at least one asset'),
  currentStage: z.number().int().min(1).max(5).default(1),
  stageData: z.record(z.unknown()).default({}),
  consentAccepted: z.boolean().optional(),
});

export const uploadApplicationDocumentSchema = z.object({
  applicationId: uuidSchema,
  documentType: z.string().trim().min(2).max(64),
  originalFilename: z.string().trim().min(1).max(255),
  mimeType: allowedDocumentMimeTypeSchema,
  sizeBytes: z.number().int().min(1).max(MAX_DOCUMENT_SIZE_BYTES),
});

export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;
export type UploadApplicationDocumentInput = z.infer<typeof uploadApplicationDocumentSchema>;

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
