import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../utils/cn';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'article' | 'section' | 'li' | 'aside';
  padding?: 'none' | 'sm' | 'md' | 'lg' | 'xl';
  /**
   * default   warm-white card, hairline, resting shadow (e1).
   * elevated  no hairline, deeper shadow (e2): summaries, the order panel, featured content.
   * sunken    parchment panel, no shadow: grouped settings, info blocks inside a card.
   * outline   transparent with a hairline: quiet lists on tinted bands.
   * highlight gold wash with a gold edge: de-dup prompt, notices, "gift" callouts.
   * dusk      deep aubergine with cream text: promos inside light pages (use FeatureBand for full-width).
   */
  tone?: 'default' | 'elevated' | 'sunken' | 'outline' | 'highlight' | 'dusk';
  /** Hover lift (shadow e1 → e3, 2px rise). For whole-card links only. */
  interactive?: boolean;
}

const paddings = { none: '', sm: 'p-3', md: 'p-4 sm:p-5', lg: 'p-6 sm:p-7', xl: 'p-7 sm:p-10' };
const tones = {
  default: 'bg-surface text-ink border border-line/80 shadow-e1',
  elevated: 'bg-surface text-ink shadow-e2',
  sunken: 'bg-surface-2 text-ink',
  outline: 'bg-transparent text-ink border border-line',
  highlight: 'bg-accent-soft text-ink border border-accent/60',
  dusk: 'bg-dusk text-on-dusk shadow-e2',
};

export const Card = forwardRef<HTMLElement, CardProps>(function Card(
  { as: Tag = 'div', padding = 'md', tone = 'default', interactive = false, className, ...rest },
  ref,
) {
  return (
    <Tag
      ref={ref as never}
      data-surface={tone === 'dusk' ? 'dusk' : undefined}
      className={cn(
        'rounded-card',
        tones[tone],
        paddings[padding],
        interactive &&
          'transition-[box-shadow,transform] duration-slow ease-emphasized hover:-translate-y-0.5 hover:shadow-e3 motion-reduce:hover:translate-y-0',
        className,
      )}
      {...rest}
    />
  );
});
