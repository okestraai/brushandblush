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
}

export const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { children, selected, onRemove, removeLabelPrefix = 'Remove filter', icon, count, className, onClick, type = 'button', ...rest },
  ref,
) {
  const removable = Boolean(onRemove);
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
        'inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-chip border px-3.5 text-small font-medium',
        'transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50',
        focusRing,
        selected || removable
          ? 'border-primary bg-primary-soft text-ink'
          : 'border-line-strong bg-surface text-ink hover:bg-surface-2',
        className,
      )}
      {...rest}
    >
      {icon && <span aria-hidden className="inline-flex [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
      <span>{children}</span>
      {count !== undefined && count > 0 && (
        <span className="rounded-full bg-primary px-1.5 text-micro font-bold text-primary-ink">
          {count}
          <span className="sr-only"> selected</span>
        </span>
      )}
      {removable && <X aria-hidden className="h-4 w-4" />}
    </button>
  );
});
