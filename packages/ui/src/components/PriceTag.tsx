import { useEffect, useState } from 'react';
import { cn } from '../utils/cn';
import { formatCents, type FormatMoneyOptions } from '../utils/money';

export interface PriceTagProps extends FormatMoneyOptions {
  /** Integer cents. */
  cents: number;
  /** Original price for a struck-through "was" price. */
  compareAtCents?: number;
  /** e.g. "From" on listing tiles. */
  prefix?: string;
  /** e.g. "for 2 sheets". */
  suffix?: string;
  /** sm tiles · md option cards, cart lines · lg design page · xl order total · 2xl hero offer. */
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  /** inverse: cream amount and muted-cream labels for dusk bands. */
  tone?: 'default' | 'inverse';
  /**
   * Live price (CFG-3): announces "{liveLabel} {price}" politely once the value has been stable
   * for `liveDelayMs`, so fast tapping through options doesn't flood a screen reader.
   */
  live?: boolean;
  liveLabel?: string;
  liveDelayMs?: number;
  /** A new price is being fetched: keep the old one visible but dimmed. */
  pending?: boolean;
  className?: string;
}

const sizes = {
  sm: 'text-[0.9375rem] leading-5',
  md: 'text-lead',
  lg: 'text-h2',
  xl: 'text-h1',
  '2xl': 'text-display',
};

export function PriceTag({
  cents,
  compareAtCents,
  prefix,
  suffix,
  size = 'md',
  live = false,
  liveLabel = 'Price',
  liveDelayMs = 500,
  pending = false,
  tone = 'default',
  className,
  ...money
}: PriceTagProps) {
  const amount = formatCents(cents, money);
  const was = compareAtCents !== undefined && compareAtCents > cents ? formatCents(compareAtCents, money) : null;
  const [announced, setAnnounced] = useState('');
  const muted = tone === 'inverse' ? 'text-on-dusk-muted' : 'text-ink-muted';

  useEffect(() => {
    if (!live) return;
    const t = setTimeout(() => setAnnounced(`${liveLabel} ${amount}${suffix ? ` ${suffix}` : ''}`), liveDelayMs);
    return () => clearTimeout(t);
  }, [live, amount, liveLabel, liveDelayMs, suffix]);

  return (
    <span className={cn('inline-flex flex-wrap items-baseline gap-x-1.5 transition-opacity duration-base', pending && 'opacity-50', className)} aria-busy={pending || undefined}>
      {prefix && <span className={cn('text-small', muted)}>{prefix}</span>}
      {was && (
        <>
          <s className={cn('text-small', muted)} aria-hidden>
            {was}
          </s>
          <span className="sr-only">Was {was}, now</span>
        </>
      )}
      <span
        className={cn(
          'font-display font-medium tabular-nums tracking-[-0.01em] [font-variant-numeric:lining-nums_tabular-nums]',
          tone === 'inverse' ? 'text-on-dusk' : 'text-ink',
          sizes[size],
        )}
      >
        {amount}
      </span>
      {suffix && <span className={cn('text-small', muted)}>{suffix}</span>}
      {live && (
        <span role="status" className="sr-only">
          {announced}
        </span>
      )}
    </span>
  );
}
