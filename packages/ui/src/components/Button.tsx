import { Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-ink hover:bg-primary-hover',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  ghost: 'bg-transparent text-primary hover:bg-surface-2',
  danger: 'bg-danger text-primary-ink hover:bg-danger/90',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-[40px] px-4 text-small gap-1.5',
  md: 'min-h-tap px-5 text-body gap-2',
  lg: 'min-h-[52px] px-6 text-lead gap-2',
};

/**
 * Class string for button-looking elements that are not <button>, e.g. a router <Link>:
 * `<Link className={buttonClasses({ variant: 'secondary' })} to="/couples">Browse</Link>`
 */
export function buttonClasses({ variant = 'primary', size = 'md', fullWidth }: ButtonStyleOptions = {}) {
  return cn(
    'inline-flex items-center justify-center rounded-control font-body font-medium select-none',
    'transition-colors duration-fast ease-out',
    'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
    focusRing,
    variants[variant],
    sizes[size],
    fullWidth && 'w-full',
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonStyleOptions {
  /** Shows a spinner, sets aria-busy and blocks clicks (e.g. Pay, so a double tap can't double charge). */
  loading?: boolean;
  /** Screen-reader text while loading. Default "Working…". */
  loadingLabel?: string;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant,
    size,
    fullWidth,
    loading = false,
    loadingLabel = 'Working…',
    leadingIcon,
    trailingIcon,
    className,
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonClasses({ variant, size, fullWidth }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <Loader2 aria-hidden className="h-[1.1em] w-[1.1em] animate-spin motion-reduce:animate-none" />
      ) : (
        leadingIcon && <span aria-hidden className="inline-flex">{leadingIcon}</span>
      )}
      <span>{children}</span>
      {loading && <span className="sr-only">{loadingLabel}</span>}
      {!loading && trailingIcon && <span aria-hidden className="inline-flex">{trailingIcon}</span>}
    </button>
  );
});
