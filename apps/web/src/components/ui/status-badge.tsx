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
 * Guaranteed never to diverge from MapLibre GL / SVG polygon paint layers.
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
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold leading-4 tracking-[0.01em] whitespace-nowrap tabular-nums',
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
          style={{ backgroundColor: token.map.fill }}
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
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium leading-4 whitespace-nowrap tabular-nums',
        variant === 'neutral' &&
          'bg-black/[0.045] text-[var(--text-secondary)] border-black/[0.06]',
        variant === 'outline' &&
          'bg-white/85 text-[var(--text-secondary)] border-black/[0.12]',
        variant === 'accent' &&
          'bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/20',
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
    dot: 'var(--status-occupied-fill)',
  },
  EXPIRING_SOON: {
    label: 'Expiring Soon',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-fill)',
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
    dot: 'var(--status-available-fill)',
  },
  TERMINATED: {
    label: 'Terminated',
    bg: 'var(--status-overdue-bg)',
    text: 'var(--status-overdue-text)',
    border: 'var(--status-overdue-border)',
    dot: 'var(--status-overdue-fill)',
  },
  ISSUED: {
    label: 'Issued',
    bg: 'var(--status-occupied-bg)',
    text: 'var(--status-occupied-text)',
    border: 'var(--status-occupied-border)',
    dot: 'var(--status-occupied-fill)',
  },
  PARTIAL: {
    label: 'Partial',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-fill)',
  },
  PAID: {
    label: 'Paid',
    bg: 'var(--status-available-bg)',
    text: 'var(--status-available-text)',
    border: 'var(--status-available-border)',
    dot: 'var(--status-available-fill)',
  },
  OVERDUE: {
    label: 'Overdue',
    bg: 'var(--status-overdue-bg)',
    text: 'var(--status-overdue-text)',
    border: 'var(--status-overdue-border)',
    dot: 'var(--status-overdue-fill)',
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
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold leading-4 tracking-[0.01em] whitespace-nowrap tabular-nums',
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
    dot: 'var(--status-occupied-fill)',
  },
  CONTRACT_PENDING_SIGNATURE: {
    label: 'Pending Signature',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-fill)',
  },
  ACTIVE: {
    label: 'Active',
    bg: 'var(--status-available-bg)',
    text: 'var(--status-available-text)',
    border: 'var(--status-available-border)',
    dot: 'var(--status-available-fill)',
  },
  PAUSED: {
    label: 'Paused',
    bg: 'var(--status-expiring-bg)',
    text: 'var(--status-expiring-text)',
    border: 'var(--status-expiring-border)',
    dot: 'var(--status-expiring-fill)',
  },
  REJECTED: {
    label: 'Rejected',
    bg: 'var(--status-overdue-bg)',
    text: 'var(--status-overdue-text)',
    border: 'var(--status-overdue-border)',
    dot: 'var(--status-overdue-fill)',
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
    dot: 'var(--status-expiring-fill)',
  },
  VALID: {
    label: 'Valid',
    bg: 'var(--status-available-bg)',
    text: 'var(--status-available-text)',
    border: 'var(--status-available-border)',
    dot: 'var(--status-available-fill)',
  },
  REVISION_REQUIRED: {
    label: 'Revision Required',
    bg: 'var(--status-overdue-bg)',
    text: 'var(--status-overdue-text)',
    border: 'var(--status-overdue-border)',
    dot: 'var(--status-overdue-fill)',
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
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold leading-4 tracking-[0.01em] whitespace-nowrap tabular-nums',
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
