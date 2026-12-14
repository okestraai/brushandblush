import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn, focusRing, focusRingInverse } from '../utils/cn';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  /** Required accessible name, e.g. "Open menu", "Cart, 2 items", "Remove Sunset pier walk". */
  label: string;
  icon: ReactNode;
  /**
   * ghost (default) toolbars and rows · secondary hairline + shadow · primary rosewood ·
   * glass frosted cream, for buttons over imagery (wishlist heart on a tile, carousel arrows) ·
   * inverse cream-on-dusk for dusk bands.
   */
  variant?: 'ghost' | 'secondary' | 'primary' | 'glass' | 'inverse';
  /** md = 44px (default, thumb-friendly); sm = 36px for dense rows that still have 44px spacing; lg = 52px. */
  size?: 'sm' | 'md' | 'lg';
  /** For toggles. Sets aria-pressed. */
  pressed?: boolean;
  /** Small visual count (e.g. cart). Put the count in `label` too; the dot is aria-hidden. */
  count?: number;
}

const variants = {
  ghost: 'bg-transparent text-ink hover:bg-ink/5 active:bg-ink/10',
  secondary: 'bg-surface text-ink border border-ink/15 shadow-e1 hover:border-ink/30 hover:shadow-e2',
  primary: 'bg-primary text-primary-ink shadow-e1 hover:bg-primary-hover',
  glass: 'bg-surface/85 text-ink shadow-e1 backdrop-blur-md hover:bg-surface hover:shadow-e2',
  inverse: 'bg-transparent text-on-dusk hover:bg-on-dusk/10',
};

const sizes = { sm: 'h-9 w-9', md: 'h-tap w-tap', lg: 'h-[52px] w-[52px]' };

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
        'relative inline-flex shrink-0 items-center justify-center rounded-full',
        'transition-[background-color,box-shadow,color,transform] duration-base ease-out active:scale-95',
        'disabled:cursor-not-allowed disabled:opacity-50',
        sizes[size],
        variant === 'inverse' ? focusRingInverse : focusRing,
        variants[variant],
        pressed && (variant === 'glass' ? 'text-primary' : 'bg-primary-soft text-primary'),
        className,
      )}
      {...rest}
    >
      <span aria-hidden className={cn('inline-flex [&>svg]:h-5 [&>svg]:w-5', pressed && '[&>svg]:fill-current')}>
        {icon}
      </span>
      {count !== undefined && count > 0 && (
        <span
          aria-hidden
          className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-primary px-1 text-center text-[0.6875rem] font-bold leading-[18px] text-primary-ink ring-2 ring-bg"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
});
