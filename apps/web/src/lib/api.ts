import type {
  AccountItem,
  ApplicationDetailResponse,
  ApplicationDocumentDto,
  ApplicationListItem,
  AssetActivityItem,
  AssetDetailResponse,
  AssetListItem,
  AuditLogItem,
  AuthUser,
  ContractDetailResponse,
  ContractListItem,
  CreateApplicationInput,
  CreateAssetActivityBody,
  CreateAssetInput,
  CreateContractInput,
  CreateTenantInput,
  CreateUserInput,
  DashboardOverviewResponse,
  FloorGeoJsonResponse,
  FloorplanResponse,
  InvoiceDetailResponse,
  InvoiceListItem,
  LocationTreeNode,
  LoginInput,
  NotificationsResponse,
  OnboardingSettingsDto,
  PaymentDto,
  PrepareContractFromApplicationInput,
  PresignDocumentUploadInput,
  RecordPaymentBody,
  RegisterApplicationDocumentBody,
  ReviewApplicationInput,
  SubmitApplicationInput,
  SvgImportResponse,
  TenantDetailResponse,
  TenantListItem,
  TerminateContractInput,
  UpdateAccountStatusInput,
  UpdateApplicationStageInput,
  UpdateAssetInput,
  UpdateContractInput,
  UpdateOnboardingSettingsInput,
  UpdateTenantInput,
  VerifyApplicationDocumentInput,
} from '@intiva/shared';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let code = 'REQUEST_FAILED';
    let message = `Request failed (${res.status})`;
    let details: unknown;
    try {
      const data = (await res.json()) as {
        error?: { code?: string; message?: string; details?: unknown };
      };
      if (data.error) {
        code = data.error.code ?? code;
        message = data.error.message ?? message;
        details = data.error.details;
      }
    } catch {
      // Non-JSON error body
    }
    throw new ApiClientError(res.status, code, message, details);
  }

  return (await res.json()) as T;
}

export interface AssetListResponse {
  items: AssetListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    available: number;
    occupied: number;
    expiringSoon: number;
    maintenance: number;
    retired: number;
    totalAreaSqm: number;
  };
}

export interface AssetListFilters {
  buildingId?: string;
  floorId?: string;
  category?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface TenantListResponse {
  items: TenantListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ContractListResponse {
  items: ContractListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    active: number;
    expiringSoon: number;
    draft: number;
    completed: number;
    terminated: number;
    activeValueIdr: number;
  };
}

export interface InvoiceListResponse {
  items: InvoiceListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    totalCount: number;
    issuedCount: number;
    partialCount: number;
    paidCount: number;
    overdueCount: number;
    totalInvoicedIdr: number;
    totalPaidIdr: number;
    totalOutstandingIdr: number;
    overdueAmountIdr: number;
  };
}

export interface ApplicationListResponse {
  items: ApplicationListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    draft: number;
    inquiry: number;
    contractPendingSignature: number;
    active: number;
    paused: number;
    rejected: number;
    cancelled: number;
  };
}

export interface AccountListResponse {
  items: AccountItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    admins: number;
    internals: number;
    clients: number;
    suspended: number;
  };
}

export interface AuditLogListResponse {
  items: AuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  facets: {
    entityTypes: string[];
    actions: string[];
  };
}

export const api = {
  // --- Auth ---
  login(payload: LoginInput) {
    return requestJson<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  logout() {
    return requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    });
  },
  me() {
    return requestJson<{ user: AuthUser }>('/api/auth/me');
  },

  // --- Spatial & Locations ---
  getLocationsTree() {
    return requestJson<{ tree: LocationTreeNode[] }>('/api/locations/tree');
  },
  getFloorplan(floorId: string) {
    return requestJson<FloorplanResponse>(`/api/spatial/floors/${floorId}/floorplan`);
  },
  getFloorGeoJson(floorId: string) {
    return requestJson<FloorGeoJsonResponse>(`/api/spatial/floors/${floorId}/geojson`);
  },
  importFloorSvg(
    floorId: string,
    params: {
      file: File;
      replaceUnallocated?: boolean;
      defaultSubType?: string;
      defaultBasePriceIdr?: number;
    },
  ) {
    const form = new FormData();
    form.append('file', params.file);
    form.append('replaceUnallocated', String(params.replaceUnallocated ?? true));
    if (params.defaultSubType) {
      form.append('defaultSubType', params.defaultSubType);
    }
    if (params.defaultBasePriceIdr !== undefined) {
      form.append('defaultBasePriceIdr', String(params.defaultBasePriceIdr));
    }
    return requestJson<SvgImportResponse>(`/api/locations/${floorId}/import-svg`, {
      method: 'POST',
      body: form,
    });
  },

  // --- Polymorphic Assets ---
  listAssets(filters: AssetListFilters = {}) {
    const params = new URLSearchParams();
    if (filters.buildingId) params.set('buildingId', filters.buildingId);
    if (filters.floorId) params.set('floorId', filters.floorId);
    if (filters.category) params.set('category', filters.category);
    if (filters.status) params.set('status', filters.status);
    if (filters.search) params.set('search', filters.search);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const qs = params.toString();
    return requestJson<AssetListResponse>(`/api/assets${qs ? `?${qs}` : ''}`);
  },
  getAsset(id: string) {
    return requestJson<{ asset: AssetDetailResponse }>(`/api/assets/${id}`);
  },
  createAsset(payload: CreateAssetInput) {
    return requestJson<{ asset: AssetDetailResponse }>('/api/assets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateAsset(id: string, payload: UpdateAssetInput) {
    return requestJson<{ asset: AssetDetailResponse }>(`/api/assets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  addAssetActivity(id: string, payload: CreateAssetActivityBody) {
    return requestJson<{ activity: AssetActivityItem }>(`/api/assets/${id}/activities`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // --- Phase 2: Executive Dashboard ---
  getDashboardOverview() {
    return requestJson<DashboardOverviewResponse>('/api/dashboard/overview');
  },

  // --- Phase 2: Tenants ---
  listTenants(filters: { search?: string; legalEntityType?: string; page?: number; pageSize?: number } = {}) {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.legalEntityType) params.set('legalEntityType', filters.legalEntityType);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const qs = params.toString();
    return requestJson<TenantListResponse>(`/api/tenants${qs ? `?${qs}` : ''}`);
  },
  getTenant(id: string) {
    return requestJson<{ tenant: TenantDetailResponse }>(`/api/tenants/${id}`);
  },
  createTenant(payload: CreateTenantInput) {
    return requestJson<{ tenant: TenantDetailResponse }>('/api/tenants', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateTenant(id: string, payload: UpdateTenantInput) {
    return requestJson<{ tenant: TenantDetailResponse }>(`/api/tenants/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  // --- Phase 2: Contracts ---
  listContracts(
    filters: { status?: string; tenantId?: string; search?: string; page?: number; pageSize?: number } = {},
  ) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.tenantId) params.set('tenantId', filters.tenantId);
    if (filters.search) params.set('search', filters.search);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const qs = params.toString();
    return requestJson<ContractListResponse>(`/api/contracts${qs ? `?${qs}` : ''}`);
  },
  getContract(id: string) {
    return requestJson<{ contract: ContractDetailResponse }>(`/api/contracts/${id}`);
  },
  createContract(payload: CreateContractInput) {
    return requestJson<{ contract: ContractDetailResponse }>('/api/contracts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateContract(id: string, payload: UpdateContractInput) {
    return requestJson<{ contract: ContractDetailResponse }>(`/api/contracts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  activateContract(id: string) {
    return requestJson<{ contract: ContractDetailResponse; generatedInvoiceCount: number }>(
      `/api/contracts/${id}/activate`,
      { method: 'POST' },
    );
  },
  terminateContract(id: string, payload: Partial<TerminateContractInput> = {}) {
    return requestJson<{ contract: ContractDetailResponse }>(`/api/contracts/${id}/terminate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getContractPdfUrl(id: string) {
    return `/api/contracts/${id}/pdf`;
  },

  // --- Phase 2: Billing & Payments ---
  listInvoices(
    filters: {
      status?: string;
      contractId?: string;
      tenantId?: string;
      search?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.contractId) params.set('contractId', filters.contractId);
    if (filters.tenantId) params.set('tenantId', filters.tenantId);
    if (filters.search) params.set('search', filters.search);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const qs = params.toString();
    return requestJson<InvoiceListResponse>(`/api/invoices${qs ? `?${qs}` : ''}`);
  },
  getInvoice(id: string) {
    return requestJson<{ invoice: InvoiceDetailResponse }>(`/api/invoices/${id}`);
  },
  recordPayment(invoiceId: string, payload: RecordPaymentBody) {
    return requestJson<{ payment: PaymentDto | null; invoice: InvoiceDetailResponse }>(
      `/api/invoices/${invoiceId}/payments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },
  getInvoicePdfUrl(id: string) {
    return `/api/invoices/${id}/pdf`;
  },

  // --- Phase 3: Tenant Onboarding & Documents ---
  listApplications(
    filters: { status?: string; search?: string; page?: number; pageSize?: number } = {},
  ) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.search) params.set('search', filters.search);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const qs = params.toString();
    return requestJson<ApplicationListResponse>(`/api/applications${qs ? `?${qs}` : ''}`);
  },
  getApplication(id: string) {
    return requestJson<{ application: ApplicationDetailResponse }>(`/api/applications/${id}`);
  },
  createApplication(payload: Partial<CreateApplicationInput> = {}) {
    return requestJson<{ application: ApplicationDetailResponse }>('/api/applications', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateApplicationStage(id: string, payload: UpdateApplicationStageInput) {
    return requestJson<{ application: ApplicationDetailResponse }>(
      `/api/applications/${id}/stage`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },
  submitApplication(id: string, payload: SubmitApplicationInput = {}) {
    return requestJson<{ application: ApplicationDetailResponse }>(
      `/api/applications/${id}/submit`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },
  reviewApplication(id: string, payload: ReviewApplicationInput) {
    return requestJson<{ application: ApplicationDetailResponse }>(
      `/api/applications/${id}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },
  prepareContractFromApplication(
    id: string,
    payload: PrepareContractFromApplicationInput = {},
  ) {
    return requestJson<{
      application: ApplicationDetailResponse;
      contract: ContractDetailResponse;
    }>(`/api/applications/${id}/prepare-contract`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  activateApplication(id: string) {
    return requestJson<{
      application: ApplicationDetailResponse;
      contract: ContractDetailResponse;
      generatedInvoiceCount: number;
    }>(`/api/applications/${id}/activate`, {
      method: 'POST',
    });
  },
  presignDocumentUpload(applicationId: string, payload: PresignDocumentUploadInput) {
    return requestJson<{
      uploadUrl: string;
      storageKey: string;
      expiresInSeconds: number;
      rateLimit: { used: number; limit: number; remaining: number };
    }>(`/api/applications/${applicationId}/documents/presign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  registerApplicationDocument(applicationId: string, payload: RegisterApplicationDocumentBody) {
    return requestJson<{ document: ApplicationDocumentDto }>(
      `/api/applications/${applicationId}/documents`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },
  getDocumentDownloadUrl(applicationId: string, docId: string) {
    return requestJson<{
      downloadUrl: string;
      expiresInSeconds: number;
      originalFilename: string;
      mimeType: string;
    }>(`/api/applications/${applicationId}/documents/${docId}/download`);
  },
  verifyApplicationDocument(
    applicationId: string,
    docId: string,
    payload: VerifyApplicationDocumentInput,
  ) {
    return requestJson<{ document: ApplicationDocumentDto }>(
      `/api/applications/${applicationId}/documents/${docId}/verify`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },
  deleteApplicationDocument(applicationId: string, docId: string) {
    return requestJson<{ ok: boolean; deletedId: string }>(
      `/api/applications/${applicationId}/documents/${docId}`,
      { method: 'DELETE' },
    );
  },
  getOnboardingSettings() {
    return requestJson<{ settings: OnboardingSettingsDto }>('/api/onboarding/settings');
  },
  updateOnboardingSettings(payload: UpdateOnboardingSettingsInput) {
    return requestJson<{ settings: OnboardingSettingsDto }>('/api/onboarding/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  // --- Phase 3: Admin Accounts, Audit Logs & Notifications ---
  listAccounts(
    filters: {
      role?: string;
      isSuspended?: boolean;
      search?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const params = new URLSearchParams();
    if (filters.role) params.set('role', filters.role);
    if (filters.isSuspended !== undefined) params.set('isSuspended', String(filters.isSuspended));
    if (filters.search) params.set('search', filters.search);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const qs = params.toString();
    return requestJson<AccountListResponse>(`/api/accounts${qs ? `?${qs}` : ''}`);
  },
  createAccount(payload: CreateUserInput) {
    return requestJson<{ account: AccountItem }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateAccountStatus(id: string, payload: UpdateAccountStatusInput) {
    return requestJson<{ account: AccountItem; revokedSessionsCount: number }>(
      `/api/accounts/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },
  listAuditLogs(
    filters: {
      entityType?: string;
      action?: string;
      actorId?: string;
      search?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const params = new URLSearchParams();
    if (filters.entityType) params.set('entityType', filters.entityType);
    if (filters.action) params.set('action', filters.action);
    if (filters.actorId) params.set('actorId', filters.actorId);
    if (filters.search) params.set('search', filters.search);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const qs = params.toString();
    return requestJson<AuditLogListResponse>(`/api/audit-logs${qs ? `?${qs}` : ''}`);
  },
  getNotifications() {
    return requestJson<NotificationsResponse>('/api/notifications');
  },
};
