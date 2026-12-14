import { Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn, focusRing, focusRingInverse } from '../utils/cn';

/**
 * primary   Rosewood fill. One per view: the step forward (Add to cart, Pay, Continue).
 * secondary Warm-white with a hairline and soft shadow. Companion actions (Save, Back, Browse).
 * outline   Transparent with an ink border; fills ink on hover. Editorial CTAs on ivory ("Shop couples").
 * ghost     Text-only with a wash on hover. Tertiary actions in toolbars and rows.
 * link      Inline text link with an underline that strengthens on hover. No padding, no min height.
 * danger    Destructive confirmation only (Delete, Cancel order).
 * inverse   Cream fill, aubergine text. THE primary CTA on dusk bands and over dark imagery.
 * outline-inverse  Cream outline on dusk; secondary CTA on dusk bands.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'link' | 'danger' | 'inverse' | 'outline-inverse';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-primary-ink shadow-e1 hover:bg-primary-hover hover:shadow-e2 active:translate-y-px active:shadow-e1',
  secondary:
    'bg-surface text-ink border border-ink/15 shadow-e1 hover:border-ink/30 hover:shadow-e2 active:translate-y-px',
  outline: 'bg-transparent text-ink border border-ink hover:bg-ink hover:text-bg active:translate-y-px',
  ghost: 'bg-transparent text-primary hover:bg-ink/5 active:bg-ink/10',
  link: 'bg-transparent text-primary underline decoration-primary/35 decoration-1 underline-offset-[5px] hover:decoration-primary hover:text-primary-hover',
  danger: 'bg-danger text-primary-ink shadow-e1 hover:bg-danger/90 hover:shadow-e2 active:translate-y-px',
  inverse: 'bg-on-dusk text-dusk shadow-e2 hover:bg-surface hover:shadow-e3 active:translate-y-px',
  'outline-inverse': 'bg-transparent text-on-dusk border border-on-dusk-muted hover:border-on-dusk hover:bg-on-dusk/10 active:translate-y-px',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-[40px] px-4 text-small gap-1.5',
  md: 'min-h-tap px-6 text-body gap-2',
  lg: 'min-h-[52px] px-7 text-body gap-2.5',
  xl: 'min-h-[60px] px-9 text-lead gap-3',
};

/**
 * Class string for button-looking elements that are not <button>, e.g. a router <Link>:
 * `<Link className={buttonClasses({ variant: 'outline', size: 'lg' })} to="/couples">Shop couples</Link>`
 */
export function buttonClasses({ variant = 'primary', size = 'md', fullWidth }: ButtonStyleOptions = {}) {
  const isLink = variant === 'link';
  const inverse = variant === 'inverse' || variant === 'outline-inverse';
  return cn(
    'inline-flex items-center justify-center font-body font-medium tracking-[0.01em] select-none whitespace-nowrap',
    'transition-[background-color,border-color,color,box-shadow,transform,text-decoration-color] duration-base ease-out',
    'disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:translate-y-0',
    'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
    isLink ? 'rounded-sm gap-1.5 text-[length:inherit]' : cn('rounded-control', sizes[size]),
    inverse ? focusRingInverse : focusRing,
    variants[variant],
    fullWidth && 'w-full',
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonStyleOptions {
  /** Shows a spinner, sets aria-busy and blocks clicks (e.g. Pay, so a double tap can't double charge). */
  loading?: boolean;
  /** Screen-reader text while loading. Default "Working…". */
  loadingLabel?: string;
  leadingIcon?: ReactNode;
  /** Trailing icons nudge right on hover (e.g. ArrowRight). */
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
      className={cn('group/btn', buttonClasses({ variant, size, fullWidth }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <Loader2 aria-hidden className="h-[1.1em] w-[1.1em] animate-spin motion-reduce:animate-none" />
      ) : (
        leadingIcon && <span aria-hidden className="inline-flex [&>svg]:h-[1.1em] [&>svg]:w-[1.1em]">{leadingIcon}</span>
      )}
      <span>{children}</span>
      {loading && <span className="sr-only">{loadingLabel}</span>}
      {!loading && trailingIcon && (
        <span
          aria-hidden
          className="inline-flex transition-transform duration-base ease-emphasized group-hover/btn:translate-x-0.5 [&>svg]:h-[1.1em] [&>svg]:w-[1.1em]"
        >
          {trailingIcon}
        </span>
      )}
    </button>
  );
});
