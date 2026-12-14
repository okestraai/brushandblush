import { cn } from '../utils/cn';

/**
 * ProgressBar: upload progress and conversion progress (CUS-6). Pass `value` (0–100) for determinate progress,
 * omit it for indeterminate ("Drawing your outline…"). The visible `label` is also the accessible name;
 * `status` is a polite live line under the bar ("Cleaning up lines…").
 */
export interface ProgressBarProps {
  label: string;
  hideLabel?: boolean;
  value?: number;
  status?: string;
  className?: string;
}

export function ProgressBar({ label, hideLabel, value, status, className }: ProgressBarProps) {
  const determinate = typeof value === 'number' && Number.isFinite(value);
  const pct = determinate ? Math.min(100, Math.max(0, Math.round(value))) : undefined;
  return (
    <div className={cn('w-full', className)}>
      <div className={cn('mb-1 flex justify-between text-small text-ink', hideLabel && 'sr-only')}>
        <span>{label}</span>
        {determinate && <span className="tabular-nums text-ink-muted">{pct}%</span>}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={determinate ? 0 : undefined}
        aria-valuemax={determinate ? 100 : undefined}
        aria-valuenow={pct}
        aria-valuetext={determinate ? `${pct}%` : status}
        className="h-1.5 w-full overflow-hidden rounded-full bg-ink/10"
      >
        {determinate ? (
          <div className="h-full rounded-full bg-primary transition-[width] duration-slow ease-emphasized" style={{ width: `${pct}%` }} />
        ) : (
          <div className="h-full w-full animate-shimmer rounded-full bg-[linear-gradient(90deg,rgb(var(--bb-color-primary)/0.15)_0%,rgb(var(--bb-color-primary))_50%,rgb(var(--bb-color-primary)/0.15)_100%)] bg-[length:200%_100%] motion-reduce:animate-none motion-reduce:bg-primary/60" />
        )}
      </div>
      {status && (
        <p aria-live="polite" className="mt-1 text-small text-ink-muted">
          {status}
        </p>
      )}
    </div>
  );
}
