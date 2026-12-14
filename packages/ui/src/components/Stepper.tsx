import { Check } from 'lucide-react';
import { cn } from '../utils/cn';

/**
 * Stepper: progress through a multi-step flow (custom outline: Photo · Check · Crop · Style · Pick; group pack:
 * People · Designs · Kit · Supplies). Not interactive by default: steps are navigated by the flow's own buttons.
 *
 * Mobile shows "Step 2 of 5 · Check" with a thin bar; from `md` up the labelled row. Both are rendered so the
 * breakpoint is CSS-only; the row is the accessible version (`<ol>` with aria-current="step"), the compact line
 * is aria-hidden to avoid double announcement.
 *
 * Spec: docs/design/flows/custom.md §2, flows/group-pack.md §2.
 */
export interface StepperProps {
  steps: string[];
  /** 0-based index of the current step. */
  current: number;
  /** Accessible name for the list. */
  label?: string;
  className?: string;
}

export function Stepper({ steps, current, label = 'Progress', className }: StepperProps) {
  const safe = Math.min(Math.max(current, 0), steps.length - 1);
  const pct = steps.length > 1 ? ((safe + 1) / steps.length) * 100 : 100;
  return (
    <nav aria-label={label} className={cn('w-full', className)}>
      <div aria-hidden className="md:hidden">
        <p className="text-small text-ink-muted">
          Step {safe + 1} of {steps.length} · <span className="font-medium text-ink">{steps[safe]}</span>
        </p>
        <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-ink/10">
          <div className="h-full rounded-full bg-primary transition-[width] duration-slow ease-emphasized" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <ol className="sr-only flex-wrap items-center gap-x-3 gap-y-2 md:not-sr-only md:flex">
        {steps.map((step, i) => {
          const done = i < safe;
          const isCurrent = i === safe;
          return (
            <li key={step} aria-current={isCurrent ? 'step' : undefined} className="flex items-center gap-2.5 text-small">
              {i > 0 && <span aria-hidden className={cn('h-px w-8 lg:w-12', i <= safe ? 'bg-primary/60' : 'bg-ink/15')} />}
              <span
                aria-hidden
                className={cn(
                  'inline-flex h-7 w-7 items-center justify-center rounded-full font-display text-small transition-[background-color,box-shadow] duration-base',
                  done && 'bg-primary-soft text-ink',
                  isCurrent && 'bg-primary text-primary-ink shadow-e1 ring-4 ring-primary/15',
                  !done && !isCurrent && 'border border-line-strong text-ink-muted',
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
              </span>
              <span className={cn(isCurrent ? 'font-semibold text-ink' : done ? 'text-ink' : 'text-ink-muted')}>
                {step}
                {done && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
