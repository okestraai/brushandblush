import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../utils/cn';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'article' | 'section' | 'li' | 'aside';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  /** default: white card. sunken: oat panel. highlight: accent border (de-dup prompt, notices). */
  tone?: 'default' | 'sunken' | 'highlight';
}

const paddings = { none: '', sm: 'p-3', md: 'p-4', lg: 'p-6' };
const tones = {
  default: 'bg-surface border border-line shadow-card',
  sunken: 'bg-surface-2',
  highlight: 'bg-surface border-2 border-accent',
};

export const Card = forwardRef<HTMLElement, CardProps>(function Card(
  { as: Tag = 'div', padding = 'md', tone = 'default', className, ...rest },
  ref,
) {
  return <Tag ref={ref as never} className={cn('rounded-card text-ink', tones[tone], paddings[padding], className)} {...rest} />;
});
