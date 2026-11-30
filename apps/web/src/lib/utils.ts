import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Architectural cubic-bezier easing from docs/DESIGN_SYSTEM.md §6 */
export const ARCHITECTURAL_EASE = [0.16, 1, 0.3, 1] as const;
export const ARCHITECTURAL_TRANSITION = {
  duration: 0.22,
  ease: ARCHITECTURAL_EASE,
} as const;
