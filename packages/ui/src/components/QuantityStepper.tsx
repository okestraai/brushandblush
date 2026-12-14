import { Minus, Plus } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

/**
 * QuantityStepper: the copies control (DECISIONS 2026-12-13: copies replace Solo/Duet/Shared), the group-pack head
 * count (CFG-7), cart line copies and the two-address split. A labelled number input with −/+ buttons.
 *
 * - Typing is allowed; the value is clamped on blur or Enter and the reason is shown, never silently.
 * - At a limit the button is disabled and its reason (`maxReason` / `minReason`) is visible text linked via
 *   aria-describedby, so the limit is explained (CFG-2 pattern).
 * - `onExceedMax(n)` fires when someone types above `max` (e.g. 31+ copies → events form, EC-CART-06).
 *
 * Spec: docs/design/flows/purchase.md §3.1a, flows/group-pack.md §2.
 */
export interface QuantityStepperProps {
  label: ReactNode;
  hideLabel?: boolean;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Accessible names for the buttons, e.g. "Fewer copies" / "More copies". */
  decrementLabel?: string;
  incrementLabel?: string;
  /** Text after the number, e.g. "copies" (visual only; include it in `label` for screen readers). */
  suffix?: string;
  /** Shown when the value is at `max`, e.g. "More than 30 copies? Tell us about your event." */
  maxReason?: ReactNode;
  minReason?: ReactNode;
  hint?: ReactNode;
  onExceedMax?: (typed: number) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  id?: string;
  className?: string;
}

export function QuantityStepper({
  label,
  hideLabel,
  value,
  onChange,
  min = 1,
  max = 99,
  step = 1,
  decrementLabel = 'Decrease',
  incrementLabel = 'Increase',
  suffix,
  maxReason,
  minReason,
  hint,
  onExceedMax,
  disabled,
  size = 'md',
  id,
  className,
}: QuantityStepperProps) {
  const autoId = useId();
  const inputId = id ?? `qty-${autoId}`;
  const hintId = `${inputId}-hint`;
  const limitId = `${inputId}-limit`;
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const atMin = value <= min;
  const atMax = value >= max;
  const limitText = atMax ? maxReason : atMin ? minReason : null;

  const set = (n: number) => {
    const clamped = Math.min(max, Math.max(min, n));
    setDraft(String(clamped));
    if (clamped !== value) onChange(clamped);
  };

  const commit = () => {
    const n = Number.parseInt(draft, 10);
    if (Number.isNaN(n)) return setDraft(String(value));
    if (n > max) onExceedMax?.(n);
    set(n);
  };

  const describedBy = [hint ? hintId : null, limitText ? limitId : null].filter(Boolean).join(' ') || undefined;
  const btn = cn(
    'inline-flex items-center justify-center rounded-full text-ink transition-[background-color,transform] duration-fast hover:bg-ink/5 active:scale-90',
    'disabled:cursor-not-allowed disabled:text-ink-muted disabled:hover:bg-transparent',
    size === 'md' ? 'h-tap w-tap' : 'h-10 w-10',
    focusRing,
  );

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={inputId} className={cn('text-small font-semibold text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <div className={cn('inline-flex items-center rounded-full border border-line-strong bg-surface p-0.5 shadow-e1', disabled && 'opacity-50')}>
          <button
            type="button"
            className={btn}
            aria-label={decrementLabel}
            aria-controls={inputId}
            disabled={disabled || atMin}
            aria-describedby={atMin && minReason ? limitId : undefined}
            onClick={() => set(value - step)}
          >
            <Minus aria-hidden className="h-4 w-4" />
          </button>
          <input
            id={inputId}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={step}
            value={draft}
            disabled={disabled}
            aria-describedby={describedBy}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              }
            }}
            className={cn(
              'w-12 appearance-none rounded-md bg-transparent text-center font-display text-lead tabular-nums text-ink',
              '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
              focusRing,
            )}
          />
          <button
            type="button"
            className={btn}
            aria-label={incrementLabel}
            aria-controls={inputId}
            disabled={disabled || atMax}
            aria-describedby={atMax && maxReason ? limitId : undefined}
            onClick={() => set(value + step)}
          >
            <Plus aria-hidden className="h-4 w-4" />
          </button>
        </div>
        {suffix && (
          <span aria-hidden className="text-small text-ink-muted">
            {suffix}
          </span>
        )}
      </div>
      {hint && (
        <p id={hintId} className="text-small text-ink-muted">
          {hint}
        </p>
      )}
      <p id={limitId} aria-live="polite" className="text-small text-ink-muted empty:hidden">
        {limitText}
      </p>
    </div>
  );
}
