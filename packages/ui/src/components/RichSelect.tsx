import * as RSelect from '@radix-ui/react-select';
import { Check, ChevronDown, Info } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';
import type { SelectOption } from './Select';

export interface RichSelectOption extends SelectOption {
  /** Second line, e.g. "Cold-press watercolour paper, 300 gsm". */
  description?: ReactNode;
  icon?: ReactNode;
}

export interface RichSelectProps {
  label: string;
  hideLabel?: boolean;
  options: RichSelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  name?: string;
  /** Admin toolbars: 40px trigger. */
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Styled listbox on Radix Select: keyboard typeahead, collision-aware popover, and disabled options that stay
 * visible with their reason as a second line (CFG-2). Prefer the native <Select> inside long mobile forms.
 */
export function RichSelect({
  label,
  hideLabel,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder = 'Choose…',
  hint,
  error,
  disabled,
  name,
  size = 'md',
  className,
}: RichSelectProps) {
  const id = useId();
  const triggerId = `rs-${id}`;
  const hintId = hint ? `${triggerId}-hint` : undefined;
  const errorId = error ? `${triggerId}-error` : undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={triggerId} className={cn('text-small font-medium text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      <RSelect.Root value={value} defaultValue={defaultValue} onValueChange={onValueChange} disabled={disabled} name={name}>
        <RSelect.Trigger
          id={triggerId}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
          className={cn(
            'group inline-flex w-full items-center justify-between gap-2 rounded-field border bg-surface pl-4 pr-3 text-left text-body text-ink shadow-e1',
            'transition-[border-color,box-shadow] duration-base ease-out hover:border-ink-muted',
            'data-[placeholder]:text-ink-muted disabled:cursor-not-allowed disabled:bg-surface-2 disabled:shadow-none',
            size === 'md' ? 'min-h-[48px]' : 'min-h-[40px] text-small',
            error ? 'border-danger' : 'border-line-strong',
            focusRing,
          )}
        >
          <RSelect.Value placeholder={placeholder} />
          <RSelect.Icon asChild>
            <ChevronDown aria-hidden className="h-5 w-5 shrink-0 text-ink-muted transition-transform duration-base group-data-[state=open]:rotate-180" />
          </RSelect.Icon>
        </RSelect.Trigger>
        <RSelect.Portal>
          <RSelect.Content
            position="popper"
            sideOffset={6}
            className={cn(
              'z-popover max-h-[min(24rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden',
              'rounded-card border border-line bg-surface text-ink shadow-e3',
              'data-[state=open]:animate-scale-in data-[state=closed]:animate-scale-out origin-[var(--radix-select-content-transform-origin)]',
            )}
          >
            <RSelect.Viewport className="p-1.5">
              {options.map((o) => (
                <RSelect.Item
                  key={o.value}
                  value={o.value}
                  disabled={o.disabled}
                  className={cn(
                    'relative flex min-h-tap cursor-pointer select-none items-start gap-3 rounded-[10px] py-2.5 pl-3 pr-9 text-body outline-none',
                    'data-[highlighted]:bg-surface-2 data-[state=checked]:font-medium',
                    'data-[disabled]:cursor-not-allowed data-[disabled]:text-ink-muted',
                  )}
                >
                  {o.icon && <span aria-hidden className="mt-0.5 inline-flex [&>svg]:h-5 [&>svg]:w-5">{o.icon}</span>}
                  <span className="flex min-w-0 flex-col">
                    <RSelect.ItemText>{o.label}</RSelect.ItemText>
                    {o.description && !o.disabled && <span className="text-small text-ink-muted">{o.description}</span>}
                    {o.disabled && o.disabledReason && (
                      <span className="mt-0.5 flex items-start gap-1 text-small text-ink-muted">
                        <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {o.disabledReason}
                      </span>
                    )}
                  </span>
                  <RSelect.ItemIndicator className="absolute right-3 top-3">
                    <Check aria-hidden className="h-4 w-4 text-primary" />
                  </RSelect.ItemIndicator>
                </RSelect.Item>
              ))}
            </RSelect.Viewport>
          </RSelect.Content>
        </RSelect.Portal>
      </RSelect.Root>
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
}
