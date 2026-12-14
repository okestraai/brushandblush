/**
 * Admin-local building blocks for the dense console (brand-v2.md §8.10). Not in @bb/ui yet: PageHeader, Kbd,
 * TextField/TextArea (40px admin inputs), DataTable primitives, Switch, Notice, Wordmark. Listed in tasks/todo.md for
 * the designer in case they should move into packages/ui.
 */
import { forwardRef, useId, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type TdHTMLAttributes, type TextareaHTMLAttributes, type ThHTMLAttributes } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { Skeleton, cn, focusRing } from '@bb/ui';

/* ---------------------------------------------------------------- Wordmark */

/** "Brush & Blush" in Fraunces with the gold italic ampersand (brand-v2 §8.1). */
export function Wordmark({ tone = 'default', className, compact }: { tone?: 'default' | 'inverse'; className?: string; compact?: boolean }) {
  const amp = tone === 'inverse' ? 'text-gold-on-dusk' : 'text-primary';
  if (compact)
    return (
      <span className={cn('font-display text-[1.25rem] leading-none tracking-[-0.02em]', tone === 'inverse' ? 'text-on-dusk' : 'text-ink', className)} aria-label="Brush and Blush">
        B<em className={cn('font-light italic', amp)}>&amp;</em>B
      </span>
    );
  return (
    <span className={cn('font-display text-[1.375rem] leading-none tracking-[-0.02em]', tone === 'inverse' ? 'text-on-dusk' : 'text-ink', className)}>
      Brush <em className={cn('font-light italic', amp)}>&amp;</em> Blush
    </span>
  );
}

/* ---------------------------------------------------------------- Kbd */

/** Keyboard hint. `onPrimary` sits inside a filled (rosewood/danger) button. */
export function Kbd({ children, tone = 'default', className }: { children: ReactNode; tone?: 'default' | 'onPrimary' | 'onDusk'; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-[5px] px-1 font-body text-[0.6875rem] font-semibold leading-none',
        tone === 'default' && 'border border-line bg-surface text-ink-muted shadow-[inset_0_-1px_0_rgb(var(--bb-color-line))]',
        tone === 'onPrimary' && 'bg-primary-ink/20 text-primary-ink',
        tone === 'onDusk' && 'border border-on-dusk-muted/30 text-on-dusk-muted',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/* ---------------------------------------------------------------- Page header */

export function PageHeader({ title, description, actions, eyebrow, meta, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode; meta?: ReactNode; className?: string }) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-4', className)}>
      <div className="min-w-0">
        {eyebrow && <p className="mb-1.5 text-eyebrow uppercase text-ink-muted">{eyebrow}</p>}
        <h1 className="flex flex-wrap items-center gap-3 text-balance font-display text-h2 font-normal text-ink">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-small text-ink-muted">{description}</p>}
        {meta && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-muted">{meta}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A titled group inside a page: eyebrow-sized heading, optional description and right-side action. */
export function SectionTitle({ title, description, action, id, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; id?: string; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-3', className)}>
      <div>
        <h2 id={id} className="font-display text-h3 font-normal text-ink">
          {title}
        </h2>
        {description && <p className="mt-0.5 text-small text-ink-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/* ---------------------------------------------------------------- Fields */

/** Field look without width / height / text size, so callers can size it (cn() does not merge conflicting classes). */
export const fieldBase = cn(
  'block rounded-field border border-line-strong bg-surface px-3 text-ink shadow-e1',
  'placeholder:text-ink-muted/80 transition-[border-color,box-shadow] duration-base ease-out hover:border-ink-muted',
  'disabled:cursor-not-allowed disabled:bg-surface-2 disabled:shadow-none',
  focusRing,
);

/** Default admin field: full width, 40px, 14px text. */
export const fieldClass = cn(fieldBase, 'w-full min-h-[40px] text-small');

/** Size classes unless the caller already set them. */
function sized(extra?: string) {
  const e = extra ?? '';
  return cn(fieldBase, !/(^|\s)w-/.test(e) && 'w-full', !/min-h-/.test(e) && 'min-h-[40px]', !/text-(body|lead|small|micro|\[)/.test(e) && 'text-small', e);
}

interface FieldShellProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  hideLabel?: boolean;
  className?: string;
  /** Leading adornment inside the input, e.g. "$" or a search icon. */
  prefix?: ReactNode;
}

export type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> & FieldShellProps & { inputClassName?: string };

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField({ label, hint, error, hideLabel, className, prefix, inputClassName, id, ...rest }, ref) {
  const auto = useId();
  const inputId = id ?? `tf-${auto}`;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errId = error ? `${inputId}-err` : undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className={cn('text-small font-medium text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      <div className="relative">
        {prefix && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-small text-ink-muted [&>svg]:h-4 [&>svg]:w-4">{prefix}</span>}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errId].filter(Boolean).join(' ') || undefined}
          className={cn(sized(inputClassName), prefix && 'pl-8', error && 'border-danger')}
          {...rest}
        />
      </div>
      {hint && (
        <p id={hintId} className="text-micro text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="text-small font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
});

export function TextArea({ label, hint, hideLabel, className, id, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & FieldShellProps) {
  const auto = useId();
  const areaId = id ?? `ta-${auto}`;
  const hintId = hint ? `${areaId}-hint` : undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={areaId} className={cn('text-small font-medium text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      <textarea id={areaId} aria-describedby={hintId} className={cn(fieldClass, 'py-2 leading-relaxed')} {...rest} />
      {hint && (
        <p id={hintId} className="text-micro text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Native checkbox styled as a switch (keeps checkbox semantics + role="switch"). */
export function Switch({ checked, onChange, label, hideLabel, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hideLabel?: boolean; disabled?: boolean }) {
  return (
    <label className={cn('inline-flex cursor-pointer select-none items-center gap-2.5 text-small text-ink', disabled && 'cursor-not-allowed opacity-50')}>
      <span className="relative inline-flex">
        <input
          type="checkbox"
          role="switch"
          aria-checked={checked}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className={cn(
            'peer h-6 w-10 cursor-pointer appearance-none rounded-full border border-line-strong bg-surface-3 transition-colors duration-base',
            'checked:border-primary checked:bg-primary disabled:cursor-not-allowed',
            focusRing,
          )}
        />
        <span aria-hidden className="pointer-events-none absolute left-[3px] top-[3px] h-[18px] w-[18px] rounded-full bg-surface shadow-e1 transition-transform duration-base ease-emphasized peer-checked:translate-x-4" />
      </span>
      <span className={cn(hideLabel && 'sr-only')}>{label}</span>
    </label>
  );
}

/** Small native checkbox with brand accent colour. */
export const checkboxClass = cn('h-4 w-4 shrink-0 cursor-pointer rounded-[4px] border-line-strong accent-[rgb(var(--bb-color-primary))]', focusRing);

/* ---------------------------------------------------------------- Tables */

/**
 * Card that holds a table. `overflow-clip` (not hidden) keeps the rounded corners without creating a scroll
 * container, so `<Th>` can stick under the top bar while the page scrolls.
 */
export function TableCard({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('overflow-clip rounded-card border border-line/80 bg-surface shadow-e1', className)} {...rest}>
      {children}
    </div>
  );
}

export function Table({ className, ...rest }: HTMLAttributes<HTMLTableElement>) {
  return <table className={cn('w-full border-separate border-spacing-0 text-left text-small', className)} {...rest} />;
}

/** `stick` (default) keeps the header under the top bar while the page scrolls; turn it off for small tables in grids. */
export function Th({ className, numeric, stick = true, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean; stick?: boolean }) {
  return (
    <th
      scope="col"
      className={cn(
        'h-10 whitespace-nowrap border-b border-line bg-surface-2/95 px-4 text-eyebrow font-semibold uppercase text-ink-muted backdrop-blur-sm',
        stick && 'sticky top-14 z-[1]',
        numeric && 'text-right',
        className,
      )}
      {...rest}
    />
  );
}

export function Td({ className, numeric, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td className={cn('border-t border-line px-4 py-3 align-middle text-small text-ink', numeric && 'text-right tabular-nums', className)} {...rest} />;
}

/** First body row has no top hairline (the header already draws one). */
export const rowClass = 'transition-colors duration-fast hover:bg-rose-50/50 [&:first-child>td]:border-t-0';

export function TableSkeleton({ rows = 6, cols = 5, label = 'Loading' }: { rows?: number; cols?: number; label?: string }) {
  return (
    <TableCard aria-busy="true">
      <span className="sr-only">{label}…</span>
      <div className="h-10 border-b border-line bg-surface-2/95" />
      <div className="divide-y divide-line">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex items-center gap-6 px-4 py-4">
            {Array.from({ length: cols }, (_, c) => (
              <Skeleton key={c} className={cn('h-3 rounded-full', c === 0 ? 'w-40' : 'flex-1')} />
            ))}
          </div>
        ))}
      </div>
    </TableCard>
  );
}

/** Footer row under a table: counts and pagination. */
export function TableFooter({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-2.5 text-small text-ink-muted', className)}>{children}</div>;
}

/* ---------------------------------------------------------------- Notices */

const noticeTones = {
  info: { icon: Info, cls: 'border-line bg-surface text-ink', iconCls: 'text-info' },
  warning: { icon: AlertTriangle, cls: 'border-accent/60 bg-accent-soft text-ink', iconCls: 'text-warning' },
  danger: { icon: XCircle, cls: 'border-danger/40 bg-surface text-ink', iconCls: 'text-danger' },
  success: { icon: CheckCircle2, cls: 'border-line bg-surface text-ink', iconCls: 'text-success' },
};

/** Inline banner with an icon and words (never colour alone). */
export function Notice({ tone = 'info', title, children, action, className, role }: { tone?: keyof typeof noticeTones; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string; role?: 'alert' | 'status' }) {
  const t = noticeTones[tone];
  const Icon = t.icon;
  return (
    <div role={role} className={cn('flex items-start gap-3 rounded-card border px-4 py-3 text-small shadow-e1', t.cls, className)}>
      <Icon aria-hidden className={cn('mt-0.5 h-4 w-4 shrink-0', t.iconCls)} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'text-ink-muted')}>{children}</div>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

/** Label/value list for detail views. */
export function DescriptionList({ items, className }: { items: Array<[ReactNode, ReactNode]>; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-6 gap-y-2.5 text-small', className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-ink-muted">{k}</dt>
          <dd className="min-w-0 text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Page loading block: skeleton header + body. */
export function PageSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div aria-busy="true" className="space-y-6">
      <span className="sr-only">{label}…</span>
      <div className="space-y-2">
        <Skeleton className="h-8 w-64 rounded-full" />
        <Skeleton className="h-3 w-96 rounded-full" />
      </div>
      <TableSkeleton />
    </div>
  );
}
