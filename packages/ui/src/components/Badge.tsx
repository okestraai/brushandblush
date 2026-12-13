import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../utils/cn';

export type BadgeTone = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  icon?: ReactNode;
}

// Every tone's text colour passes AA on surface-2 (checked in tokens.test.ts).
const tones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-ink-muted',
  primary: 'bg-surface-2 text-primary',
  accent: 'bg-accent text-accent-ink',
  success: 'bg-surface-2 text-success',
  warning: 'bg-surface-2 text-warning',
  danger: 'bg-surface-2 text-danger',
  info: 'bg-surface-2 text-info',
};

/** Short status label: "New", "Download", "Changed", "Sold out". Never colour alone: always words. */
export function Badge({ tone = 'neutral', icon, className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-chip px-2 py-0.5 text-micro font-bold', tones[tone], className)}
      {...rest}
    >
      {icon && <span aria-hidden className="inline-flex [&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>}
      {children}
    </span>
  );
}
