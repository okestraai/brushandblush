import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Container, Eyebrow, Reveal, Section, cn, focusRing } from '@bb/ui';

/**
 * Editorial page header band for utility pages (account, wishlist, custom flow, group pack): blush wash, eyebrow with
 * gold rule, light Fraunces headline (one italic <em> allowed), lede. brand-v2 §2 / §8.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  children,
  size = 'content',
  align = 'start',
  titleSize = 'h1',
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Extra content under the lede (actions, notices). */
  children?: ReactNode;
  size?: 'content' | 'wide' | 'reading';
  align?: 'start' | 'center';
  titleSize?: 'h1' | 'display' | 'display-l';
}) {
  const center = align === 'center';
  return (
    <Section tone="blush" spacing="none">
      <Container size={size} className={cn('pb-10 pt-10 lg:pb-14 lg:pt-16', center && 'text-center')}>
        <Reveal trigger="mount" className={cn(center && 'flex flex-col items-center')}>
          {eyebrow && <Eyebrow rule={!center}>{eyebrow}</Eyebrow>}
          <h1
            className={cn(
              'mt-4 text-balance font-display font-normal text-ink [&_em]:font-light [&_em]:italic [&_em]:text-primary',
              titleSize === 'h1' ? 'text-h1' : titleSize === 'display' ? 'text-display' : 'text-display-l',
            )}
          >
            {title}
          </h1>
          {description && <p className={cn('mt-4 max-w-2xl text-pretty text-lead text-ink-muted', center && 'mx-auto')}>{description}</p>}
          {children}
        </Reveal>
      </Container>
    </Section>
  );
}

const ACCOUNT_LINKS = [
  { to: '/account/orders', label: 'Orders' },
  { to: '/account/downloads', label: 'Downloads' },
  { to: '/account/designs', label: 'My designs' },
  { to: '/wishlist', label: 'Wishlist' },
  { to: '/account/privacy', label: 'Privacy' },
];

/** Account area (brand-v2 §8.8): side nav on desktop, horizontal pill links on phones, content on the right. */
export function AccountShell({ title, eyebrow = 'Your account', description, children }: { title: ReactNode; eyebrow?: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <>
      <PageHeader eyebrow={eyebrow} title={title} description={description} />
      <Container className="grid gap-8 pb-section pt-8 lg:grid-cols-12 lg:gap-12 lg:pt-12">
        <nav aria-label="Account" className="min-w-0 lg:col-span-3">
          <ul className="-mx-gutter flex gap-2 overflow-x-auto px-gutter [scrollbar-width:none] lg:mx-0 lg:flex-col lg:gap-1 lg:px-0">
            {ACCOUNT_LINKS.map((l) => (
              <li key={l.to} className="shrink-0">
                <NavLink
                  to={l.to}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-tap items-center whitespace-nowrap rounded-[10px] px-4 text-small font-medium transition-colors duration-base',
                      isActive ? 'bg-surface text-ink shadow-e1' : 'text-ink-muted hover:bg-surface/60 hover:text-ink',
                      focusRing,
                    )
                  }
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 lg:col-span-9">{children}</div>
      </Container>
    </>
  );
}
