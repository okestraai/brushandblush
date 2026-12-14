import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../utils/cn';

export type BadgeTone = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'gold' | 'dusk' | 'solid' | 'outline';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  icon?: ReactNode;
  /** caps (default): small tracked uppercase label, editorial. text: sentence case for longer statuses. */
  casing?: 'caps' | 'text';
}

// Every tone's text colour passes AA on its fill (tokens.test.ts).
const tones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-ink-muted',
  primary: 'bg-primary-soft text-ink',
  accent: 'bg-accent text-accent-ink',
  success: 'bg-surface-2 text-success',
  warning: 'bg-surface-2 text-warning',
  danger: 'bg-surface-2 text-danger',
  info: 'bg-surface-2 text-info',
  gold: 'bg-accent-soft text-ink ring-1 ring-inset ring-accent/50',
  dusk: 'bg-dusk text-on-dusk',
  solid: 'bg-ink text-bg',
  outline: 'bg-surface/80 text-ink ring-1 ring-inset ring-ink/20 backdrop-blur-sm',
};

/** Short status label: "New", "Download", "Changed", "Sold out". Never colour alone: always words. */
export function Badge({ tone = 'neutral', icon, casing = 'caps', className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-2 py-[3px]',
        casing === 'caps' ? 'text-[0.6875rem] font-semibold uppercase leading-4 tracking-[0.1em]' : 'text-micro font-semibold',
        tones[tone],
        className,
      )}
      {...rest}
    >
      {icon && <span aria-hidden className="inline-flex [&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>}
      {children}
    </span>
  );
}
