import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { ArrowRight, ChevronDown, Heart, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import type { CatalogNav } from '@bb/contracts';
import {
  Accordion,
  AnnouncementBar,
  Badge,
  Button,
  Container,
  Divider,
  DropdownMenu,
  Eyebrow,
  IconButton,
  ImageFrame,
  Section,
  Sheet,
  cn,
  focusRing,
  focusRingInverse,
} from '@bb/ui';
import { useCartLoader } from '../lib/commerce';
import { lifestyle, type LifestyleImage } from '../lib/lifestyle';
import { catalogApi } from '../pages/catalog/api';
import { useWishlistStore } from '../pages/wishlist/store';

/**
 * Storefront layout (ia.md §3, brand-v2 §8.1 / §8.9): announcement bar, sticky header that firms up on scroll
 * (wordmark, Couples / Groups / Kids / Custom with mega-menus on desktop, search, wishlist, account menu, cart with
 * counts), left menu sheet on phones, dusk footer with newsletter and link columns.
 * Kids variant (CAT-7): `/kids/*` and kids design pages render with the kids theme and kids-only nav links; no couples
 * imagery or menus appear there.
 */
type NavVariant = 'main' | 'kids';
interface NavVariantState {
  /** Set by pages that know their audience (e.g. the design page for a kids design); null = decide from the URL. */
  override: NavVariant | null;
  setOverride: (v: NavVariant | null) => void;
}
export const useNavVariant = create<NavVariantState>((set) => ({ override: null, setOverride: (override) => set({ override }) }));

interface NavEntry {
  to: string;
  label: string;
  /** Mega-menu content key (desktop). */
  menu?: 'couples' | 'groups' | 'kids' | 'kits';
}

const MAIN_NAV: NavEntry[] = [
  { to: '/couples', label: 'Couples', menu: 'couples' },
  { to: '/groups', label: 'Groups', menu: 'groups' },
  { to: '/kids', label: 'Kids', menu: 'kids' },
  { to: '/custom', label: 'Custom' },
  { to: '/kits', label: 'Kits', menu: 'kits' },
];
/** BUN-1, BUN-5: kits menu (desktop mega-menu and the phone menu). Couples and groups only; not in the kids nav (the shared footer links kits, as it links "For two"). */
const KITS_LINKS: Array<{ to: string; label: string }> = [
  { to: '/kits?kind=couples', label: 'Couples kits' },
  { to: '/kits?kind=group', label: 'Group kits' },
  { to: '/kits/build', label: 'Art only (build your own)' },
];
const KIDS_NAV: NavEntry[] = [
  { to: '/kids', label: 'All kids designs' },
  { to: '/kids/dinosaurs', label: 'Dinosaurs' },
  { to: '/kids/space', label: 'Space' },
  { to: '/kids/animals', label: 'Animals' },
];

const FOOTER_COLUMNS: Array<{ title: string; links: Array<{ to: string; label: string }> }> = [
  {
    title: 'Shop',
    links: [
      { to: '/couples', label: 'For two' },
      { to: '/groups', label: 'Groups & parties' },
      { to: '/kids', label: 'Kids' },
      { to: '/custom', label: 'From your photo' },
      { to: '/groups/pack', label: 'Build a group pack' },
      { to: '/kits', label: 'Curated kits' },
      { to: '/kits/build', label: 'Build an art bundle' },
    ],
  },
  {
    title: 'Help',
    links: [
      { to: '/help', label: 'Help' },
      { to: '/help/shipping', label: 'Shipping' },
      { to: '/help/returns', label: 'Returns' },
      { to: '/account/orders', label: 'Your orders' },
      { to: '/groups/events', label: 'Events & large groups' },
    ],
  },
  {
    title: 'The small print',
    links: [
      { to: '/legal/licence', label: 'Download licence' },
      { to: '/legal/privacy', label: 'Privacy' },
      { to: '/legal/terms', label: 'Terms' },
      { to: '/legal/cookies', label: 'Cookie settings' },
    ],
  },
];
/** Social profiles. Empty until the owner confirms handles (tasks/todo.md); entries without an href are not shown. */
const SOCIAL: Array<{ label: string; href: string }> = [];
const PAYMENT_MARKS = ['Visa', 'Mastercard', 'Amex', 'Apple Pay', 'Google Pay'];

/* --------------------------------------------------------------------------------------------- */

/** Nav data for the mega-menus: fetched once per page load and shared. */
let navPromise: Promise<CatalogNav | null> | null = null;
function useCatalogNav(enabled: boolean): CatalogNav | null {
  const [nav, setNav] = useState<CatalogNav | null>(null);
  useEffect(() => {
    if (!enabled) return;
    navPromise ??= catalogApi.nav().catch(() => null);
    let live = true;
    void navPromise.then((n) => live && setNav(n));
    return () => {
      live = false;
    };
  }, [enabled]);
  return nav;
}

function Wordmark({ inverse = false, className }: { inverse?: boolean; className?: string }) {
  return (
    <Link
      to="/"
      aria-label="Brush and Blush, home"
      className={cn(
        'whitespace-nowrap font-display text-[1.375rem] font-normal leading-none tracking-[-0.02em] lg:text-[1.625rem]',
        inverse ? cn('text-on-dusk', focusRingInverse) : cn('text-ink', focusRing),
        'rounded-[4px]',
        className,
      )}
    >
      Brush{' '}
      <em aria-hidden className={cn('font-light italic', inverse ? 'text-gold-on-dusk' : 'text-accent')}>
        &amp;
      </em>{' '}
      Blush
    </Link>
  );
}

const iconLink = cn(
  'relative inline-flex h-tap w-tap items-center justify-center rounded-full text-ink transition-colors duration-base hover:bg-ink/5',
  focusRing,
);

function CountDot({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden
      className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[0.6875rem] font-semibold leading-none text-primary-ink ring-2 ring-bg"
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function CartLink() {
  const cart = useCartLoader();
  const count = cart?.itemCount ?? 0;
  return (
    <Link to="/cart" aria-label={count ? `Cart, ${count} ${count === 1 ? 'item' : 'items'}` : 'Cart, empty'} className={iconLink}>
      <ShoppingBag aria-hidden strokeWidth={1.5} className="h-[22px] w-[22px]" />
      <CountDot count={count} />
    </Link>
  );
}

function WishlistLink({ className }: { className?: string }) {
  const { ids, status } = useWishlistStore();
  const count = status === 'ready' ? ids.size : 0;
  return (
    <Link to="/wishlist" aria-label={count ? `Wishlist, ${count} saved` : 'Wishlist'} className={cn(iconLink, className)}>
      <Heart aria-hidden strokeWidth={1.5} className="h-[22px] w-[22px]" />
      <CountDot count={count} />
    </Link>
  );
}

function AccountMenu() {
  const navigate = useNavigate();
  const go = (to: string) => () => navigate(to);
  return (
    <DropdownMenu
      trigger={
        <button type="button" aria-label="Account menu" className={iconLink}>
          <User aria-hidden strokeWidth={1.5} className="h-[22px] w-[22px]" />
        </button>
      }
      items={[
        { type: 'label', label: 'Your account' },
        { label: 'Orders', onSelect: go('/account/orders') },
        { label: 'Downloads', onSelect: go('/account/downloads') },
        { label: 'My designs', onSelect: go('/account/designs') },
        { label: 'Wishlist', onSelect: go('/wishlist') },
        { label: 'Privacy', onSelect: go('/account/privacy') },
        { type: 'separator' },
        { label: 'Sign in', onSelect: go('/sign-in') },
      ]}
    />
  );
}

function SearchForm({ onDone, autoFocus = false, id = 'site-search' }: { onDone?: () => void; autoFocus?: boolean; id?: string }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    navigate(`/search?q=${encodeURIComponent(q.trim())}`);
    onDone?.();
  };
  return (
    <form role="search" onSubmit={submit} className="relative w-full">
      <label htmlFor={id} className="sr-only">
        Search designs
      </label>
      <Search aria-hidden strokeWidth={1.5} className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" />
      <input
        id={id}
        type="search"
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search scenes: sunsets, Paris, dinosaurs…"
        className={cn(
          'min-h-[52px] w-full rounded-full border border-line-strong bg-surface pl-12 pr-28 text-body text-ink shadow-e1 placeholder:text-ink-muted',
          focusRing,
        )}
      />
      <Button type="submit" size="sm" className="absolute right-1.5 top-1/2 -translate-y-1/2">
        Search
      </Button>
    </form>
  );
}

/* ----------------------------------- Mega-menu (desktop) ------------------------------------- */

const MENU_FEATURE: Record<NonNullable<NavEntry['menu']>, { image: LifestyleImage; eyebrow: string; title: string; to: string; cta: string }> = {
  couples: { image: 'for-two', eyebrow: 'The couples collection', title: 'An evening for two', to: '/couples', cta: 'Shop all couples scenes' },
  groups: { image: 'groups', eyebrow: 'Parties & get-togethers', title: 'One host, everyone paints', to: '/groups/pack', cta: 'Build a group pack' },
  kids: { image: 'kids', eyebrow: 'For little artists', title: 'Washable, kid-safe kits', to: '/kids', cta: 'Shop all kids designs' },
  kits: { image: 'kit-flatlay', eyebrow: 'Curated kits', title: 'Several scenes, one box', to: '/kits', cta: 'See all kits' },
};

function MegaPanel({ menu, nav, id, onNavigate }: { menu: NonNullable<NavEntry['menu']>; nav: CatalogNav | null; id: string; onNavigate: () => void }) {
  const f = MENU_FEATURE[menu];
  const links: Array<{ to: string; label: string }> =
    menu === 'groups'
      ? [
          { to: '/groups', label: 'Designs for groups' },
          { to: '/groups/pack', label: 'Build a group pack' },
          { to: '/groups/events', label: 'Events for 30+' },
        ]
      : menu === 'kits'
        ? KITS_LINKS
        : [
          { to: `/${menu}`, label: menu === 'kids' ? 'All kids designs' : 'All couples scenes' },
          ...(nav?.collections.find((c) => c.slug === menu)?.categories ?? []).map((c) => ({ to: `/${menu}/${c.slug}`, label: c.name })),
        ];
  return (
    <div id={id} className="absolute inset-x-0 top-full border-t border-line bg-surface shadow-e3 motion-safe:animate-fade-in">
      <Container size="wide" className="grid grid-cols-12 gap-10 py-10">
        <div className="col-span-7 xl:col-span-8">
          <Eyebrow rule>{menu === 'groups' ? 'Groups' : menu === 'kids' ? 'Kids' : menu === 'kits' ? 'Kits' : 'Couples'}</Eyebrow>
          <ul className={cn('mt-6 grid gap-x-10 gap-y-1', links.length > 6 ? 'grid-cols-3' : 'grid-cols-2')}>
            {links.map((l) => (
              <li key={l.to}>
                <Link
                  to={l.to}
                  onClick={onNavigate}
                  className={cn('group flex min-h-[40px] items-center gap-2 rounded-[6px] text-body text-ink transition-colors hover:text-primary', focusRing)}
                >
                  <span className="underline-offset-[6px] decoration-primary/40 group-hover:underline">{l.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <Link to={f.to} onClick={onNavigate} className={cn('group relative col-span-5 block overflow-hidden rounded-card xl:col-span-4', focusRing)}>
          <ImageFrame {...lifestyle(f.image, '420px')} aspect="landscape" zoomOnHover scrim />
          <span className="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-6 text-on-dusk">
            <span className="text-eyebrow uppercase text-on-dusk/80">{f.eyebrow}</span>
            <span className="font-display text-h3 font-normal">{f.title}</span>
            <span className="mt-1 inline-flex items-center gap-1.5 text-small underline-offset-4 group-hover:underline">
              {f.cta} <ArrowRight aria-hidden className="h-4 w-4" />
            </span>
          </span>
        </Link>
      </Container>
    </div>
  );
}

function DesktopNav({ items, variant }: { items: NavEntry[]; variant: NavVariant }) {
  const [open, setOpen] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const nav = useCatalogNav(variant === 'main');
  const location = useLocation();
  const baseId = useId();
  useEffect(() => setOpen(null), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const enter = (key: string | null) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(key), key ? 90 : 160);
  };

  return (
    <nav
      aria-label={variant === 'kids' ? 'Kids' : 'Main'}
      className="hidden flex-1 justify-center lg:flex"
      onMouseLeave={() => enter(null)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(null);
      }}
    >
      <ul className="flex items-center gap-1 xl:gap-3">
        {items.map((n) => {
          const panelId = `${baseId}-${n.menu ?? n.to}`;
          const isOpen = open === n.menu;
          return (
            <li key={n.to} className="flex items-center" onMouseEnter={() => enter(n.menu ?? null)}>
              <NavLink
                to={n.to}
                end={n.to === '/kids' && variant === 'kids'}
                className={({ isActive }) =>
                  cn(
                    'relative rounded-[6px] px-3 py-2 text-small font-medium tracking-[0.01em] text-ink transition-colors duration-base hover:text-primary',
                    'after:absolute after:inset-x-3 after:-bottom-1 after:h-px after:origin-left after:bg-primary after:transition-transform after:duration-slow after:ease-emphasized',
                    isActive || isOpen ? 'after:scale-x-100' : 'after:scale-x-0',
                    focusRing,
                  )
                }
              >
                {n.label}
              </NavLink>
              {n.menu && (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? panelId : undefined}
                  aria-label={`${n.label} menu`}
                  onClick={() => setOpen(isOpen ? null : n.menu!)}
                  className={cn('-ml-2 inline-flex h-8 w-6 items-center justify-center rounded-[6px] text-ink-muted hover:text-ink', focusRing)}
                >
                  <ChevronDown aria-hidden strokeWidth={1.5} className={cn('h-3.5 w-3.5 transition-transform duration-base', isOpen && 'rotate-180')} />
                </button>
              )}
              {n.menu && isOpen && <MegaPanel menu={n.menu} nav={nav} id={panelId} onNavigate={() => setOpen(null)} />}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/* --------------------------------------------------------------------------------------------- */

export function Layout() {
  const location = useLocation();
  const { override, setOverride } = useNavVariant();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const variant: NavVariant = override ?? (location.pathname === '/kids' || location.pathname.startsWith('/kids/') ? 'kids' : 'main');
  const nav = variant === 'kids' ? KIDS_NAV : MAIN_NAV;

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
    setOverride(null);
  }, [location.pathname, setOverride]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div data-theme={variant} className="flex min-h-screen flex-col bg-bg font-body text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-toast focus:rounded-control focus:bg-surface focus:px-4 focus:py-2 focus:shadow-e3"
      >
        Skip to content
      </a>
      <AnnouncementBar action={<Link to="/help/shipping">Details</Link>}>
        {variant === 'kids' ? 'Washable, kid-safe supplies in every kids kit' : 'Free shipping on kits over $60'}
      </AnnouncementBar>
      <header
        data-scrolled={scrolled || searchOpen}
        className={cn(
          'sticky top-0 z-header border-b border-transparent bg-bg/80 backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-base',
          'data-[scrolled=true]:border-line data-[scrolled=true]:bg-surface/90 data-[scrolled=true]:shadow-e1',
        )}
      >
        <Container size="wide" className="flex h-16 items-center gap-2 lg:h-20 lg:gap-6">
          <div className="flex flex-1 items-center gap-1 lg:flex-none">
            <IconButton className="-ml-2 lg:hidden" label="Menu" icon={<Menu aria-hidden strokeWidth={1.5} className="h-6 w-6" />} onClick={() => setMenuOpen(true)} />
            <Wordmark className="hidden lg:inline-block" />
          </div>
          <Wordmark className="lg:hidden" />
          <DesktopNav items={nav} variant={variant} />
          <div className="flex flex-1 items-center justify-end gap-0.5 lg:flex-none">
            <IconButton
              label={searchOpen ? 'Close search' : 'Search'}
              icon={searchOpen ? <X aria-hidden strokeWidth={1.5} className="h-[22px] w-[22px]" /> : <Search aria-hidden strokeWidth={1.5} className="h-[22px] w-[22px]" />}
              onClick={() => setSearchOpen((v) => !v)}
              aria-expanded={searchOpen}
              className="rounded-full"
            />
            <WishlistLink className="hidden sm:inline-flex" />
            <span className="hidden sm:inline-flex">
              <AccountMenu />
            </span>
            <CartLink />
          </div>
        </Container>
        {searchOpen && (
          <div className="border-t border-line bg-surface/95 motion-safe:animate-fade-in">
            <Container size="reading" className="py-5 lg:py-7">
              <SearchForm autoFocus onDone={() => setSearchOpen(false)} />
            </Container>
          </div>
        )}
      </header>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu" side="left">
        <nav aria-label="Menu" className="flex flex-col">
          <Eyebrow rule className="mb-3">
            {variant === 'kids' ? 'Kids' : 'Shop'}
          </Eyebrow>
          {nav.map((n) => (
            <div key={n.to}>
              <Link
                to={n.to}
                className={cn('flex min-h-[56px] items-center justify-between gap-3 rounded-[8px] font-display text-h2 font-normal text-ink hover:text-primary', focusRing)}
              >
                {n.label}
                {n.to === '/custom' ? <CustomBadge /> : <ArrowRight aria-hidden strokeWidth={1.25} className="h-5 w-5 text-ink-muted" />}
              </Link>
              {n.menu === 'kits' && (
                <ul aria-label="Kits" className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
                  {KITS_LINKS.map((k) => (
                    <li key={k.to}>
                      <Link to={k.to} className={cn('inline-flex min-h-tap items-center rounded-[8px] text-small text-ink-muted hover:text-ink', focusRing)}>
                        {k.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          <Divider variant="rule" className="my-6" />
          {[
            { to: '/wishlist', label: 'Wishlist' },
            { to: '/account/designs', label: 'My designs' },
            { to: '/account/orders', label: 'Orders' },
            { to: '/help', label: 'Help' },
            { to: '/sign-in', label: 'Sign in' },
          ].map((n) => (
            <Link key={n.to} to={n.to} className={cn('flex min-h-tap items-center rounded-[8px] text-body text-ink-muted hover:text-ink', focusRing)}>
              {n.label}
            </Link>
          ))}
          {variant === 'main' && (
            <Link to="/custom" className={cn('group relative mt-8 block overflow-hidden rounded-card', focusRing)}>
              <ImageFrame {...lifestyle('custom-photo', '380px')} aspect="landscape" scrim zoomOnHover />
              <span className="absolute inset-x-0 bottom-0 p-5 text-on-dusk">
                <span className="block text-eyebrow uppercase text-on-dusk/80">Custom outlines</span>
                <span className="font-display text-h3 font-normal">Colour your own photo</span>
              </span>
            </Link>
          )}
        </nav>
      </Sheet>

      <main id="main" className="flex-1">
        <Outlet />
      </main>

      <SiteFooter variant={variant} />
    </div>
  );
}

/* ----------------------------------------- Footer -------------------------------------------- */

function FooterLinks({ links }: { links: Array<{ to: string; label: string }> }) {
  return (
    <ul className="space-y-1">
      {links.map((l) => (
        <li key={l.to}>
          <Link to={l.to} className={cn('inline-flex min-h-[36px] items-center rounded-[4px] text-small text-on-dusk-muted transition-colors hover:text-on-dusk', focusRingInverse)}>
            {l.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Newsletter() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
      <div className="lg:col-span-6">
        <Eyebrow tone="gold" rule>
          The Sunday letter
        </Eyebrow>
        <h2 className="mt-4 text-balance font-display text-h1 font-normal text-on-dusk">
          New scenes, first. <em className="font-light italic text-gold-on-dusk">Once</em> a month.
        </h2>
      </div>
      <form
        className="lg:col-span-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) setSent(true);
        }}
      >
        <label htmlFor="newsletter-email" className="text-small text-on-dusk-muted">
          Your email
        </label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <input
            id="newsletter-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className={cn('min-h-[52px] flex-1 rounded-full border border-on-dusk/20 bg-dusk-raised px-5 text-body text-on-dusk placeholder:text-on-dusk-muted/70', focusRingInverse)}
          />
          <Button type="submit" variant="inverse" size="lg">
            Sign me up
          </Button>
        </div>
        <p role="status" aria-live="polite" className="mt-3 min-h-[22px] text-small text-on-dusk-muted">
          {/* No newsletter endpoint yet (tasks/todo.md): say so honestly instead of pretending to subscribe. */}
          {sent ? 'Thank you. Our letter launches soon, and sign-ups open with it; we haven’t stored your email yet.' : 'No spam. Unsubscribe in one click.'}
        </p>
      </form>
    </div>
  );
}

function SiteFooter({ variant }: { variant: NavVariant }) {
  return (
    <Section tone="dusk" as="footer" spacing="compact" className="mt-auto">
      <Container size="wide">
        {variant === 'main' && (
          <>
            <Newsletter />
            <Divider tone="inverse" className="my-12 lg:my-16" />
          </>
        )}
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-4">
            <Wordmark inverse />
            <p className="max-w-xs text-small text-on-dusk-muted">Pre-drawn scenes, the right paper and paints, at your door. Colouring kits for slow evenings together.</p>
            {SOCIAL.filter((s) => s.href).length > 0 && (
              <ul className="flex gap-4 text-small">
                {SOCIAL.filter((s) => s.href).map((s) => (
                  <li key={s.label}>
                    <a href={s.href} rel="noreferrer" target="_blank" className={cn('text-on-dusk-muted hover:text-on-dusk', focusRingInverse)}>
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {/* Phones: collapsible columns. */}
          <nav aria-label="Footer" className="lg:hidden">
            <Accordion
              tone="inverse"
              headingLevel={2}
              items={FOOTER_COLUMNS.map((c) => ({ value: c.title, title: c.title, content: <FooterLinks links={c.links} /> }))}
            />
          </nav>
          <nav aria-label="Footer" className="hidden gap-8 lg:col-span-8 lg:grid lg:grid-cols-3">
            {FOOTER_COLUMNS.map((c) => (
              <div key={c.title}>
                <h2 className="text-eyebrow uppercase text-gold-on-dusk">{c.title}</h2>
                <div className="mt-4">
                  <FooterLinks links={c.links} />
                </div>
              </div>
            ))}
          </nav>
        </div>
        <Divider tone="inverse" className="my-10" />
        <div className="flex flex-col gap-4 text-micro text-on-dusk-muted md:flex-row md:items-center md:justify-between">
          <p>© {new Date().getFullYear()} Brush and Blush. Made for slow evenings.</p>
          <ul aria-label="Payment methods we accept" className="flex flex-wrap gap-2">
            {PAYMENT_MARKS.map((m) => (
              <li key={m} className="rounded-tag border border-on-dusk/20 px-2 py-1 tracking-[0.04em]">
                {m}
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </Section>
  );
}

/** "Coming soon" only while the API says the custom switch is off (ui-review 2.1). */
function CustomBadge(): ReactNode {
  const [off, setOff] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/api/settings/public', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { CUSTOM_OUTLINES_ENABLED?: boolean } | null) => live && setOff(s?.CUSTOM_OUTLINES_ENABLED === false))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return off ? <Badge tone="neutral">Coming soon</Badge> : <ArrowRight aria-hidden strokeWidth={1.25} className="h-5 w-5 text-ink-muted" />;
}
