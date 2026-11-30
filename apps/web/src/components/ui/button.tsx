import { Slot } from '@radix-ui/react-slot';
import { type VariantProps, cva } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--brand-primary)] text-[var(--bg-surface)] border border-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)]',
        accent:
          'bg-[var(--brand-accent)] text-[var(--bg-surface)] border border-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)]',
        secondary:
          'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
        outline:
          'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]',
        ghost:
          'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
        destructive:
          'bg-[var(--brand-danger)] text-[var(--bg-surface)] border border-[var(--brand-danger)] hover:bg-[var(--brand-danger-hover)]',
      },
      size: {
        /** Standard control height: 36px (h-9) */
        default: 'h-9 px-3.5',
        /** Compact / table action height: 32px (h-8) */
        compact: 'h-8 px-2.5 text-[12px]',
        icon: 'h-9 w-9',
        compactIcon: 'h-8 w-8',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { buttonVariants };
