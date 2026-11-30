import {
  APPLICATION_STATUSES,
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  CONTRACT_STATUSES,
  DOC_VERIFICATION_STATUSES,
  INVOICE_STATUSES,
  LOCATION_TYPES,
  PAYMENT_SCHEMES,
  USER_ROLES,
} from '@intiva/shared';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { postgisMultiPolygon, postgisPolygon } from './postgis.js';

// ==========================================
// 1. NATIVE ENUMS (Single Source of Truth)
// ==========================================
export const userRoleEnum = pgEnum('user_role', USER_ROLES);
export const locationTypeEnum = pgEnum('location_type', LOCATION_TYPES);
export const assetCategoryEnum = pgEnum('asset_category', ASSET_CATEGORIES);
export const assetStatusEnum = pgEnum('asset_status', ASSET_STATUSES);
export const contractStatusEnum = pgEnum('contract_status', CONTRACT_STATUSES);
export const paymentSchemeEnum = pgEnum('payment_scheme', PAYMENT_SCHEMES);
export const invoiceStatusEnum = pgEnum('invoice_status', INVOICE_STATUSES);
export const applicationStatusEnum = pgEnum('application_status', APPLICATION_STATUSES);
export const docVerificationStatusEnum = pgEnum(
  'doc_verification_status',
  DOC_VERIFICATION_STATUSES,
);

// ==========================================
// 2. AUTH, RBAC & USERS (Provider-Independent)
// ==========================================
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  role: userRoleEnum('role').notNull().default('internal'),
  isSuspended: boolean('is_suspended').notNull().default(false),
  tenantId: uuid('tenant_id').references((): AnyPgColumn => tenants.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ==========================================
// 3. SPATIAL HIERARCHY & POLYMORPHIC ASSETS
// ==========================================
export const locations = pgTable(
  'locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parentId: uuid('parent_id').references((): AnyPgColumn => locations.id, {
      onDelete: 'cascade',
    }),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    type: locationTypeEnum('type').notNull(),
    levelOrder: integer('level_order').notNull().default(0),
    address: text('address'),
    svgSourceUrl: text('svg_source_url'),
    geom: postgisMultiPolygon('geom'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_locations_parent').on(table.parentId),
    index('idx_locations_geom').using('gist', table.geom),
  ],
);

export const assets = pgTable(
  'assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'restrict' }),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    category: assetCategoryEnum('category').notNull().default('SPACE'),
    subType: text('sub_type'),
    status: assetStatusEnum('status').notNull().default('AVAILABLE'),
    areaSqm: numeric('area_sqm', { precision: 10, scale: 2 }),
    basePriceIdr: bigint('base_price_idr', { mode: 'number' }).notNull().default(0),
    svgPolygonId: text('svg_polygon_id'),
    geom: postgisPolygon('geom'),
    specs: jsonb('specs').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_assets_location').on(table.locationId),
    index('idx_assets_category_status').on(table.category, table.status),
    index('idx_assets_geom').using('gist', table.geom),
  ],
);

export const assetActivities = pgTable('asset_activities', {
  id: uuid('id').primaryKey().defaultRandom(),
  assetId: uuid('asset_id')
    .notNull()
    .references(() => assets.id, { onDelete: 'cascade' }),
  activityType: text('activity_type').notNull(),
  description: text('description').notNull(),
  performedBy: uuid('performed_by').references(() => users.id),
  performedAt: timestamp('performed_at', { withTimezone: true }).notNull().defaultNow(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
});

// ==========================================
// 4. TENANTS, CONTRACTS & ALLOCATION
// ==========================================
export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  legalEntityType: text('legal_entity_type'),
  picName: text('pic_name').notNull(),
  picEmail: text('pic_email').notNull(),
  picPhone: text('pic_phone').notNull(),
  npwp: text('npwp'),
  address: text('address'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenantContracts = pgTable(
  'tenant_contracts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractNumber: text('contract_number').notNull().unique(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    totalValueIdr: bigint('total_value_idr', { mode: 'number' }).notNull(),
    scheme: paymentSchemeEnum('scheme').notNull(),
    installmentCount: integer('installment_count').notNull(),
    dpPercentage: numeric('dp_percentage', { precision: 5, scale: 2 }).notNull().default('0'),
    utilitiesIncluded: boolean('utilities_included').notNull().default(false),
    status: contractStatusEnum('status').notNull().default('DRAFT'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_contracts_tenant_status').on(table.tenantId, table.status),
    index('idx_contracts_end_date')
      .on(table.endDate)
      .where(sql`${table.status} = 'ACTIVE'`),
    check('chk_contract_total_value', sql`${table.totalValueIdr} >= 0`),
    check(
      'chk_contract_installment_count',
      sql`${table.installmentCount} BETWEEN 1 AND 24`,
    ),
    check(
      'chk_contract_dp_percentage',
      sql`${table.dpPercentage} >= 0 AND ${table.dpPercentage} <= 100`,
    ),
    check('chk_contract_dates', sql`${table.endDate} >= ${table.startDate}`),
    check(
      'chk_payment_scheme_rules',
      sql`(
        (${table.scheme} = 'LUNAS' AND ${table.installmentCount} = 1 AND ${table.dpPercentage} = 0) OR
        (${table.scheme} = 'TERMIN' AND ${table.installmentCount} BETWEEN 2 AND 24 AND ${table.dpPercentage} = 0) OR
        (${table.scheme} = 'DP' AND ${table.installmentCount} BETWEEN 1 AND 24 AND ${table.dpPercentage} > 0 AND ${table.dpPercentage} < 100)
      )`,
    ),
  ],
);

export const contractAssets = pgTable(
  'contract_assets',
  {
    contractId: uuid('contract_id')
      .notNull()
      .references(() => tenantContracts.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'restrict' }),
    agreedPriceIdr: bigint('agreed_price_idr', { mode: 'number' }).notNull().default(0),
    isActiveAllocation: boolean('is_active_allocation').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.contractId, table.assetId] }),
    // Database-level guard: 1 asset can only belong to 1 ACTIVE contract at a time
    uniqueIndex('uq_active_asset_allocation')
      .on(table.assetId)
      .where(sql`${table.isActiveAllocation} = TRUE`),
  ],
);

// ==========================================
// 5. BILLING: INVOICES & PAYMENT LEDGER
// ==========================================
export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceNumber: text('invoice_number').notNull().unique(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => tenantContracts.id, { onDelete: 'restrict' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    installmentNo: integer('installment_no').notNull().default(1),
    issueDate: date('issue_date').notNull().defaultNow(),
    dueDate: date('due_date').notNull(),
    subtotalIdr: bigint('subtotal_idr', { mode: 'number' }).notNull(),
    taxIdr: bigint('tax_idr', { mode: 'number' }).notNull().default(0),
    totalIdr: bigint('total_idr', { mode: 'number' }).notNull(),
    paidIdr: bigint('paid_idr', { mode: 'number' }).notNull().default(0),
    status: invoiceStatusEnum('status').notNull().default('ISSUED'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_invoice_subtotal', sql`${table.subtotalIdr} >= 0`),
    check('chk_invoice_tax', sql`${table.taxIdr} >= 0`),
    check('chk_invoice_total', sql`${table.totalIdr} >= 0`),
    check('chk_invoice_paid', sql`${table.paidIdr} >= 0`),
  ],
);

export const invoiceItems = pgTable('invoice_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  description: text('description').notNull(),
  quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull().default('1'),
  unitPriceIdr: bigint('unit_price_idr', { mode: 'number' }).notNull(),
  amountIdr: bigint('amount_idr', { mode: 'number' }).notNull(),
});

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    amountIdr: bigint('amount_idr', { mode: 'number' }).notNull(),
    paymentDate: timestamp('payment_date', { withTimezone: true }).notNull().defaultNow(),
    paymentMethod: text('payment_method').notNull(),
    referenceNo: text('reference_no'),
    receiptUrl: text('receipt_url'),
    recordedBy: uuid('recorded_by').references(() => users.id),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('chk_payment_amount', sql`${table.amountIdr} > 0`)],
);

// ==========================================
// 6. 5-STAGE TENANT ONBOARDING & DOCUMENTS
// ==========================================
export const tenantApplications = pgTable(
  'tenant_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    contractId: uuid('contract_id').references(() => tenantContracts.id, {
      onDelete: 'set null',
    }),
    status: applicationStatusEnum('status').notNull().default('DRAFT'),
    currentStage: smallint('current_stage').notNull().default(1),
    encryptedStageData: jsonb('encrypted_stage_data')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    requestedAssetIds: uuid('requested_asset_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    consentAcceptedAt: timestamp('consent_accepted_at', { withTimezone: true }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewNotes: text('review_notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('chk_application_stage', sql`${table.currentStage} BETWEEN 1 AND 5`)],
);

export const tenantApplicationDocuments = pgTable(
  'tenant_application_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => tenantApplications.id, { onDelete: 'cascade' }),
    documentType: text('document_type').notNull(),
    storageKey: text('storage_key').notNull(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    verificationStatus: docVerificationStatusEnum('verification_status')
      .notNull()
      .default('PENDING'),
    reviewerNotes: text('reviewer_notes'),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_document_mime_type',
      sql`${table.mimeType} IN ('application/pdf', 'image/jpeg', 'image/png')`,
    ),
    check('chk_document_size_bytes', sql`${table.sizeBytes} BETWEEN 1 AND 10485760`),
  ],
);

export const tenantOnboardingSettings = pgTable('tenant_onboarding_settings', {
  settingKey: text('setting_key').primaryKey(),
  settingValue: jsonb('setting_value').$type<Record<string, unknown>>().notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const uploadRateLimits = pgTable('upload_rate_limits', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  uploadCount: integer('upload_count').notNull().default(0),
});

// ==========================================
// 7. CENTRALIZED IMMUTABLE AUDIT LOG
// ==========================================
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    action: text('action').notNull(),
    actorId: uuid('actor_id').references(() => users.id),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_audit_entity').on(table.entityType, table.entityId, table.createdAt),
  ],
);
