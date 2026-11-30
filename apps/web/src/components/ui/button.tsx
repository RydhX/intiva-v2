import { Slot } from '@radix-ui/react-slot';
import { type VariantProps, cva } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[14px] font-medium transition-all duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 active:scale-[0.985]',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--ink)] text-white border border-[var(--ink)] shadow-[0_2px_10px_rgba(14,15,18,0.12)] hover:bg-[var(--brand-primary-hover)]',
        accent:
          'bg-[var(--cobalt)] text-white border border-[var(--cobalt)] shadow-[0_4px_14px_rgba(46,91,255,0.24)] hover:bg-[var(--brand-accent-hover)]',
        secondary:
          'bg-black/[0.045] text-[var(--ink)] border border-black/[0.06] hover:bg-black/[0.08]',
        outline:
          'bg-white/90 text-[var(--ink)] border border-black/[0.12] shadow-[0_1px_2px_rgba(14,15,18,0.03)] hover:bg-white hover:border-black/[0.22]',
        ghost:
          'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-black/[0.05] hover:text-[var(--ink)]',
        destructive:
          'bg-[var(--brand-danger)] text-white border border-[var(--brand-danger)] shadow-[0_2px_10px_rgba(239,68,68,0.2)] hover:bg-[var(--brand-danger-hover)]',
      },
      size: {
        /** Standard pill control height: 40px (h-10) */
        default: 'h-10 px-5',
        /** Compact / table action pill height: 32px (h-8) */
        compact: 'h-8 px-3.5 text-[12.5px] [&_svg]:size-3.5',
        icon: 'h-10 w-10',
        compactIcon: 'h-8 w-8 [&_svg]:size-3.5',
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
