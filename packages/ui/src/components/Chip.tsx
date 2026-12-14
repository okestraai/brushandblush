import { X } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  children: string;
  /**
   * Toggle chip (filters). When defined, sets aria-pressed. Leave undefined for an action chip
   * (e.g. "Size ▾" that opens the filter sheet).
   */
  selected?: boolean;
  /**
   * Removable chip (applied filters). The whole chip is the remove button; its accessible name
   * becomes `${removeLabelPrefix} ${children}`, e.g. "Remove filter Watercolour".
   */
  onRemove?: () => void;
  removeLabelPrefix?: string;
  icon?: ReactNode;
  /** Number shown after the label, e.g. selected values in a filter group. */
  count?: number;
  /** md (default) 40px · sm 32px for dense admin filter rows (keep 44px spacing between rows). */
  size?: 'sm' | 'md';
}

export const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { children, selected, onRemove, removeLabelPrefix = 'Remove filter', icon, count, size = 'md', className, onClick, type = 'button', ...rest },
  ref,
) {
  const removable = Boolean(onRemove);
  const on = selected || removable;
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={removable ? undefined : selected}
      aria-label={removable ? `${removeLabelPrefix} ${children}` : undefined}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) onRemove?.();
      }}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-chip border font-medium',
        size === 'md' ? 'min-h-[40px] px-3.5 text-small' : 'min-h-[32px] px-2.5 text-micro',
        'transition-[background-color,border-color,color,box-shadow] duration-base ease-out disabled:cursor-not-allowed disabled:opacity-50',
        focusRing,
        on
          ? 'border-ink bg-ink text-bg shadow-e1'
          : 'border-ink/15 bg-surface text-ink hover:border-ink/40 hover:shadow-e1',
        className,
      )}
      {...rest}
    >
      {icon && <span aria-hidden className="inline-flex [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
      <span>{children}</span>
      {count !== undefined && count > 0 && (
        <span className={cn('rounded-full px-1.5 text-micro font-bold tabular-nums', on ? 'bg-accent text-accent-ink' : 'bg-ink text-bg')}>
          {count}
          <span className="sr-only"> selected</span>
        </span>
      )}
      {removable && <X aria-hidden className="h-3.5 w-3.5 opacity-80" />}
    </button>
  );
});
