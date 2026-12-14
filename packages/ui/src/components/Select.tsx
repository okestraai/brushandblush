import { ChevronDown } from 'lucide-react';
import { forwardRef, useId, type SelectHTMLAttributes } from 'react';
import { cn, focusRing } from '../utils/cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** Shown after the label because native <option> cannot show extra text: "16×20 — Canvas or heavy paper only". */
  disabledReason?: string;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label: string;
  hideLabel?: boolean;
  options: SelectOption[];
  placeholder?: string;
  hint?: string;
  error?: string;
}

/**
 * Native <select> (best on phones: OS picker, one-handed). 16px text prevents iOS zoom.
 * Use it in forms (address, admin filters). For a styled listbox with visible disabled reasons on desktop-first
 * surfaces, use <RichSelect> (Radix).
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hideLabel, options, placeholder, hint, error, id, className, ...rest },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? `sel-${autoId}`;
  const hintId = hint ? `${selectId}-hint` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={selectId} className={cn('text-small font-medium text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
          className={cn(
            'min-h-[48px] w-full appearance-none rounded-field border bg-surface py-2 pl-4 pr-11 text-body text-ink shadow-e1',
            'transition-[border-color,box-shadow] duration-base ease-out hover:border-ink-muted',
            'disabled:cursor-not-allowed disabled:bg-surface-2 disabled:shadow-none',
            error ? 'border-danger' : 'border-line-strong',
            focusRing,
          )}
          {...rest}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.disabled && o.disabledReason ? `${o.label} — ${o.disabledReason}` : o.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" />
      </div>
      {hint && (
        <p id={hintId} className="text-small text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-small font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
});
