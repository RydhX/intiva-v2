import type {
  AssetActivityItem,
  AssetDetailResponse,
  AssetListItem,
  AuthUser,
  CreateAssetActivityBody,
  CreateAssetInput,
  FloorGeoJsonResponse,
  GeoBbox,
  LocationTreeNode,
  LoginInput,
  SvgAnchorPoint,
  SvgImportResponse,
  UpdateAssetInput,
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
  getFloorGeoJson(floorId: string) {
    return requestJson<FloorGeoJsonResponse>(`/api/spatial/floors/${floorId}/geojson`);
  },
  importFloorSvg(
    floorId: string,
    params: {
      file: File;
      bbox?: GeoBbox;
      anchors?: SvgAnchorPoint[];
      defaultSubType?: string;
      defaultBasePriceIdr?: number;
    },
  ) {
    const form = new FormData();
    form.append('file', params.file);
    if (params.bbox) {
      form.append('bbox', JSON.stringify(params.bbox));
    }
    if (params.anchors && params.anchors.length >= 2) {
      form.append('anchors', JSON.stringify(params.anchors));
    }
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
};
