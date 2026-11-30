/**
 * INTIVA v2 — Deterministic Numeric & Domain Formatters (IDR, m², Dates, Percentages)
 * Designed to pair with `JetBrains Mono` + `tabular-nums`.
 */

const idNumberFormatter = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 0,
});

const areaNumberFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});

const percentFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export interface FormatIdrOptions {
  /** Include "Rp " prefix (default: true). */
  prefix?: boolean;
  /** Compact representation e.g. "Rp 1,25 M" (default: false). */
  compact?: boolean;
}

/**
 * Formats an integer IDR amount using Indonesian thousand separators:
 * `formatIdr(45000000)` -> `"Rp 45.000.000"`
 */
export function formatIdr(
  amount: number | bigint | string | null | undefined,
  options: FormatIdrOptions = {},
): string {
  const { prefix = true, compact = false } = options;

  if (amount === null || amount === undefined || amount === '') {
    return prefix ? 'Rp 0' : '0';
  }

  const numeric = typeof amount === 'bigint' ? Number(amount) : Number(amount);
  if (!Number.isFinite(numeric)) {
    return prefix ? 'Rp 0' : '0';
  }

  const sign = numeric < 0 ? '-' : '';
  const abs = Math.abs(numeric);

  if (compact) {
    if (abs >= 1_000_000_000) {
      const val = (abs / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
      return `${sign}${prefix ? 'Rp ' : ''}${val} M`;
    }
    if (abs >= 1_000_000) {
      const val = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
      return `${sign}${prefix ? 'Rp ' : ''}${val} jt`;
    }
  }

  const formatted = idNumberFormatter.format(Math.round(abs));
  return `${sign}${prefix ? 'Rp ' : ''}${formatted}`;
}

export interface FormatAreaOptions {
  /** Include " m²" suffix (default: true). */
  unit?: boolean;
  /** Minimum fraction digits (default: 1). */
  minimumFractionDigits?: number;
  /** Maximum fraction digits (default: 2). */
  maximumFractionDigits?: number;
}

/**
 * Formats a floor/unit area in square meters:
 * `formatAreaSqm(124.5)` -> `"124.5 m²"`
 */
export function formatAreaSqm(
  area: number | string | null | undefined,
  options: FormatAreaOptions = {},
): string {
  const { unit = true, minimumFractionDigits, maximumFractionDigits } = options;

  if (area === null || area === undefined || area === '') {
    return unit ? '0.0 m²' : '0.0';
  }

  const numeric = Number(area);
  if (!Number.isFinite(numeric)) {
    return unit ? '0.0 m²' : '0.0';
  }

  const formatter =
    minimumFractionDigits !== undefined || maximumFractionDigits !== undefined
      ? new Intl.NumberFormat('en-US', {
          minimumFractionDigits: minimumFractionDigits ?? 1,
          maximumFractionDigits: maximumFractionDigits ?? 2,
        })
      : areaNumberFormatter;

  const formatted = formatter.format(numeric);
  return unit ? `${formatted} m²` : formatted;
}

/**
 * Formats a percentage value (0–100):
 * `formatPercent(83.33)` -> `"83.3%"`
 */
export function formatPercent(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '0%';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0%';
  return `${percentFormatter.format(numeric)}%`;
}

/**
 * Formats an ISO date string or Date to concise architectural ISO/short date:
 * `formatDateShort('2026-12-15')` -> `"15 Dec 2026"`
 */
export function formatDateShort(date: Date | string | null | undefined): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}
