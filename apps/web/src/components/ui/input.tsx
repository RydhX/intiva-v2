import type * as React from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export function Input({ className, type = 'text', hasError = false, ...props }: InputProps) {
  return (
    <input
      type={type}
      aria-invalid={hasError || undefined}
      className={cn(
        'flex h-9 w-full rounded-md border bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors',
        'focus-visible:outline-none focus-visible:border-[var(--brand-accent)] focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/15',
        'disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:opacity-60',
        hasError
          ? 'border-[var(--brand-danger)] focus-visible:border-[var(--brand-danger)] focus-visible:ring-[var(--brand-danger)]/15'
          : 'border-[var(--border-strong)] hover:border-[var(--text-muted)]',
        className,
      )}
      {...props}
    />
  );
}
