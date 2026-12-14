import { Check, Info } from 'lucide-react';
import { createContext, useContext, useId, type ReactNode } from 'react';
import { cn } from '../utils/cn';

/**
 * OptionGroup + OptionCard: the configurator's building blocks (CFG-1..3, DIG-1), also used for
 * shipping methods and the cart's supply de-dup prompt (CFG-5).
 *
 * Native radios inside a <fieldset>, so arrow keys, form semantics and screen-reader
 * "1 of 3" announcements come for free. Disabled options stay visible with their reason (CFG-2):
 * the reason is visible text inside the card and part of the input's accessible description.
 *
 * Spec: docs/design/flows/purchase.md §3.
 */

interface GroupContext {
  name: string;
  value: string | null;
  onChange: (value: string) => void;
  variant: 'card' | 'row';
}

const Ctx = createContext<GroupContext | null>(null);

export interface OptionGroupProps<V extends string = string> {
  legend: ReactNode;
  hideLegend?: boolean;
  /** Extra text under the legend, e.g. "You'll get: Cold-press watercolour paper…". */
  description?: ReactNode;
  value: V | null;
  onChange: (value: V) => void;
  /** Defaults to a unique id. */
  name?: string;
  /**
   * row: equal-width cards side by side, even at 390px (Delivery: Outline only · Full kit · Download).
   * grid: 2 columns on mobile, `columns` from md up. stack: one per line (shipping methods).
   */
  layout?: 'row' | 'grid' | 'stack';
  columns?: 2 | 3 | 4;
  /** card: tile with check mark. row: radio circle on the left, price on the right. */
  variant?: 'card' | 'row';
  /**
   * Polite live note under the group: blocked-option reasons and auto-adjust messages
   * ("Size changed to 8×10 — acrylic needs at least 8×10."). Pass null to clear.
   */
  note?: ReactNode;
  /** Shown beside the legend, e.g. <Badge>Changed</Badge> after an auto-adjust. */
  legendAddon?: ReactNode;
  children: ReactNode;
  className?: string;
}

const layoutClasses = {
  row: 'grid auto-cols-fr grid-flow-col gap-2 sm:gap-3',
  stack: 'flex flex-col gap-2',
  grid: { 2: 'grid grid-cols-2 gap-2 sm:gap-3', 3: 'grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3', 4: 'grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4' },
};

export function OptionGroup<V extends string = string>({
  legend,
  hideLegend,
  description,
  value,
  onChange,
  name,
  layout = 'grid',
  columns = 2,
  variant = 'card',
  note,
  legendAddon,
  children,
  className,
}: OptionGroupProps<V>) {
  const autoId = useId();
  const groupName = name ?? `opt-${autoId}`;
  const descId = description ? `${groupName}-desc` : undefined;
  return (
    <Ctx.Provider value={{ name: groupName, value, onChange: onChange as (v: string) => void, variant }}>
      <fieldset className={cn('min-w-0', className)} aria-describedby={descId}>
        <legend className={cn('mb-3 flex items-center gap-2 text-eyebrow uppercase text-ink', hideLegend && 'sr-only')}>
          {legend}
          {legendAddon}
        </legend>
        <div className={layout === 'grid' ? layoutClasses.grid[columns] : layoutClasses[layout]}>{children}</div>
        {description && (
          <div id={descId} className="mt-2 text-small text-ink-muted">
            {description}
          </div>
        )}
        <div aria-live="polite" className="mt-1 min-h-0 text-small text-ink">
          {note}
        </div>
      </fieldset>
    </Ctx.Provider>
  );
}

export interface OptionCardProps {
  value: string;
  title: ReactNode;
  /** One line under the title, e.g. "Printed + supplies". */
  description?: ReactNode;
  /** Extra detail, e.g. the paper you get: "Cold-press watercolour paper, 140 lb (300 gsm)". */
  meta?: ReactNode;
  /** Price or delta, e.g. <PriceTag cents={4800} size="sm" /> or "+$6". */
  price?: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  /** Required when disabled (CFG-2). Plain words, ≤ 60 characters, from CompatibilityRule.reason. */
  disabledReason?: string;
  /**
   * Pointer tap on a disabled card (native disabled inputs get no events). Use it to show the
   * reason under the group and fire `configure_blocked`. Keyboard users never land on disabled
   * radios; screen readers already read the reason via aria-describedby.
   */
  onDisabledClick?: (value: string) => void;
  className?: string;
}

export function OptionCard({
  value,
  title,
  description,
  meta,
  price,
  icon,
  disabled = false,
  disabledReason,
  onDisabledClick,
  className,
}: OptionCardProps) {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('OptionCard must be rendered inside an OptionGroup');
  const autoId = useId();
  const inputId = `${ctx.name}-${autoId}`;
  const titleId = `${inputId}-title`;
  const priceId = price ? `${inputId}-price` : undefined;
  const descId = description || meta ? `${inputId}-desc` : undefined;
  const reasonId = disabled && disabledReason ? `${inputId}-reason` : undefined;
  const checked = ctx.value === value;
  const row = ctx.variant === 'row';

  if (disabled && !disabledReason) {
    // CFG-2: a disabled option without a reason is a spec violation.
    console.warn(`OptionCard "${value}" is disabled without a disabledReason (CFG-2).`);
  }

  return (
    // The label wraps the input so the whole card is the hit area.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <label
      htmlFor={inputId}
      className={cn('relative block', disabled ? 'cursor-not-allowed' : 'cursor-pointer', className)}
      data-state={disabled ? 'disabled' : checked ? 'checked' : 'unchecked'}
      onClick={disabled && onDisabledClick ? () => onDisabledClick(value) : undefined}
    >
      <input
        id={inputId}
        type="radio"
        name={ctx.name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => ctx.onChange(value)}
        // Name = title + price ("8×10, $48"); description = meta + disabled reason. Keeps announcements short.
        aria-labelledby={[titleId, priceId].filter(Boolean).join(' ')}
        aria-describedby={[descId, reasonId].filter(Boolean).join(' ') || undefined}
        className="peer sr-only"
      />
      <span
        className={cn(
          'flex h-full min-h-tap gap-3 rounded-card border p-3.5 sm:p-4 transition-[border-color,background-color,box-shadow] duration-base ease-out',
          row ? 'flex-row items-center' : 'flex-col',
          'peer-focus-visible:ring-2 peer-focus-visible:ring-focus peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-bg',
          disabled
            ? 'border-dashed border-line-strong bg-surface-2'
            : checked
              ? 'border-primary bg-surface shadow-e2 ring-1 ring-inset ring-primary'
              : 'border-line-strong bg-surface hover:border-ink-muted hover:shadow-e1',
        )}
      >
        {row && (
          <span
            aria-hidden
            className={cn(
              'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2',
              checked ? 'border-primary' : 'border-line-strong',
            )}
          >
            {checked && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-start justify-between gap-2">
            <span id={titleId} className="flex items-center gap-2 text-body font-medium text-ink">
              {icon && <span aria-hidden className="inline-flex [&>svg]:h-5 [&>svg]:w-5">{icon}</span>}
              {title}
            </span>
            {!row && !disabled && (
              <span
                aria-hidden
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color] duration-base',
                  checked ? 'border-primary bg-primary text-primary-ink' : 'border-line-strong bg-transparent',
                )}
              >
                {checked && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
            )}
          </span>
          {(description || meta) && (
            <span id={descId} className="flex flex-col text-small text-ink-muted">
              {description && <span>{description}</span>}
              {meta && <span>{meta}</span>}
            </span>
          )}
          {!row && price && (
            <span id={priceId} className="mt-1 text-ink">
              {price}
            </span>
          )}
          {reasonId && (
            <span id={reasonId} className="mt-1 flex items-start gap-1 text-small text-ink-muted">
              <Info aria-hidden className="mt-px h-3.5 w-3.5 shrink-0" />
              <span>{disabledReason}</span>
            </span>
          )}
        </span>
        {row && price && (
          <span id={priceId} className="shrink-0 text-ink">
            {price}
          </span>
        )}
      </span>
    </label>
  );
}

/** A list-style radio (shipping methods, de-dup prompt). Same as OptionCard; set `variant="row"` on the group. */
export const Radio = OptionCard;
