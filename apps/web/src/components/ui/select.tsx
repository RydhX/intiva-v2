import { ChevronDown } from 'lucide-react';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {}

export function Select({ className, style, children, ...props }: SelectProps) {
  return (
    <div className="relative">
      <select
        style={{
          appearance: 'none',
          WebkitAppearance: 'none',
          MozAppearance: 'none',
          backgroundImage: 'none',
          ...style,
        }}
        className={cn(
          'flex h-10 w-full appearance-none rounded-full border border-black/[0.12] bg-white/92 pl-4 pr-9 text-[14px] text-[var(--ink)] transition-all cursor-pointer',
          'hover:border-black/[0.22] focus-visible:outline-none focus-visible:border-[var(--cobalt)] focus-visible:bg-white focus-visible:ring-3 focus-visible:ring-[var(--cobalt)]/14',
          'disabled:cursor-not-allowed disabled:bg-black/[0.03] disabled:opacity-60',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
    </div>
  );
}
