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
