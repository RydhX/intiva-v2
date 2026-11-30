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
        'flex h-10 w-full rounded-full border bg-white/92 px-4 text-[14px] text-[var(--ink)] placeholder:text-[var(--text-muted)] transition-all',
        'file:mr-3 file:rounded-full file:border-0 file:bg-black/[0.06] file:px-3 file:py-1 file:text-[12px] file:font-medium file:text-[var(--ink)]',
        'focus-visible:outline-none focus-visible:border-[var(--cobalt)] focus-visible:bg-white focus-visible:ring-3 focus-visible:ring-[var(--cobalt)]/14',
        'disabled:cursor-not-allowed disabled:bg-black/[0.03] disabled:opacity-60',
        hasError
          ? 'border-[var(--brand-danger)] focus-visible:border-[var(--brand-danger)] focus-visible:ring-[var(--brand-danger)]/15'
          : 'border-black/[0.12] hover:border-black/[0.22]',
        className,
      )}
      {...props}
    />
  );
}
