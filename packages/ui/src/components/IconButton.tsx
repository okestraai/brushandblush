import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  /** Required accessible name, e.g. "Open menu", "Cart, 2 items", "Remove Sunset pier walk". */
  label: string;
  icon: ReactNode;
  variant?: 'ghost' | 'secondary' | 'primary';
  /** md = 44px (default, thumb-friendly); sm = 36px for dense rows that still have 44px spacing. */
  size?: 'sm' | 'md';
  /** For toggles. Sets aria-pressed. */
  pressed?: boolean;
  /** Small visual count (e.g. cart). Put the count in `label` too; the dot is aria-hidden. */
  count?: number;
}

const variants = {
  ghost: 'bg-transparent text-ink hover:bg-surface-2',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  primary: 'bg-primary text-primary-ink hover:bg-primary-hover',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'ghost', size = 'md', pressed, count, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-fast',
        'disabled:cursor-not-allowed disabled:opacity-50',
        size === 'md' ? 'h-tap w-tap' : 'h-9 w-9',
        focusRing,
        variants[variant],
        pressed && 'bg-primary-soft',
        className,
      )}
      {...rest}
    >
      <span aria-hidden className="inline-flex [&>svg]:h-5 [&>svg]:w-5">
        {icon}
      </span>
      {count !== undefined && count > 0 && (
        <span
          aria-hidden
          className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-primary px-1 text-center text-micro font-bold text-primary-ink"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
});
