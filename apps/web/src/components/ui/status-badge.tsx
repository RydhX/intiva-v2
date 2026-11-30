import { STATUS_TOKENS, type SpatialStatus } from '@intiva/shared';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: SpatialStatus;
  label?: string;
  showDot?: boolean;
}

/**
 * Semantic status pill driven 1:1 from `@intiva/shared` `STATUS_TOKENS`.
 * Guaranteed never to diverge from MapLibre GL polygon paint layers.
 */
export function StatusBadge({
  status,
  label,
  showDot = true,
  className,
  style,
  ...props
}: StatusBadgeProps) {
  const token = STATUS_TOKENS[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 tracking-[0.02em] whitespace-nowrap tabular-nums',
        className,
      )}
      style={{
        backgroundColor: token.badge.bg,
        color: token.badge.text,
        borderColor: token.badge.border,
        ...style,
      }}
      {...props}
    >
      {showDot && (
        <span
          aria-hidden="true"
          className="inline-block size-1.5 rounded-full shrink-0"
          style={{ backgroundColor: token.map.stroke }}
        />
      )}
      <span>{label ?? token.label}</span>
    </span>
  );
}

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'outline' | 'accent';
}

export function Badge({ variant = 'neutral', className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap tabular-nums',
        variant === 'neutral' &&
          'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
        variant === 'outline' &&
          'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-strong)]',
        variant === 'accent' &&
          'bg-[var(--brand-accent)]/10 text-[var(--brand-accent)] border-[var(--brand-accent)]/25',
        className,
      )}
      {...props}
    />
  );
}

export type CommercialStatusKey =
  | 'DRAFT'
  | 'ACTIVE'
  | 'EXPIRING_SOON'
  | 'COMPLETED'
  | 'TERMINATED'
  | 'ISSUED'
  | 'PARTIAL'
  | 'PAID'
  | 'OVERDUE'
  | 'VOID';

const COMMERCIAL_STATUS_STYLES: Record<
  CommercialStatusKey,
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  ACTIVE: {
    label: 'Active',
    bg: 'var(--status-occupied-bg)',
    text: 'var(--status-occupied-text)',
    border: 'var(--status-occupied-border)',
    dot: 'var(--status-occupied-stroke)',
  },
  EXPIRING_SOON: {
    label: 'Expiring Soon',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-stroke)',
  },
  DRAFT: {
    label: 'Draft',
    bg: 'var(--status-retired-bg)',
    text: 'var(--status-retired-text)',
    border: 'var(--status-retired-border)',
    dot: 'var(--status-retired-stroke)',
  },
  COMPLETED: {
    label: 'Completed',
    bg: 'var(--status-available-bg)',
    text: 'var(--status-available-text)',
    border: 'var(--status-available-border)',
    dot: 'var(--status-available-stroke)',
  },
  TERMINATED: {
    label: 'Terminated',
    bg: 'var(--status-maintenance-bg)',
    text: 'var(--status-maintenance-text)',
    border: 'var(--status-maintenance-border)',
    dot: 'var(--status-maintenance-stroke)',
  },
  ISSUED: {
    label: 'Issued',
    bg: 'var(--status-occupied-bg)',
    text: 'var(--status-occupied-text)',
    border: 'var(--status-occupied-border)',
    dot: 'var(--status-occupied-stroke)',
  },
  PARTIAL: {
    label: 'Partial',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-stroke)',
  },
  PAID: {
    label: 'Paid',
    bg: 'var(--status-available-bg)',
    text: 'var(--status-available-text)',
    border: 'var(--status-available-border)',
    dot: 'var(--status-available-stroke)',
  },
  OVERDUE: {
    label: 'Overdue',
    bg: 'var(--status-maintenance-bg)',
    text: 'var(--status-maintenance-text)',
    border: 'var(--status-maintenance-border)',
    dot: 'var(--status-maintenance-stroke)',
  },
  VOID: {
    label: 'Void',
    bg: 'var(--status-retired-bg)',
    text: 'var(--status-retired-text)',
    border: 'var(--status-retired-border)',
    dot: 'var(--status-retired-stroke)',
  },
};

export interface CommercialStatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: CommercialStatusKey;
  label?: string;
  showDot?: boolean;
}

export function CommercialStatusBadge({
  status,
  label,
  showDot = true,
  className,
  style,
  ...props
}: CommercialStatusBadgeProps) {
  const token = COMMERCIAL_STATUS_STYLES[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 tracking-[0.02em] whitespace-nowrap tabular-nums',
        className,
      )}
      style={{
        backgroundColor: token.bg,
        color: token.text,
        borderColor: token.border,
        ...style,
      }}
      {...props}
    >
      {showDot && (
        <span
          aria-hidden="true"
          className="inline-block size-1.5 rounded-full shrink-0"
          style={{ backgroundColor: token.dot }}
        />
      )}
      <span>{label ?? token.label}</span>
    </span>
  );
}

export type OnboardingStatusKey =
  | 'DRAFT'
  | 'INQUIRY'
  | 'CONTRACT_PENDING_SIGNATURE'
  | 'ACTIVE'
  | 'PAUSED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'PENDING'
  | 'VALID'
  | 'REVISION_REQUIRED';

const ONBOARDING_STATUS_STYLES: Record<
  OnboardingStatusKey,
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  DRAFT: {
    label: 'Draft',
    bg: 'var(--status-retired-bg)',
    text: 'var(--status-retired-text)',
    border: 'var(--status-retired-border)',
    dot: 'var(--status-retired-stroke)',
  },
  INQUIRY: {
    label: 'Inquiry',
    bg: 'var(--status-occupied-bg)',
    text: 'var(--status-occupied-text)',
    border: 'var(--status-occupied-border)',
    dot: 'var(--status-occupied-stroke)',
  },
  CONTRACT_PENDING_SIGNATURE: {
    label: 'Pending Signature',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-stroke)',
  },
  ACTIVE: {
    label: 'Active',
    bg: 'var(--status-available-bg)',
    text: 'var(--status-available-text)',
    border: 'var(--status-available-border)',
    dot: 'var(--status-available-stroke)',
  },
  PAUSED: {
    label: 'Paused',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-stroke)',
  },
  REJECTED: {
    label: 'Rejected',
    bg: 'var(--status-maintenance-bg)',
    text: 'var(--status-maintenance-text)',
    border: 'var(--status-maintenance-border)',
    dot: 'var(--status-maintenance-stroke)',
  },
  CANCELLED: {
    label: 'Cancelled',
    bg: 'var(--status-retired-bg)',
    text: 'var(--status-retired-text)',
    border: 'var(--status-retired-border)',
    dot: 'var(--status-retired-stroke)',
  },
  PENDING: {
    label: 'Pending Review',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-stroke)',
  },
  VALID: {
    label: 'Valid',
    bg: 'var(--status-available-bg)',
    text: 'var(--status-available-text)',
    border: 'var(--status-available-border)',
    dot: 'var(--status-available-stroke)',
  },
  REVISION_REQUIRED: {
    label: 'Revision Required',
    bg: 'var(--status-maintenance-bg)',
    text: 'var(--status-maintenance-text)',
    border: 'var(--status-maintenance-border)',
    dot: 'var(--status-maintenance-stroke)',
  },
};

export interface OnboardingStatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: OnboardingStatusKey;
  label?: string;
  showDot?: boolean;
}

export function OnboardingStatusBadge({
  status,
  label,
  showDot = true,
  className,
  style,
  ...props
}: OnboardingStatusBadgeProps) {
  const token = ONBOARDING_STATUS_STYLES[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 tracking-[0.02em] whitespace-nowrap tabular-nums',
        className,
      )}
      style={{
        backgroundColor: token.bg,
        color: token.text,
        borderColor: token.border,
        ...style,
      }}
      {...props}
    >
      {showDot && (
        <span
          aria-hidden="true"
          className="inline-block size-1.5 rounded-full shrink-0"
          style={{ backgroundColor: token.dot }}
        />
      )}
      <span>{label ?? token.label}</span>
    </span>
  );
}
