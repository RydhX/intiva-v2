import type { SpatialStatus } from '../enums.js';

export interface StatusToken {
  readonly key: SpatialStatus;
  readonly label: string;
  readonly badge: {
    readonly bg: string;
    readonly text: string;
    readonly border: string;
  };
  readonly map: {
    readonly fill: string;
    readonly fillOpacity: number;
    readonly stroke: string;
    readonly strokeWidth: number;
  };
}

/**
 * Exact semantic status tokens synced 1:1 between UI badges and MapLibre GL paint layers.
 * Source of truth: docs/DESIGN_SYSTEM.md §4.
 */
export const STATUS_TOKENS: Readonly<Record<SpatialStatus, StatusToken>> = {
  AVAILABLE: {
    key: 'AVAILABLE',
    label: 'Available',
    badge: {
      bg: '#ECFDF5',
      text: '#047857',
      border: '#A7F3D0',
    },
    map: {
      fill: '#10B981',
      fillOpacity: 0.35,
      stroke: '#059669',
      strokeWidth: 2,
    },
  },
  OCCUPIED: {
    key: 'OCCUPIED',
    label: 'Occupied',
    badge: {
      bg: '#EFF6FF',
      text: '#1D4ED8',
      border: '#BFDBFE',
    },
    map: {
      fill: '#3B82F6',
      fillOpacity: 0.35,
      stroke: '#2563EB',
      strokeWidth: 2,
    },
  },
  EXPIRING_SOON: {
    key: 'EXPIRING_SOON',
    label: 'Expiring Soon',
    badge: {
      bg: '#FFFBEB',
      text: '#B45309',
      border: '#FDE68A',
    },
    map: {
      fill: '#F59E0B',
      fillOpacity: 0.35,
      stroke: '#D97706',
      strokeWidth: 2,
    },
  },
  MAINTENANCE: {
    key: 'MAINTENANCE',
    label: 'Maintenance',
    badge: {
      bg: '#FEF2F2',
      text: '#B91C1C',
      border: '#FECACA',
    },
    map: {
      fill: '#EF4444',
      fillOpacity: 0.35,
      stroke: '#DC2626',
      strokeWidth: 2,
    },
  },
  RETIRED: {
    key: 'RETIRED',
    label: 'Retired',
    badge: {
      bg: '#F1F5F9',
      text: '#475569',
      border: '#CBD5E1',
    },
    map: {
      fill: '#94A3B8',
      fillOpacity: 0.35,
      stroke: '#64748B',
      strokeWidth: 2,
    },
  },
  INACTIVE: {
    key: 'INACTIVE',
    label: 'Inactive',
    badge: {
      bg: '#F1F5F9',
      text: '#475569',
      border: '#CBD5E1',
    },
    map: {
      fill: '#94A3B8',
      fillOpacity: 0.35,
      stroke: '#64748B',
      strokeWidth: 2,
    },
  },
} as const;

export const EXPIRING_SOON_THRESHOLD_DAYS = 30;

/**
 * Resolves the MapLibre GL `match` expression stops for fill or stroke colors directly
 * from `STATUS_TOKENS`, ensuring UI badges and map layers never diverge.
 */
export function buildMapLibreStatusColorExpression(
  property: 'fill' | 'stroke',
  featureProperty = 'displayStatus',
): unknown[] {
  const expr: unknown[] = ['match', ['get', featureProperty]];
  for (const token of Object.values(STATUS_TOKENS)) {
    expr.push(token.key, token.map[property]);
  }
  expr.push(STATUS_TOKENS.INACTIVE.map[property]);
  return expr;
}
