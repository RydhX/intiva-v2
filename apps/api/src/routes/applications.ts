import {
  type ApplicationDetailResponse,
  type ApplicationDocumentDto,
  type ApplicationListItem,
  type ApplicationRequestedAssetItem,
  type ApplicationStageData,
  MAX_DOCUMENT_SIZE_BYTES,
  type OnboardingSettingsDto,
  applicationListQuerySchema,
  createApplicationSchema,
  createContractSchema,
  prepareContractFromApplicationSchema,
  presignDocumentUploadSchema,
  registerApplicationDocumentBodySchema,
  reviewApplicationSchema,
  stage1CompanyProfileSchema,
  stage2PicLegalSchema,
  stage3SpaceSelectionSchema,
  stage4DocumentsSchema,
  stage5ReviewConsentSchema,
  submitApplicationSchema,
  updateApplicationStageSchema,
  updateOnboardingSettingsSchema,
  uuidSchema,
  verifyApplicationDocumentSchema,
} from '@intiva/shared';
import { Hono } from 'hono';
import { pool } from '../db/index.js';
import { decryptAllStageData, encryptStagePayload } from '../lib/crypto.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
} from '../lib/errors.js';
import {
  createPresignedDocumentDownloadUrl,
  createPresignedDocumentUploadUrl,
  deleteObjectFromMinio,
} from '../lib/storage.js';
import { type AuthVariables, requireAuth, requireRole } from '../middleware/auth.js';
import { activateContractInTransaction, fetchContractDetail } from './contracts.js';

export const applicationsRouter = new Hono<{ Variables: AuthVariables }>();
export const onboardingSettingsRouter = new Hono<{ Variables: AuthVariables }>();

const DEFAULT_REQUIRED_DOCUMENTS: Record<string, string[]> = {
  PT: ['NIB', 'AKTA_PENDIRIAN', 'NPWP', 'KTP_DIREKTUR'],
  CV: ['NIB', 'NPWP', 'KTP_PENANGGUNG_JAWAB'],
  PERORANGAN: ['KTP', 'NPWP'],
};

const DEFAULT_UPLOAD_LIMITS: OnboardingSettingsDto['uploadLimits'] = {
  maxFileSizeBytes: MAX_DOCUMENT_SIZE_BYTES,
  maxUploadsPerHour: 20,
  allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
};

interface ApplicationRow {
  id: string;
  tenant_id: string | null;
  tenant_name: string | null;
  contract_id: string | null;
  contract_number: string | null;
  contract_status: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'TERMINATED' | null;
  status:
    | 'DRAFT'
    | 'INQUIRY'
    | 'CONTRACT_PENDING_SIGNATURE'
    | 'ACTIVE'
    | 'REJECTED'
    | 'CANCELLED'
    | 'PAUSED';
  current_stage: number;
  encrypted_stage_data: Record<string, unknown>;
  requested_asset_ids: string[] | null;
  requested_asset_codes: string[] | null;
  doc_count: number;
  valid_doc_count: number;
  pending_doc_count: number;
  revision_doc_count: number;
  consent_accepted_at: Date | null;
  submitted_at: Date | null;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  review_notes: string | null;
  created_by: string;
  created_by_name: string | null;
  created_at: Date;
  updated_at: Date;
}

const APPLICATION_SELECT = `
  SELECT
    ta.id,
    ta.tenant_id,
    t.name AS tenant_name,
    ta.contract_id,
    tc.contract_number,
    tc.status AS contract_status,
    ta.status,
    ta.current_stage,
    ta.encrypted_stage_data,
    ta.requested_asset_ids,
    (
      SELECT COALESCE(ARRAY_AGG(a.code ORDER BY a.code), '{}')
      FROM assets a
      WHERE a.id = ANY(ta.requested_asset_ids)
    ) AS requested_asset_codes,
    COALESCE(doc_agg.doc_count, 0)::int AS doc_count,
    COALESCE(doc_agg.valid_doc_count, 0)::int AS valid_doc_count,
    COALESCE(doc_agg.pending_doc_count, 0)::int AS pending_doc_count,
    COALESCE(doc_agg.revision_doc_count, 0)::int AS revision_doc_count,
    ta.consent_accepted_at,
    ta.submitted_at,
    ta.reviewed_by,
    rev_u.full_name AS reviewed_by_name,
    ta.review_notes,
    ta.created_by,
    cr_u.full_name AS created_by_name,
    ta.created_at,
    ta.updated_at
  FROM tenant_applications ta
  LEFT JOIN tenants t ON t.id = ta.tenant_id
  LEFT JOIN tenant_contracts tc ON tc.id = ta.contract_id
  LEFT JOIN users cr_u ON cr_u.id = ta.created_by
  LEFT JOIN users rev_u ON rev_u.id = ta.reviewed_by
  LEFT JOIN (
    SELECT
      application_id,
      COUNT(*)::int AS doc_count,
      COUNT(*) FILTER (WHERE verification_status = 'VALID')::int AS valid_doc_count,
      COUNT(*) FILTER (WHERE verification_status = 'PENDING')::int AS pending_doc_count,
      COUNT(*) FILTER (WHERE verification_status = 'REVISION_REQUIRED')::int AS revision_doc_count
    FROM tenant_application_documents
    GROUP BY application_id
  ) doc_agg ON doc_agg.application_id = ta.id
`;

function extractString(obj: Record<string, unknown> | undefined, key: string): string | null {
  if (!obj) return null;
  const val = obj[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

function mapApplicationListItem(
  row: ApplicationRow,
  decrypted: ApplicationStageData,
): ApplicationListItem {
  const s1 = decrypted.stage1;
  const s2 = decrypted.stage2;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    contractId: row.contract_id,
    contractNumber: row.contract_number,
    contractStatus: row.contract_status,
    status: row.status,
    currentStage: Number(row.current_stage),
    companyName: extractString(s1, 'companyName') ?? row.tenant_name,
    legalEntityType: extractString(s1, 'legalEntityType'),
    picName: extractString(s2, 'picName'),
    picEmail: extractString(s2, 'picEmail'),
    requestedAssetIds: row.requested_asset_ids ?? [],
    requestedAssetCodes: row.requested_asset_codes ?? [],
    documentCount: Number(row.doc_count),
    validDocumentCount: Number(row.valid_doc_count),
    pendingDocumentCount: Number(row.pending_doc_count),
    revisionDocumentCount: Number(row.revision_doc_count),
    consentAcceptedAt: row.consent_accepted_at ? row.consent_accepted_at.toISOString() : null,
    submittedAt: row.submitted_at ? row.submitted_at.toISOString() : null,
    reviewedBy: row.reviewed_by,
    reviewedByName: row.reviewed_by_name,
    reviewNotes: row.review_notes,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function assertApplicationAccess(
  user: { id: string; role: string; tenantId: string | null },
  appRow: { created_by: string; tenant_id: string | null },
) {
  if (user.role === 'admin' || user.role === 'internal') return;
  const isOwner = appRow.created_by === user.id;
  const isSameTenant =
    user.tenantId !== null && appRow.tenant_id !== null && appRow.tenant_id === user.tenantId;
  if (!isOwner && !isSameTenant) {
    throw new ForbiddenError('You are only permitted to access your own onboarding applications');
  }
}

export async function fetchOnboardingSettings(): Promise<OnboardingSettingsDto> {
  const res = await pool.query<{
    setting_key: string;
    setting_value: Record<string, unknown>;
  }>(`SELECT setting_key, setting_value FROM tenant_onboarding_settings`);

  let requiredDocuments = { ...DEFAULT_REQUIRED_DOCUMENTS };
  let uploadLimits = { ...DEFAULT_UPLOAD_LIMITS };

  for (const row of res.rows) {
    if (row.setting_key === 'required_documents' && row.setting_value) {
      requiredDocuments = row.setting_value as Record<string, string[]>;
    } else if (row.setting_key === 'upload_limits' && row.setting_value) {
      const val = row.setting_value as Partial<OnboardingSettingsDto['uploadLimits']>;
      uploadLimits = {
        maxFileSizeBytes:
          typeof val.maxFileSizeBytes === 'number'
            ? val.maxFileSizeBytes
            : DEFAULT_UPLOAD_LIMITS.maxFileSizeBytes,
        maxUploadsPerHour:
          typeof val.maxUploadsPerHour === 'number'
            ? val.maxUploadsPerHour
            : DEFAULT_UPLOAD_LIMITS.maxUploadsPerHour,
        allowedMimeTypes:
          Array.isArray(val.allowedMimeTypes) && val.allowedMimeTypes.length > 0
            ? val.allowedMimeTypes
            : DEFAULT_UPLOAD_LIMITS.allowedMimeTypes,
      };
    }
  }

  return { requiredDocuments, uploadLimits };
}

export async function fetchApplicationDetail(
  applicationId: string,
): Promise<{ row: ApplicationRow; detail: ApplicationDetailResponse } | null> {
  const appRes = await pool.query<ApplicationRow>(
    `${APPLICATION_SELECT} WHERE ta.id = $1 LIMIT 1`,
    [applicationId],
  );
  const row = appRes.rows[0];
  if (!row) return null;

  const requestedIds = row.requested_asset_ids ?? [];

  const [assetsRes, docsRes] = await Promise.all([
    requestedIds.length > 0
      ? pool.query<{
          id: string;
          code: string;
          name: string;
          sub_type: string | null;
          status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RETIRED';
          area_sqm: number | null;
          base_price_idr: string | number;
          location_code: string;
          location_name: string;
          building_code: string | null;
          building_name: string | null;
        }>(
          `
            SELECT
              a.id,
              a.code,
              a.name,
              a.sub_type,
              a.status,
              a.area_sqm::float8 AS area_sqm,
              a.base_price_idr,
              l.code AS location_code,
              l.name AS location_name,
              CASE WHEN l.type = 'BUILDING' THEN l.code WHEN p.type = 'BUILDING' THEN p.code ELSE NULL END AS building_code,
              CASE WHEN l.type = 'BUILDING' THEN l.name WHEN p.type = 'BUILDING' THEN p.name ELSE NULL END AS building_name
            FROM assets a
            INNER JOIN locations l ON l.id = a.location_id
            LEFT JOIN locations p ON p.id = l.parent_id
            WHERE a.id = ANY($1::uuid[])
            ORDER BY a.code ASC
          `,
          [requestedIds],
        )
      : Promise.resolve({ rows: [] }),
    pool.query<{
      id: string;
      application_id: string;
      document_type: string;
      storage_key: string;
      original_filename: string;
      mime_type: 'application/pdf' | 'image/jpeg' | 'image/png';
      size_bytes: number;
      verification_status: 'PENDING' | 'VALID' | 'REVISION_REQUIRED';
      reviewer_notes: string | null;
      uploaded_by: string;
      uploaded_by_name: string | null;
      reviewed_by: string | null;
      reviewed_by_name: string | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `
        SELECT
          d.id,
          d.application_id,
          d.document_type,
          d.storage_key,
          d.original_filename,
          d.mime_type,
          d.size_bytes,
          d.verification_status,
          d.reviewer_notes,
          d.uploaded_by,
          up.full_name AS uploaded_by_name,
          d.reviewed_by,
          rv.full_name AS reviewed_by_name,
          d.created_at,
          d.updated_at
        FROM tenant_application_documents d
        LEFT JOIN users up ON up.id = d.uploaded_by
        LEFT JOIN users rv ON rv.id = d.reviewed_by
        WHERE d.application_id = $1
        ORDER BY d.created_at DESC
      `,
      [applicationId],
    ),
  ]);

  const decrypted = decryptAllStageData(row.encrypted_stage_data) as ApplicationStageData;
  const listItem = mapApplicationListItem(row, decrypted);

  const requestedAssets: ApplicationRequestedAssetItem[] = assetsRes.rows.map((a) => ({
    id: a.id,
    code: a.code,
    name: a.name,
    subType: a.sub_type,
    status: a.status,
    areaSqm: a.area_sqm !== null ? Number(a.area_sqm) : null,
    basePriceIdr: Number(a.base_price_idr),
    locationCode: a.location_code,
    locationName: a.location_name,
    buildingCode: a.building_code,
    buildingName: a.building_name,
  }));

  const documents: ApplicationDocumentDto[] = docsRes.rows.map((d) => ({
    id: d.id,
    applicationId: d.application_id,
    documentType: d.document_type,
    storageKey: d.storage_key,
    originalFilename: d.original_filename,
    mimeType: d.mime_type,
    sizeBytes: Number(d.size_bytes),
    verificationStatus: d.verification_status,
    reviewerNotes: d.reviewer_notes,
    uploadedBy: d.uploaded_by,
    uploadedByName: d.uploaded_by_name,
    reviewedBy: d.reviewed_by,
    reviewedByName: d.reviewed_by_name,
    createdAt: d.created_at.toISOString(),
    updatedAt: d.updated_at.toISOString(),
  }));

  return {
    row,
    detail: {
      ...listItem,
      stageData: decrypted,
      requestedAssets,
      documents,
    },
  };
}

function validateStagePayload(stage: number, data: Record<string, unknown>): Record<string, unknown> {
  if (stage === 1) return stage1CompanyProfileSchema.parse(data);
  if (stage === 2) return stage2PicLegalSchema.parse(data);
  if (stage === 3) return stage3SpaceSelectionSchema.parse(data);
  if (stage === 4) return stage4DocumentsSchema.parse(data);
  return stage5ReviewConsentSchema.parse(data);
}

function addMonthsToIsoDate(isoDate: string, months: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

// ==========================================
// 1. ONBOARDING APPLICATIONS ROUTES
// ==========================================

/**
 * GET /api/applications
 * Role-scoped listing: client sees only own/linked applications; admin/internal see all.
 */
applicationsRouter.get('/', requireAuth, async (c) => {
  const query = applicationListQuerySchema.parse({
    status: c.req.query('status') || undefined,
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
    if (user.tenantId) {
      const pUser = pushParam(user.id);
      const pTenant = pushParam(user.tenantId);
      conditions.push(`(ta.created_by = ${pUser} OR ta.tenant_id = ${pTenant})`);
    } else {
      conditions.push(`ta.created_by = ${pushParam(user.id)}`);
    }
  }

  if (query.status) {
    conditions.push(`ta.status = ${pushParam(query.status)}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rowsRes, summaryRes] = await Promise.all([
    pool.query<ApplicationRow>(
      `
        ${APPLICATION_SELECT}
        ${whereClause}
        ORDER BY
          CASE ta.status
            WHEN 'INQUIRY' THEN 0
            WHEN 'CONTRACT_PENDING_SIGNATURE' THEN 1
            WHEN 'DRAFT' THEN 2
            WHEN 'PAUSED' THEN 3
            WHEN 'ACTIVE' THEN 4
            ELSE 5
          END,
          ta.updated_at DESC
      `,
      params,
    ),
    pool.query<{
      total: number;
      draft: number;
      inquiry: number;
      contract_pending: number;
      active: number;
      paused: number;
      rejected: number;
      cancelled: number;
    }>(
      `
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE ta.status = 'DRAFT')::int AS draft,
          COUNT(*) FILTER (WHERE ta.status = 'INQUIRY')::int AS inquiry,
          COUNT(*) FILTER (WHERE ta.status = 'CONTRACT_PENDING_SIGNATURE')::int AS contract_pending,
          COUNT(*) FILTER (WHERE ta.status = 'ACTIVE')::int AS active,
          COUNT(*) FILTER (WHERE ta.status = 'PAUSED')::int AS paused,
          COUNT(*) FILTER (WHERE ta.status = 'REJECTED')::int AS rejected,
          COUNT(*) FILTER (WHERE ta.status = 'CANCELLED')::int AS cancelled
        FROM tenant_applications ta
        ${
          user.role === 'client'
            ? user.tenantId
              ? 'WHERE (ta.created_by = $1 OR ta.tenant_id = $2)'
              : 'WHERE ta.created_by = $1'
            : ''
        }
      `,
      user.role === 'client'
        ? user.tenantId
          ? [user.id, user.tenantId]
          : [user.id]
        : [],
    ),
  ]);

  let items = rowsRes.rows.map((row) => {
    const decrypted = decryptAllStageData(row.encrypted_stage_data) as ApplicationStageData;
    return mapApplicationListItem(row, decrypted);
  });

  if (query.search) {
    const q = query.search.toLowerCase();
    items = items.filter(
      (item) =>
        (item.companyName?.toLowerCase().includes(q) ?? false) ||
        (item.picName?.toLowerCase().includes(q) ?? false) ||
        (item.picEmail?.toLowerCase().includes(q) ?? false) ||
        (item.contractNumber?.toLowerCase().includes(q) ?? false) ||
        item.requestedAssetCodes.some((code) => code.toLowerCase().includes(q)),
    );
  }

  const total = items.length;
  const offset = (query.page - 1) * query.pageSize;
  const paginated = items.slice(offset, offset + query.pageSize);

  const s = summaryRes.rows[0] ?? {
    total: 0,
    draft: 0,
    inquiry: 0,
    contract_pending: 0,
    active: 0,
    paused: 0,
    rejected: 0,
    cancelled: 0,
  };

  return c.json(
    {
      items: paginated,
      total,
      page: query.page,
      pageSize: query.pageSize,
      summary: {
        total: s.total,
        draft: s.draft,
        inquiry: s.inquiry,
        contractPendingSignature: s.contract_pending,
        active: s.active,
        paused: s.paused,
        rejected: s.rejected,
        cancelled: s.cancelled,
      },
    },
    200,
  );
});

/**
 * GET /api/applications/:id
 * Returns full decrypted application stages, requested assets, and documents (RBAC scoped).
 */
applicationsRouter.get('/:id', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid application ID UUID');
  }

  const user = c.get('user')!;
  const loaded = await fetchApplicationDetail(id);
  if (!loaded) {
    throw new NotFoundError('Application not found');
  }

  assertApplicationAccess(user, loaded.row);
  return c.json({ application: loaded.detail }, 200);
});

/**
 * POST /api/applications
 * Creates a new DRAFT onboarding application, encrypting any supplied stage payloads with AES-256-GCM.
 */
applicationsRouter.post('/', requireAuth, async (c) => {
  let rawBody: unknown = {};
  try {
    const txt = await c.req.text();
    if (txt.trim().length > 0) rawBody = JSON.parse(txt);
  } catch {
    throw new BadRequestError('Invalid JSON body');
  }

  const parsed = createApplicationSchema.parse(rawBody);
  const user = c.get('user')!;

  if (parsed.requestedAssetIds.length > 0) {
    const assetCheck = await pool.query<{ id: string }>(
      `SELECT id FROM assets WHERE id = ANY($1::uuid[])`,
      [parsed.requestedAssetIds],
    );
    if (assetCheck.rows.length !== new Set(parsed.requestedAssetIds).size) {
      throw new BadRequestError('One or more requestedAssetIds do not exist');
    }
  }

  // Encrypt any initial stage payloads provided
  const encryptedStageData: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(parsed.stageData)) {
    const match = /^stage([1-5])$/.exec(key);
    if (match && val && typeof val === 'object' && !Array.isArray(val)) {
      const stageNum = Number(match[1]);
      const validated = validateStagePayload(stageNum, val as Record<string, unknown>);
      encryptedStageData[key] = encryptStagePayload(validated);
    }
  }

  const linkedTenantId =
    user.role === 'client' ? (user.tenantId ?? null) : (parsed.tenantId ?? null);

  const client = await pool.connect();
  let createdId: string;
  try {
    await client.query('BEGIN');

    const insertRes = await client.query<{ id: string }>(
      `
        INSERT INTO tenant_applications (
          tenant_id,
          status,
          current_stage,
          encrypted_stage_data,
          requested_asset_ids,
          consent_accepted_at,
          created_by
        )
        VALUES (
          $1,
          'DRAFT',
          $2,
          $3::jsonb,
          $4::uuid[],
          CASE WHEN $5::boolean THEN NOW() ELSE NULL END,
          $6
        )
        RETURNING id
      `,
      [
        linkedTenantId,
        parsed.currentStage,
        JSON.stringify(encryptedStageData),
        parsed.requestedAssetIds,
        Boolean(parsed.consentAccepted),
        user.id,
      ],
    );

    createdId = insertRes.rows[0]!.id;

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('APPLICATION', $1, 'CREATED', $2, $3::jsonb)
      `,
      [
        createdId,
        user.id,
        JSON.stringify({
          status: 'DRAFT',
          currentStage: parsed.currentStage,
          requestedAssetCount: parsed.requestedAssetIds.length,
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

  const loaded = await fetchApplicationDetail(createdId);
  return c.json({ application: loaded!.detail }, 201);
});

/**
 * PATCH /api/applications/:id/stage
 * Validates & AES-256-GCM encrypts stage 1-5 payload and updates requested_asset_ids.
 */
applicationsRouter.patch('/:id/stage', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid application ID UUID');
  }

  const body = await c.req.json();
  const parsed = updateApplicationStageSchema.parse(body);
  const user = c.get('user')!;

  if (user.role === 'internal') {
    throw new ForbiddenError('Internal role has read-only access to onboarding applications');
  }

  const validatedData = validateStagePayload(parsed.stage, parsed.data);

  if (parsed.requestedAssetIds && parsed.requestedAssetIds.length > 0) {
    const assetCheck = await pool.query<{ id: string }>(
      `SELECT id FROM assets WHERE id = ANY($1::uuid[])`,
      [parsed.requestedAssetIds],
    );
    if (assetCheck.rows.length !== new Set(parsed.requestedAssetIds).size) {
      throw new BadRequestError('One or more requestedAssetIds do not exist');
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const lockRes = await client.query<{
      id: string;
      tenant_id: string | null;
      created_by: string;
      status: string;
      current_stage: number;
      encrypted_stage_data: Record<string, unknown>;
      requested_asset_ids: string[];
    }>(
      `
        SELECT id, tenant_id, created_by, status, current_stage, encrypted_stage_data, requested_asset_ids
        FROM tenant_applications
        WHERE id = $1
        FOR UPDATE
      `,
      [id],
    );

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Application not found');
    }

    assertApplicationAccess(user, existing);

    if (existing.status !== 'DRAFT' && existing.status !== 'PAUSED') {
      throw new ConflictError(
        `Application cannot be edited while in status ${existing.status}`,
      );
    }

    const stageKey = `stage${parsed.stage}`;
    const updatedEncrypted: Record<string, unknown> = {
      ...(existing.encrypted_stage_data ?? {}),
      [stageKey]: encryptStagePayload(validatedData),
    };

    const nextStage = Math.max(Number(existing.current_stage), parsed.stage);
    const nextAssetIds =
      parsed.requestedAssetIds !== undefined
        ? Array.from(new Set(parsed.requestedAssetIds))
        : existing.requested_asset_ids;

    const consentFromData =
      parsed.stage === 5 && typeof validatedData.consentAccepted === 'boolean'
        ? validatedData.consentAccepted
        : parsed.consentAccepted;

    await client.query(
      `
        UPDATE tenant_applications
        SET
          current_stage = $1,
          encrypted_stage_data = $2::jsonb,
          requested_asset_ids = $3::uuid[],
          consent_accepted_at = CASE
            WHEN $4::boolean IS TRUE THEN COALESCE(consent_accepted_at, NOW())
            WHEN $4::boolean IS FALSE THEN NULL
            ELSE consent_accepted_at
          END,
          updated_at = NOW()
        WHERE id = $5
      `,
      [
        nextStage,
        JSON.stringify(updatedEncrypted),
        nextAssetIds,
        consentFromData === undefined ? null : consentFromData,
        id,
      ],
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('APPLICATION', $1, 'STAGE_UPDATED', $2, $3::jsonb)
      `,
      [
        id,
        user.id,
        JSON.stringify({
          stage: parsed.stage,
          requestedAssetCount: nextAssetIds.length,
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

  const loaded = await fetchApplicationDetail(id);
  return c.json({ application: loaded!.detail }, 200);
});

/**
 * POST /api/applications/:id/submit
 * Transitions DRAFT (or PAUSED) -> INQUIRY after validating required stages, requested assets, and consent.
 */
applicationsRouter.post('/:id/submit', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid application ID UUID');
  }

  let rawBody: unknown = {};
  try {
    const txt = await c.req.text();
    if (txt.trim().length > 0) rawBody = JSON.parse(txt);
  } catch {
    throw new BadRequestError('Invalid JSON body');
  }

  const parsed = submitApplicationSchema.parse(rawBody);
  const user = c.get('user')!;

  if (user.role === 'internal') {
    throw new ForbiddenError('Internal role cannot submit onboarding applications');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const lockRes = await client.query<{
      id: string;
      tenant_id: string | null;
      created_by: string;
      status: string;
      encrypted_stage_data: Record<string, unknown>;
      requested_asset_ids: string[] | null;
      consent_accepted_at: Date | null;
    }>(
      `
        SELECT id, tenant_id, created_by, status, encrypted_stage_data, requested_asset_ids, consent_accepted_at
        FROM tenant_applications
        WHERE id = $1
        FOR UPDATE
      `,
      [id],
    );

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Application not found');
    }

    assertApplicationAccess(user, existing);

    if (existing.status !== 'DRAFT' && existing.status !== 'PAUSED') {
      throw new ConflictError(
        `Only DRAFT or PAUSED applications can be submitted (current status: ${existing.status})`,
      );
    }

    const decrypted = decryptAllStageData(existing.encrypted_stage_data) as ApplicationStageData;
    const stage1Check = stage1CompanyProfileSchema.safeParse(decrypted.stage1 ?? {});
    if (!stage1Check.success) {
      throw new BadRequestError(
        'Stage 1 (Company Profile) is incomplete before submission',
        stage1Check.error.issues,
      );
    }

    const s2 = decrypted.stage2 ?? {};
    if (
      !extractString(s2, 'picName') ||
      !extractString(s2, 'picEmail') ||
      !extractString(s2, 'picPhone')
    ) {
      throw new BadRequestError(
        'Stage 2 (PIC & Legal) requires picName, picEmail, and picPhone before submission',
      );
    }

    const requestedAssets = existing.requested_asset_ids ?? [];
    if (requestedAssets.length === 0) {
      throw new BadRequestError('Stage 3 (Space Selection) requires at least one requested unit');
    }

    const consentConfirmed =
      parsed.consentAccepted === true || existing.consent_accepted_at !== null;
    if (!consentConfirmed) {
      throw new BadRequestError('Stage 5 (Review & Consent) requires accepting terms & consent');
    }

    const updatedEncrypted = { ...(existing.encrypted_stage_data ?? {}) };
    if (parsed.additionalNotes !== undefined || parsed.consentAccepted !== undefined) {
      updatedEncrypted.stage5 = encryptStagePayload({
        ...(decrypted.stage5 ?? {}),
        consentAccepted: true,
        ...(parsed.additionalNotes !== undefined
          ? { additionalNotes: parsed.additionalNotes }
          : {}),
      });
    }

    await client.query(
      `
        UPDATE tenant_applications
        SET
          status = 'INQUIRY',
          current_stage = 5,
          encrypted_stage_data = $1::jsonb,
          consent_accepted_at = COALESCE(consent_accepted_at, NOW()),
          submitted_at = NOW(),
          updated_at = NOW()
        WHERE id = $2
      `,
      [JSON.stringify(updatedEncrypted), id],
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('APPLICATION', $1, 'SUBMITTED', $2, $3::jsonb)
      `,
      [
        id,
        user.id,
        JSON.stringify({
          companyName: stage1Check.data.companyName,
          requestedAssetCount: requestedAssets.length,
          status: 'INQUIRY',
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

  const loaded = await fetchApplicationDetail(id);
  return c.json({ application: loaded!.detail }, 200);
});

/**
 * POST /api/applications/:id/review
 * Admin-only transition to REJECTED, CANCELLED, or PAUSED with review_notes.
 */
applicationsRouter.post('/:id/review', requireAuth, requireRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid application ID UUID');
  }

  const body = await c.req.json();
  const parsed = reviewApplicationSchema.parse(body);
  const user = c.get('user')!;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const lockRes = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM tenant_applications WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Application not found');
    }
    if (existing.status === 'ACTIVE') {
      throw new ConflictError('Cannot review or reject an already ACTIVE application');
    }

    await client.query(
      `
        UPDATE tenant_applications
        SET
          status = $1,
          reviewed_by = $2,
          review_notes = $3,
          updated_at = NOW()
        WHERE id = $4
      `,
      [parsed.status, user.id, parsed.reviewNotes, id],
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('APPLICATION', $1, $2, $3, $4::jsonb)
      `,
      [
        id,
        parsed.status,
        user.id,
        JSON.stringify({
          previousStatus: existing.status,
          newStatus: parsed.status,
          reviewNotes: parsed.reviewNotes,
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

  const loaded = await fetchApplicationDetail(id);
  return c.json({ application: loaded!.detail }, 200);
});

/**
 * POST /api/applications/:id/prepare-contract
 * Admin-only: transitions INQUIRY -> CONTRACT_PENDING_SIGNATURE, ensures a `tenants` record exists,
 * and creates a linked DRAFT contract in `tenant_contracts` + `contract_assets`.
 */
applicationsRouter.post(
  '/:id/prepare-contract',
  requireAuth,
  requireRole(['admin']),
  async (c) => {
    const id = c.req.param('id');
    if (!uuidSchema.safeParse(id).success) {
      throw new BadRequestError('Invalid application ID UUID');
    }

    let rawBody: unknown = {};
    try {
      const txt = await c.req.text();
      if (txt.trim().length > 0) rawBody = JSON.parse(txt);
    } catch {
      throw new BadRequestError('Invalid JSON body');
    }

    const parsed = prepareContractFromApplicationSchema.parse(rawBody);
    const user = c.get('user')!;

    const client = await pool.connect();
    let createdContractId: string;

    try {
      await client.query('BEGIN');

      const lockRes = await client.query<{
        id: string;
        tenant_id: string | null;
        contract_id: string | null;
        status: string;
        encrypted_stage_data: Record<string, unknown>;
        requested_asset_ids: string[] | null;
        created_by: string;
      }>(
        `
          SELECT id, tenant_id, contract_id, status, encrypted_stage_data, requested_asset_ids, created_by
          FROM tenant_applications
          WHERE id = $1
          FOR UPDATE
        `,
        [id],
      );

      const appRow = lockRes.rows[0];
      if (!appRow) {
        throw new NotFoundError('Application not found');
      }
      if (appRow.status !== 'INQUIRY') {
        throw new ConflictError(
          `Only INQUIRY applications can prepare a contract (current status: ${appRow.status})`,
        );
      }

      const requestedIds = appRow.requested_asset_ids ?? [];
      if (requestedIds.length === 0) {
        throw new BadRequestError('Application has no requested assets to allocate');
      }

      const assetsRes = await client.query<{
        id: string;
        code: string;
        status: string;
        base_price_idr: string | number;
      }>(
        `SELECT id, code, status, base_price_idr FROM assets WHERE id = ANY($1::uuid[]) ORDER BY code ASC`,
        [requestedIds],
      );

      if (assetsRes.rows.length !== requestedIds.length) {
        throw new BadRequestError('One or more requested assets no longer exist');
      }

      const decrypted = decryptAllStageData(appRow.encrypted_stage_data) as ApplicationStageData;
      const s1 = decrypted.stage1 ?? {};
      const s2 = decrypted.stage2 ?? {};

      // 1. Ensure a commercial `tenants` record exists
      let tenantId = appRow.tenant_id;
      if (!tenantId) {
        const companyName = extractString(s1, 'companyName');
        if (!companyName) {
          throw new BadRequestError('Company name is missing in Stage 1 payload');
        }

        const existingTenant = await client.query<{ id: string }>(
          `SELECT id FROM tenants WHERE LOWER(name) = LOWER($1) LIMIT 1`,
          [companyName],
        );

        if (existingTenant.rows[0]) {
          tenantId = existingTenant.rows[0].id;
        } else {
          // Fallback to creator user's name/email if PIC fields were omitted in legacy seeded payloads
          const creatorRes = await client.query<{ full_name: string; email: string }>(
            `SELECT full_name, email FROM users WHERE id = $1 LIMIT 1`,
            [appRow.created_by],
          );
          const creator = creatorRes.rows[0];

          const picName = extractString(s2, 'picName') ?? creator?.full_name ?? 'Tenant PIC';
          const picEmail = extractString(s2, 'picEmail') ?? creator?.email ?? 'pic@tenant.local';
          const picPhone = extractString(s2, 'picPhone') ?? '+62-800-0000-0000';
          const legalEntityType = extractString(s1, 'legalEntityType');
          const npwp = extractString(s1, 'npwp');
          const address = extractString(s1, 'address');

          const newTenantRes = await client.query<{ id: string }>(
            `
              INSERT INTO tenants (name, legal_entity_type, pic_name, pic_email, pic_phone, npwp, address)
              VALUES ($1, $2, $3, $4, $5, $6, $7)
              RETURNING id
            `,
            [companyName, legalEntityType, picName, picEmail, picPhone, npwp, address],
          );
          tenantId = newTenantRes.rows[0]!.id;

          await client.query(
            `
              INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
              VALUES ('TENANT', $1, 'CREATED', $2, $3::jsonb)
            `,
            [
              tenantId,
              user.id,
              JSON.stringify({
                name: companyName,
                sourceApplicationId: id,
              }),
            ],
          );
        }

        // If the creator is a client user without a tenant_id yet, link them cleanly
        await client.query(
          `UPDATE users SET tenant_id = $1, updated_at = NOW() WHERE id = $2 AND role = 'client' AND tenant_id IS NULL`,
          [tenantId, appRow.created_by],
        );
      }

      // 2. Compute contract terms & validate against shared LUNAS/TERMIN/DP rules
      const leaseMonthsRaw = Number(s2.desiredLeaseMonths);
      const leaseMonths =
        Number.isFinite(leaseMonthsRaw) && leaseMonthsRaw >= 1 && leaseMonthsRaw <= 60
          ? Math.round(leaseMonthsRaw)
          : 12;

      const startDate =
        parsed.startDate ?? extractString(s2, 'requestedMoveInDate') ?? todayIsoDate();
      const endDate = parsed.endDate ?? addMonthsToIsoDate(startDate, leaseMonths);

      const preferredSchemeRaw = extractString(s2, 'preferredScheme');
      const scheme: 'LUNAS' | 'TERMIN' | 'DP' =
        parsed.scheme ??
        (preferredSchemeRaw === 'LUNAS' ||
        preferredSchemeRaw === 'TERMIN' ||
        preferredSchemeRaw === 'DP'
          ? preferredSchemeRaw
          : 'TERMIN');

      const installmentCount =
        parsed.installmentCount ?? (scheme === 'LUNAS' ? 1 : scheme === 'TERMIN' ? 4 : 3);
      const dpPercentage = parsed.dpPercentage ?? (scheme === 'DP' ? 30 : 0);

      const assetAllocations = assetsRes.rows.map((asset) => {
        const overridePrice = parsed.assetPrices?.[asset.id];
        const agreedPriceIdr =
          overridePrice !== undefined
            ? overridePrice
            : Math.max(1_000_000, Number(asset.base_price_idr) * leaseMonths);
        return {
          assetId: asset.id,
          agreedPriceIdr,
        };
      });

      const computedTotalValue = assetAllocations.reduce((sum, a) => sum + a.agreedPriceIdr, 0);
      const totalValueIdr = parsed.totalValueIdr ?? computedTotalValue;

      const year = new Date().getUTCFullYear();
      const shortSuffix = id.slice(0, 6).toUpperCase();
      const contractNumber =
        parsed.contractNumber ?? `CTR/GKP-BDG/${year}/ONB-${shortSuffix}`;

      const validatedContract = createContractSchema.parse({
        contractNumber,
        tenantId,
        startDate,
        endDate,
        totalValueIdr,
        scheme,
        installmentCount,
        dpPercentage,
        utilitiesIncluded: parsed.utilitiesIncluded ?? false,
        status: 'DRAFT',
        notes:
          parsed.notes ??
          `Prepared from onboarding application ${id} (${assetsRes.rows.map((a) => a.code).join(', ')})`,
        assets: assetAllocations,
      });

      const contractInsert = await client.query<{ id: string }>(
        `
          INSERT INTO tenant_contracts (
            contract_number,
            tenant_id,
            start_date,
            end_date,
            total_value_idr,
            scheme,
            installment_count,
            dp_percentage,
            utilities_included,
            status,
            notes,
            created_by
          )
          VALUES ($1, $2, $3::date, $4::date, $5, $6, $7, $8, $9, 'DRAFT', $10, $11)
          RETURNING id
        `,
        [
          validatedContract.contractNumber,
          validatedContract.tenantId,
          validatedContract.startDate,
          validatedContract.endDate,
          validatedContract.totalValueIdr,
          validatedContract.scheme,
          validatedContract.installmentCount,
          validatedContract.dpPercentage.toFixed(2),
          validatedContract.utilitiesIncluded,
          validatedContract.notes ?? null,
          user.id,
        ],
      );

      createdContractId = contractInsert.rows[0]!.id;

      for (const alloc of validatedContract.assets) {
        await client.query(
          `
            INSERT INTO contract_assets (contract_id, asset_id, agreed_price_idr, is_active_allocation)
            VALUES ($1, $2, $3, FALSE)
          `,
          [createdContractId, alloc.assetId, alloc.agreedPriceIdr],
        );
      }

      await client.query(
        `
          UPDATE tenant_applications
          SET
            tenant_id = $1,
            contract_id = $2,
            status = 'CONTRACT_PENDING_SIGNATURE',
            reviewed_by = $3,
            updated_at = NOW()
          WHERE id = $4
        `,
        [tenantId, createdContractId, user.id, id],
      );

      await client.query(
        `
          INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
          VALUES ('CONTRACT', $1, 'CREATED', $2, $3::jsonb)
        `,
        [
          createdContractId,
          user.id,
          JSON.stringify({
            contractNumber: validatedContract.contractNumber,
            tenantId,
            sourceApplicationId: id,
            scheme: validatedContract.scheme,
            totalValueIdr: validatedContract.totalValueIdr,
          }),
        ],
      );

      await client.query(
        `
          INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
          VALUES ('APPLICATION', $1, 'CONTRACT_PREPARED', $2, $3::jsonb)
        `,
        [
          id,
          user.id,
          JSON.stringify({
            contractId: createdContractId,
            contractNumber: validatedContract.contractNumber,
            tenantId,
            status: 'CONTRACT_PENDING_SIGNATURE',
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

    const [loadedApp, contractDetail] = await Promise.all([
      fetchApplicationDetail(id),
      fetchContractDetail(createdContractId),
    ]);

    return c.json(
      {
        application: loadedApp!.detail,
        contract: contractDetail,
      },
      201,
    );
  },
);

/**
 * POST /api/applications/:id/activate
 * Admin-only: transitions CONTRACT_PENDING_SIGNATURE -> ACTIVE and delegates directly
 * to the Phase 2 transactional contract activation engine (`SELECT ... FOR UPDATE` room locking
 * + exact-IDR invoice generation).
 */
applicationsRouter.post('/:id/activate', requireAuth, requireRole(['admin']), async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid application ID UUID');
  }

  const user = c.get('user')!;
  const client = await pool.connect();

  let linkedContractId = '';
  let generatedInvoiceCount = 0;

  try {
    await client.query('BEGIN');

    const lockRes = await client.query<{
      id: string;
      status: string;
      contract_id: string | null;
      tenant_id: string | null;
    }>(
      `SELECT id, status, contract_id, tenant_id FROM tenant_applications WHERE id = $1 FOR UPDATE`,
      [id],
    );

    const appRow = lockRes.rows[0];
    if (!appRow) {
      throw new NotFoundError('Application not found');
    }
    if (appRow.status !== 'CONTRACT_PENDING_SIGNATURE') {
      throw new ConflictError(
        `Only CONTRACT_PENDING_SIGNATURE applications can be activated (current status: ${appRow.status})`,
      );
    }
    if (!appRow.contract_id) {
      throw new BadRequestError('Application does not have a prepared contract linked');
    }

    linkedContractId = appRow.contract_id;

    // Delegate directly to Phase 2 transactional contract activation engine
    const activated = await activateContractInTransaction(client, linkedContractId, user.id);
    generatedInvoiceCount = activated.generatedInvoiceIds.length;

    await client.query(
      `
        UPDATE tenant_applications
        SET
          status = 'ACTIVE',
          reviewed_by = $1,
          updated_at = NOW()
        WHERE id = $2
      `,
      [user.id, id],
    );

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('APPLICATION', $1, 'ACTIVATED', $2, $3::jsonb)
      `,
      [
        id,
        user.id,
        JSON.stringify({
          contractId: linkedContractId,
          contractNumber: activated.contractNumber,
          assetCodes: activated.assetCodes,
          generatedInvoiceCount,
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

  const [loadedApp, contractDetail] = await Promise.all([
    fetchApplicationDetail(id),
    fetchContractDetail(linkedContractId),
  ]);

  return c.json(
    {
      application: loadedApp!.detail,
      contract: contractDetail,
      generatedInvoiceCount,
    },
    200,
  );
});

// ==========================================
// 2. SECURE DOCUMENT STORAGE & RATE LIMITING
// ==========================================

/**
 * POST /api/applications/:id/documents/presign
 * Validates MIME & size, enforces rolling-window rate limit via `upload_rate_limits` (429),
 * and returns a short-lived MinIO presigned PUT URL + storageKey.
 */
applicationsRouter.post('/:id/documents/presign', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid application ID UUID');
  }

  const body = await c.req.json();
  const parsed = presignDocumentUploadSchema.parse(body);
  const user = c.get('user')!;

  if (user.role === 'internal') {
    throw new ForbiddenError('Internal role cannot upload onboarding documents');
  }

  const settings = await fetchOnboardingSettings();
  if (!settings.uploadLimits.allowedMimeTypes.includes(parsed.mimeType)) {
    throw new BadRequestError(`MIME type '${parsed.mimeType}' is not permitted`);
  }
  if (parsed.sizeBytes > settings.uploadLimits.maxFileSizeBytes) {
    throw new BadRequestError(
      `File exceeds maximum allowed size of ${settings.uploadLimits.maxFileSizeBytes} bytes`,
    );
  }

  const appCheck = await pool.query<{
    id: string;
    tenant_id: string | null;
    created_by: string;
    status: string;
  }>(
    `SELECT id, tenant_id, created_by, status FROM tenant_applications WHERE id = $1 LIMIT 1`,
    [id],
  );
  const appRow = appCheck.rows[0];
  if (!appRow) {
    throw new NotFoundError('Application not found');
  }
  assertApplicationAccess(user, appRow);

  if (appRow.status === 'ACTIVE' || appRow.status === 'CANCELLED' || appRow.status === 'REJECTED') {
    throw new ConflictError(`Cannot upload documents for application in status ${appRow.status}`);
  }

  // Enforce rolling 1-hour upload rate limit in `upload_rate_limits`
  const maxUploadsPerHour = settings.uploadLimits.maxUploadsPerHour;
  const client = await pool.connect();
  let currentCount = 0;
  let retryAfterSeconds = 0;

  try {
    await client.query('BEGIN');

    const rlRes = await client.query<{ window_start: Date; upload_count: number }>(
      `SELECT window_start, upload_count FROM upload_rate_limits WHERE user_id = $1 FOR UPDATE`,
      [user.id],
    );

    const nowMs = Date.now();
    const windowMs = 60 * 60 * 1000; // 1 hour rolling window
    const existingRl = rlRes.rows[0];

    if (!existingRl) {
      currentCount = 1;
      await client.query(
        `INSERT INTO upload_rate_limits (user_id, window_start, upload_count) VALUES ($1, NOW(), 1)`,
        [user.id],
      );
    } else {
      const elapsedMs = nowMs - existingRl.window_start.getTime();
      if (elapsedMs >= windowMs) {
        currentCount = 1;
        await client.query(
          `UPDATE upload_rate_limits SET window_start = NOW(), upload_count = 1 WHERE user_id = $1`,
          [user.id],
        );
      } else if (existingRl.upload_count >= maxUploadsPerHour) {
        retryAfterSeconds = Math.max(1, Math.ceil((windowMs - elapsedMs) / 1000));
        await client.query('ROLLBACK');
        c.header('Retry-After', String(retryAfterSeconds));
        throw new TooManyRequestsError(
          `Upload rate limit exceeded (${maxUploadsPerHour} uploads/hour). Please retry in ${retryAfterSeconds}s.`,
          {
            limit: maxUploadsPerHour,
            windowSeconds: 3600,
            retryAfterSeconds,
          },
        );
      } else {
        currentCount = existingRl.upload_count + 1;
        await client.query(
          `UPDATE upload_rate_limits SET upload_count = $1 WHERE user_id = $2`,
          [currentCount, user.id],
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    if (!(err instanceof TooManyRequestsError)) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    throw err;
  } finally {
    client.release();
  }

  const presigned = await createPresignedDocumentUploadUrl({
    applicationId: id,
    documentType: parsed.documentType,
    originalFilename: parsed.originalFilename,
    mimeType: parsed.mimeType,
  });

  return c.json(
    {
      uploadUrl: presigned.uploadUrl,
      storageKey: presigned.storageKey,
      expiresInSeconds: presigned.expiresInSeconds,
      rateLimit: {
        used: currentCount,
        limit: maxUploadsPerHour,
        remaining: Math.max(0, maxUploadsPerHour - currentCount),
      },
    },
    200,
  );
});

/**
 * POST /api/applications/:id/documents
 * Registers uploaded document metadata in `tenant_application_documents` and logs to `audit_logs`.
 */
applicationsRouter.post('/:id/documents', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!uuidSchema.safeParse(id).success) {
    throw new BadRequestError('Invalid application ID UUID');
  }

  const body = await c.req.json();
  const parsed = registerApplicationDocumentBodySchema.parse(body);
  const user = c.get('user')!;

  if (user.role === 'internal') {
    throw new ForbiddenError('Internal role cannot register onboarding documents');
  }

  if (!parsed.storageKey.startsWith(`onboarding/${id}/`)) {
    throw new BadRequestError('Invalid storageKey prefix for this application');
  }

  const appCheck = await pool.query<{
    id: string;
    tenant_id: string | null;
    created_by: string;
    status: string;
  }>(
    `SELECT id, tenant_id, created_by, status FROM tenant_applications WHERE id = $1 LIMIT 1`,
    [id],
  );
  const appRow = appCheck.rows[0];
  if (!appRow) {
    throw new NotFoundError('Application not found');
  }
  assertApplicationAccess(user, appRow);

  if (appRow.status === 'ACTIVE' || appRow.status === 'CANCELLED' || appRow.status === 'REJECTED') {
    throw new ConflictError(`Cannot attach documents to application in status ${appRow.status}`);
  }

  const client = await pool.connect();
  let createdDocId = '';
  try {
    await client.query('BEGIN');

    const insertRes = await client.query<{ id: string }>(
      `
        INSERT INTO tenant_application_documents (
          application_id,
          document_type,
          storage_key,
          original_filename,
          mime_type,
          size_bytes,
          verification_status,
          uploaded_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7)
        RETURNING id
      `,
      [
        id,
        parsed.documentType,
        parsed.storageKey,
        parsed.originalFilename,
        parsed.mimeType,
        parsed.sizeBytes,
        user.id,
      ],
    );
    createdDocId = insertRes.rows[0]!.id;

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('APPLICATION', $1, 'DOC_UPLOADED', $2, $3::jsonb)
      `,
      [
        id,
        user.id,
        JSON.stringify({
          documentId: createdDocId,
          documentType: parsed.documentType,
          originalFilename: parsed.originalFilename,
          mimeType: parsed.mimeType,
          sizeBytes: parsed.sizeBytes,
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

  const loaded = await fetchApplicationDetail(id);
  const doc = loaded?.detail.documents.find((d) => d.id === createdDocId) ?? null;

  return c.json({ document: doc }, 201);
});

/**
 * GET /api/applications/:id/documents/:docId/download
 * Enforces strict RBAC / tenant ownership check and returns a short-lived MinIO presigned GET URL.
 */
applicationsRouter.get('/:id/documents/:docId/download', requireAuth, async (c) => {
  const id = c.req.param('id');
  const docId = c.req.param('docId');
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(docId).success) {
    throw new BadRequestError('Invalid application or document UUID');
  }

  const user = c.get('user')!;
  const res = await pool.query<{
    doc_id: string;
    storage_key: string;
    original_filename: string;
    mime_type: string;
    tenant_id: string | null;
    created_by: string;
  }>(
    `
      SELECT
        d.id AS doc_id,
        d.storage_key,
        d.original_filename,
        d.mime_type,
        ta.tenant_id,
        ta.created_by
      FROM tenant_application_documents d
      INNER JOIN tenant_applications ta ON ta.id = d.application_id
      WHERE d.id = $1 AND d.application_id = $2
      LIMIT 1
    `,
    [docId, id],
  );

  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Application document not found');
  }

  assertApplicationAccess(user, row);

  const signed = await createPresignedDocumentDownloadUrl({
    storageKey: row.storage_key,
    originalFilename: row.original_filename,
  });

  return c.json(
    {
      downloadUrl: signed.downloadUrl,
      expiresInSeconds: signed.expiresInSeconds,
      originalFilename: row.original_filename,
      mimeType: row.mime_type,
    },
    200,
  );
});

/**
 * PATCH /api/applications/:id/documents/:docId/verify
 * Admin-only verification transition (`PENDING` -> `VALID` | `REVISION_REQUIRED` with reviewerNotes).
 */
applicationsRouter.patch(
  '/:id/documents/:docId/verify',
  requireAuth,
  requireRole(['admin']),
  async (c) => {
    const id = c.req.param('id');
    const docId = c.req.param('docId');
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(docId).success) {
      throw new BadRequestError('Invalid application or document UUID');
    }

    const body = await c.req.json();
    const parsed = verifyApplicationDocumentSchema.parse(body);
    const user = c.get('user')!;

    if (
      parsed.verificationStatus === 'REVISION_REQUIRED' &&
      (!parsed.reviewerNotes || parsed.reviewerNotes.trim().length < 3)
    ) {
      throw new BadRequestError(
        'reviewerNotes (min 3 characters) is required when requesting a document revision',
      );
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const docRes = await client.query<{
        id: string;
        document_type: string;
        original_filename: string;
        verification_status: string;
      }>(
        `
          SELECT id, document_type, original_filename, verification_status
          FROM tenant_application_documents
          WHERE id = $1 AND application_id = $2
          FOR UPDATE
        `,
        [docId, id],
      );

      const doc = docRes.rows[0];
      if (!doc) {
        throw new NotFoundError('Application document not found');
      }

      await client.query(
        `
          UPDATE tenant_application_documents
          SET
            verification_status = $1,
            reviewer_notes = $2,
            reviewed_by = $3,
            updated_at = NOW()
          WHERE id = $4
        `,
        [parsed.verificationStatus, parsed.reviewerNotes ?? null, user.id, docId],
      );

      await client.query(
        `
          INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
          VALUES ('APPLICATION', $1, $2, $3, $4::jsonb)
        `,
        [
          id,
          parsed.verificationStatus === 'VALID' ? 'DOC_VERIFIED' : 'DOC_REVISION_REQUESTED',
          user.id,
          JSON.stringify({
            documentId: docId,
            documentType: doc.document_type,
            originalFilename: doc.original_filename,
            previousStatus: doc.verification_status,
            verificationStatus: parsed.verificationStatus,
            reviewerNotes: parsed.reviewerNotes ?? null,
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

    const loaded = await fetchApplicationDetail(id);
    const updatedDoc = loaded?.detail.documents.find((d) => d.id === docId) ?? null;
    return c.json({ document: updatedDoc }, 200);
  },
);

/**
 * DELETE /api/applications/:id/documents/:docId
 * Removes MinIO object + DB row (blocked once application is ACTIVE).
 */
applicationsRouter.delete('/:id/documents/:docId', requireAuth, async (c) => {
  const id = c.req.param('id');
  const docId = c.req.param('docId');
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(docId).success) {
    throw new BadRequestError('Invalid application or document UUID');
  }

  const user = c.get('user')!;
  if (user.role === 'internal') {
    throw new ForbiddenError('Internal role cannot delete onboarding documents');
  }

  const client = await pool.connect();
  let storageKeyToDelete = '';

  try {
    await client.query('BEGIN');

    const res = await client.query<{
      doc_id: string;
      storage_key: string;
      document_type: string;
      original_filename: string;
      app_status: string;
      tenant_id: string | null;
      created_by: string;
    }>(
      `
        SELECT
          d.id AS doc_id,
          d.storage_key,
          d.document_type,
          d.original_filename,
          ta.status AS app_status,
          ta.tenant_id,
          ta.created_by
        FROM tenant_application_documents d
        INNER JOIN tenant_applications ta ON ta.id = d.application_id
        WHERE d.id = $1 AND d.application_id = $2
        FOR UPDATE OF d
      `,
      [docId, id],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundError('Application document not found');
    }

    assertApplicationAccess(user, row);

    if (row.app_status === 'ACTIVE') {
      throw new ConflictError('Documents cannot be deleted once an application is ACTIVE');
    }

    storageKeyToDelete = row.storage_key;

    await client.query(`DELETE FROM tenant_application_documents WHERE id = $1`, [docId]);

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('APPLICATION', $1, 'DOC_DELETED', $2, $3::jsonb)
      `,
      [
        id,
        user.id,
        JSON.stringify({
          documentId: docId,
          documentType: row.document_type,
          originalFilename: row.original_filename,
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

  try {
    await deleteObjectFromMinio(storageKeyToDelete);
  } catch (err) {
    // Log but don't fail if MinIO object was already absent
    console.warn('[storage] Failed to delete MinIO object:', storageKeyToDelete, err);
  }

  return c.json({ ok: true, deletedId: docId }, 200);
});

// ==========================================
// 3. ONBOARDING SETTINGS ROUTES
// ==========================================

onboardingSettingsRouter.get('/settings', requireAuth, async (c) => {
  const settings = await fetchOnboardingSettings();
  return c.json({ settings }, 200);
});

onboardingSettingsRouter.patch('/settings', requireAuth, requireRole(['admin']), async (c) => {
  const body = await c.req.json();
  const parsed = updateOnboardingSettingsSchema.parse(body);
  const user = c.get('user')!;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (parsed.requiredDocuments) {
      await client.query(
        `
          INSERT INTO tenant_onboarding_settings (setting_key, setting_value, updated_by, updated_at)
          VALUES ('required_documents', $1::jsonb, $2, NOW())
          ON CONFLICT (setting_key) DO UPDATE
          SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()
        `,
        [JSON.stringify(parsed.requiredDocuments), user.id],
      );
    }

    if (parsed.uploadLimits) {
      await client.query(
        `
          INSERT INTO tenant_onboarding_settings (setting_key, setting_value, updated_by, updated_at)
          VALUES ('upload_limits', $1::jsonb, $2, NOW())
          ON CONFLICT (setting_key) DO UPDATE
          SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()
        `,
        [JSON.stringify(parsed.uploadLimits), user.id],
      );
    }

    await client.query(
      `
        INSERT INTO audit_logs (entity_type, entity_id, action, actor_id, details)
        VALUES ('APPLICATION', $1, 'SETTINGS_UPDATED', $2, $3::jsonb)
      `,
      [
        user.id,
        user.id,
        JSON.stringify({
          updatedKeys: [
            ...(parsed.requiredDocuments ? ['required_documents'] : []),
            ...(parsed.uploadLimits ? ['upload_limits'] : []),
          ],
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

  const settings = await fetchOnboardingSettings();
  return c.json({ settings }, 200);
});
