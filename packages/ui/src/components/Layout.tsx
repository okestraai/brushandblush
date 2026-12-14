import { createElement, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../utils/cn';

/* ------------------------------------------------------------------------------------------------
 * Container: page width + fluid gutters. Every page section's content sits in one.
 * ---------------------------------------------------------------------------------------------- */

export interface ContainerProps extends HTMLAttributes<HTMLElement> {
  /** content 1216px (default) · wide 1440px (editorial grids, heroes) · reading 640px (prose, forms) · narrow 448px. */
  size?: 'content' | 'wide' | 'reading' | 'narrow' | 'full';
  as?: 'div' | 'section' | 'header' | 'footer' | 'main' | 'nav';
}

const containerSizes = {
  content: 'max-w-content',
  wide: 'max-w-wide',
  reading: 'max-w-reading',
  narrow: 'max-w-narrow',
  full: 'max-w-none',
};

export function Container({ size = 'content', as = 'div', className, ...rest }: ContainerProps) {
  return createElement(as, { className: cn('mx-auto w-full px-gutter', containerSizes[size], className), ...rest });
}

/* ------------------------------------------------------------------------------------------------
 * Section: a full-width band with the vertical rhythm. Alternate tones to build depth down the page.
 * ---------------------------------------------------------------------------------------------- */

export type SectionTone = 'bg' | 'surface' | 'sunken' | 'blush' | 'gold' | 'dusk';

export interface SectionProps extends HTMLAttributes<HTMLElement> {
  /**
   * bg ivory (default) · surface warm white · sunken parchment · blush rose wash gradient ·
   * gold antique-gold wash (sparingly: gifting, offers) · dusk deep aubergine with cream text (see FeatureBand).
   */
  tone?: SectionTone;
  /** default py-section (64→128px) · compact py-section-sm (40→72px) · none. */
  spacing?: 'default' | 'compact' | 'none';
  as?: 'section' | 'div' | 'aside' | 'footer';
  /** Wrap children in a Container of this size. Omit to place your own. */
  container?: ContainerProps['size'];
}

const sectionTones: Record<SectionTone, string> = {
  bg: 'bg-bg text-ink',
  surface: 'bg-surface text-ink',
  sunken: 'bg-surface-2 text-ink',
  blush: 'bg-blush-wash text-ink',
  gold: 'bg-accent-soft text-ink',
  dusk: 'bg-dusk bg-dusk-glow text-on-dusk',
};
const sectionSpacing = { default: 'py-section', compact: 'py-section-sm', none: '' };

export function Section({ tone = 'bg', spacing = 'default', as = 'section', container, className, children, ...rest }: SectionProps) {
  return createElement(
    as,
    {
      'data-surface': tone === 'dusk' ? 'dusk' : undefined,
      className: cn('relative isolate', sectionTones[tone], sectionSpacing[spacing], className),
      ...rest,
    },
    container ? <Container size={container}>{children}</Container> : children,
  );
}

/* ------------------------------------------------------------------------------------------------
 * Eyebrow: the small tracked overline above headings ("THE COUPLES COLLECTION").
 * ---------------------------------------------------------------------------------------------- */

export interface EyebrowProps extends HTMLAttributes<HTMLElement> {
  /** muted (default) ink-muted · primary rosewood · gold gold-on-dusk (dusk bands only) · inverse cream-muted. */
  tone?: 'muted' | 'primary' | 'gold' | 'inverse';
  /** Short gold rule before the text. */
  rule?: boolean;
  as?: 'p' | 'span' | 'div';
}

const eyebrowTones = {
  muted: 'text-ink-muted',
  primary: 'text-primary',
  gold: 'text-gold-on-dusk',
  inverse: 'text-on-dusk-muted',
};

export function Eyebrow({ tone = 'muted', rule = false, as = 'p', className, children, ...rest }: EyebrowProps) {
  return createElement(
    as,
    { className: cn('inline-flex items-center gap-3 text-eyebrow uppercase', eyebrowTones[tone], className), ...rest },
    rule && <span aria-hidden className="h-px w-8 bg-accent" />,
    children,
  );
}

/* ------------------------------------------------------------------------------------------------
 * SectionHeader: eyebrow + headline + lede + action. Opens every content section.
 * ---------------------------------------------------------------------------------------------- */

export interface SectionHeaderProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Usually a link styled with buttonClasses({ variant: 'link' }) — "View all couples designs". */
  action?: ReactNode;
  align?: 'start' | 'center';
  /** Heading element. Pages have exactly one h1. */
  as?: 'h1' | 'h2' | 'h3';
  /** Visual size, independent of the element: display-xl (home hero only) … h3. */
  size?: 'display-xl' | 'display-l' | 'display' | 'h1' | 'h2' | 'h3';
  /** inverse for dusk bands. */
  tone?: 'default' | 'inverse';
  /** Gold rule before the eyebrow. */
  rule?: boolean;
  className?: string;
  id?: string;
}

const headerSizes = {
  'display-xl': 'text-display-xl',
  'display-l': 'text-display-l',
  display: 'text-display',
  h1: 'text-h1',
  h2: 'text-h2',
  h3: 'text-h3',
};

export function SectionHeader({
  eyebrow,
  title,
  description,
  action,
  align = 'start',
  as = 'h2',
  size = 'h2',
  tone = 'default',
  rule = false,
  className,
  id,
}: SectionHeaderProps) {
  const inverse = tone === 'inverse';
  const center = align === 'center';
  return (
    <div
      className={cn(
        'flex flex-col gap-6',
        center ? 'items-center text-center' : 'md:flex-row md:items-end md:justify-between',
        className,
      )}
    >
      <div className={cn('flex max-w-3xl flex-col gap-4', center && 'items-center')}>
        {eyebrow && (
          <Eyebrow tone={inverse ? 'gold' : 'muted'} rule={rule && !center}>
            {eyebrow}
          </Eyebrow>
        )}
        {createElement(
          as,
          {
            id,
            className: cn(
              'text-balance font-display font-normal [&_em]:italic [&_em]:font-light',
              inverse ? 'text-on-dusk [&_em]:text-gold-on-dusk' : 'text-ink [&_em]:text-primary',
              headerSizes[size],
            ),
          },
          title,
        )}
        {description && (
          <p className={cn('max-w-2xl text-pretty text-lead', inverse ? 'text-on-dusk-muted' : 'text-ink-muted')}>{description}</p>
        )}
      </div>
      {action && <div className={cn('shrink-0', !center && 'md:pb-1.5')}>{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * FeatureBand: full-width dusk band with optional media. Max one per screenful; never two in a row.
 * ---------------------------------------------------------------------------------------------- */

export interface FeatureBandProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Buttons: <Button variant="inverse"> then <Button variant="outline-inverse">. */
  actions?: ReactNode;
  /** An <ImageFrame> or <img>. Sits right on desktop, below the text on phones. */
  media?: ReactNode;
  mediaPosition?: 'start' | 'end';
  /** Extra content under the actions (feature list, stats). */
  children?: ReactNode;
  as?: 'h2' | 'h3';
  className?: string;
}

export function FeatureBand({ eyebrow, title, description, actions, media, mediaPosition = 'end', children, as = 'h2', className }: FeatureBandProps) {
  return (
    <Section tone="dusk" className={cn('overflow-hidden', className)}>
      <Container>
        <div className={cn('grid items-center gap-12 lg:gap-20', media && 'lg:grid-cols-2')}>
          <div className={cn('flex flex-col gap-8', media && mediaPosition === 'start' && 'lg:order-2')}>
            <SectionHeader eyebrow={eyebrow} title={title} description={description} as={as} size="display" tone="inverse" rule />
            {actions && <div className="flex flex-col gap-3 sm:flex-row sm:items-center">{actions}</div>}
            {children}
          </div>
          {media && <div className="relative">{media}</div>}
        </div>
      </Container>
    </Section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Divider: hairline, or a gold ornament (line · diamond · line) between editorial sections.
 * ---------------------------------------------------------------------------------------------- */

export interface DividerProps {
  variant?: 'line' | 'ornament' | 'rule';
  /** inverse on dusk. */
  tone?: 'default' | 'inverse';
  className?: string;
}

export function Divider({ variant = 'line', tone = 'default', className }: DividerProps) {
  const lineColor = tone === 'inverse' ? 'bg-on-dusk/15' : 'bg-line';
  if (variant === 'ornament') {
    return (
      <div role="separator" className={cn('flex items-center justify-center gap-4', className)}>
        <span aria-hidden className={cn('h-px w-16 sm:w-24', lineColor)} />
        <span aria-hidden className="h-1.5 w-1.5 rotate-45 bg-accent" />
        <span aria-hidden className="h-2 w-2 rotate-45 border border-accent" />
        <span aria-hidden className="h-1.5 w-1.5 rotate-45 bg-accent" />
        <span aria-hidden className={cn('h-px w-16 sm:w-24', lineColor)} />
      </div>
    );
  }
  if (variant === 'rule') {
    return <hr className={cn('h-px border-0 bg-gold-rule opacity-70', className)} />;
  }
  return <hr className={cn('h-px border-0', lineColor, className)} />;
}

/* ------------------------------------------------------------------------------------------------
 * AnnouncementBar: thin dusk strip above the header. One message; optional link.
 * ---------------------------------------------------------------------------------------------- */

export interface AnnouncementBarProps {
  children: ReactNode;
  /** e.g. <a href="/shipping" className="underline …">Details</a> */
  action?: ReactNode;
  className?: string;
}

export function AnnouncementBar({ children, action, className }: AnnouncementBarProps) {
  return (
    <div data-surface="dusk" className={cn('bg-dusk text-on-dusk', className)}>
      <Container className="flex min-h-[36px] items-center justify-center gap-3 py-1.5 text-center text-micro tracking-[0.04em] sm:text-small">
        <span aria-hidden className="hidden h-1 w-1 rotate-45 bg-gold-on-dusk sm:inline-block" />
        <span>{children}</span>
        {action && <span className="text-gold-on-dusk [&_a]:underline [&_a]:decoration-gold-on-dusk/50 [&_a]:underline-offset-4">{action}</span>}
        <span aria-hidden className="hidden h-1 w-1 rotate-45 bg-gold-on-dusk sm:inline-block" />
      </Container>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * StatCard: admin KPI tile (dense, neutral). Also used for "In your kit" counts on the storefront.
 * ---------------------------------------------------------------------------------------------- */

export interface StatCardProps {
  label: string;
  value: ReactNode;
  /** e.g. "+12% vs last week" or "3 need review". Words, not colour alone. */
  delta?: ReactNode;
  deltaTone?: 'neutral' | 'success' | 'warning' | 'danger';
  icon?: ReactNode;
  className?: string;
}

const deltaTones = { neutral: 'text-ink-muted', success: 'text-success', warning: 'text-warning', danger: 'text-danger' };

export function StatCard({ label, value, delta, deltaTone = 'neutral', icon, className }: StatCardProps) {
  return (
    <div className={cn('flex flex-col gap-2 rounded-card border border-line/80 bg-surface p-4 shadow-e1 sm:p-5', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-eyebrow uppercase text-ink-muted">{label}</span>
        {icon && <span aria-hidden className="text-ink-muted [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
      </div>
      <span className="font-display text-h1 font-normal tabular-nums text-ink">{value}</span>
      {delta && <span className={cn('text-small', deltaTones[deltaTone])}>{delta}</span>}
    </div>
  );
}
