import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { Heart, Menu, Search, ShoppingBag, User } from 'lucide-react';
import { Badge, IconButton, Sheet, ToastProvider, cn, focusRing } from '@bb/ui';
import { useCartLoader } from '../lib/commerce';

/**
 * Storefront layout (ia.md §3, ui-review-wave2 1.2): 56 px sticky top bar (menu, wordmark, search, cart with count),
 * left menu sheet on phones, full header on desktop, footer, and the ToastProvider around every page.
 * Kids variant (CAT-7): `/kids/*` and kids design pages render with the kids theme and kids-only nav links.
 */
type NavVariant = 'main' | 'kids';
interface NavVariantState {
  /** Set by pages that know their audience (e.g. the design page for a kids design); null = decide from the URL. */
  override: NavVariant | null;
  setOverride: (v: NavVariant | null) => void;
}
export const useNavVariant = create<NavVariantState>((set) => ({ override: null, setOverride: (override) => set({ override }) }));

const MAIN_NAV = [
  { to: '/couples', label: 'Couples' },
  { to: '/groups', label: 'Groups' },
  { to: '/kids', label: 'Kids' },
  { to: '/custom', label: 'Custom' },
];
const KIDS_NAV = [
  { to: '/kids', label: 'All kids designs' },
  { to: '/kids/dinosaurs', label: 'Dinosaurs' },
  { to: '/kids/space', label: 'Space' },
  { to: '/kids/animals', label: 'Animals' },
];
const FOOTER = [
  { to: '/help', label: 'Help' },
  { to: '/help/shipping', label: 'Shipping' },
  { to: '/help/returns', label: 'Returns' },
  { to: '/legal/licence', label: 'Download licence' },
  { to: '/legal/privacy', label: 'Privacy' },
  { to: '/legal/terms', label: 'Terms' },
  { to: '/legal/cookies', label: 'Cookie settings' },
];

function Wordmark() {
  return (
    <Link to="/" className={cn('font-display text-lead font-semibold tracking-tight text-ink whitespace-nowrap', focusRing)}>
      Brush and Blush
    </Link>
  );
}

function CartLink() {
  const cart = useCartLoader();
  const count = cart?.itemCount ?? 0;
  return (
    <Link to="/cart" aria-label={count ? `Cart, ${count} ${count === 1 ? 'item' : 'items'}` : 'Cart, empty'} className={cn('relative inline-flex min-h-tap min-w-tap items-center justify-center rounded-control text-ink hover:bg-surface-2', focusRing)}>
      <ShoppingBag aria-hidden className="h-6 w-6" />
      {count > 0 && (
        <span aria-hidden className="absolute right-1 top-1 min-w-[20px] rounded-chip bg-primary px-1 text-center text-small font-bold leading-5 text-primary-ink">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

function SearchForm({ onDone, autoFocus = false }: { onDone?: () => void; autoFocus?: boolean }) {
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
      <label htmlFor="site-search" className="sr-only">
        Search designs
      </label>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" />
      <input
        id="site-search"
        type="search"
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search designs"
        className={cn('min-h-tap w-full rounded-control border border-line-strong bg-surface pl-10 pr-4 text-body text-ink placeholder:text-ink-muted', focusRing)}
      />
    </form>
  );
}

export function Layout() {
  const location = useLocation();
  const { override, setOverride } = useNavVariant();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const variant: NavVariant = override ?? (location.pathname === '/kids' || location.pathname.startsWith('/kids/') ? 'kids' : 'main');
  const nav = variant === 'kids' ? KIDS_NAV : MAIN_NAV;

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
    setOverride(null);
  }, [location.pathname, setOverride]);

  return (
    <ToastProvider>
      <div data-theme={variant} className="flex min-h-screen flex-col bg-bg text-ink font-body">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-surface focus:px-4 focus:py-2">
          Skip to content
        </a>
        <header className="sticky top-0 z-40 border-b border-line bg-bg/95 backdrop-blur">
          {/* Phone: menu · wordmark · search · cart (56 px) */}
          <div className="flex h-14 items-center justify-between gap-2 px-2 lg:hidden">
            <IconButton label="Menu" icon={<Menu aria-hidden className="h-6 w-6" />} onClick={() => setMenuOpen(true)} />
            <Wordmark />
            <div className="flex items-center">
              <IconButton label="Search" icon={<Search aria-hidden className="h-6 w-6" />} onClick={() => setSearchOpen((v) => !v)} aria-expanded={searchOpen} />
              <CartLink />
            </div>
          </div>
          {searchOpen && (
            <div className="px-4 pb-3 lg:hidden">
              <SearchForm autoFocus onDone={() => setSearchOpen(false)} />
            </div>
          )}
          {/* Desktop: wordmark · nav · search, wishlist, account, cart */}
          <div className="mx-auto hidden h-16 max-w-6xl items-center gap-6 px-6 lg:flex">
            <Wordmark />
            <nav aria-label={variant === 'kids' ? 'Kids' : 'Main'} className="flex flex-1 justify-center gap-1">
              {nav.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === '/kids' && variant === 'kids'}
                  className={({ isActive }) => cn('rounded-control px-3 py-2 text-body font-medium hover:bg-surface-2', isActive ? 'text-primary' : 'text-ink', focusRing)}
                >
                  {n.label}
                </NavLink>
              ))}
            </nav>
            <div className="w-64">
              <SearchForm />
            </div>
            <div className="flex items-center">
              <Link to="/wishlist" aria-label="Wishlist" className={cn('inline-flex min-h-tap min-w-tap items-center justify-center rounded-control hover:bg-surface-2', focusRing)}>
                <Heart aria-hidden className="h-6 w-6" />
              </Link>
              <Link to="/account" aria-label="Account" className={cn('inline-flex min-h-tap min-w-tap items-center justify-center rounded-control hover:bg-surface-2', focusRing)}>
                <User aria-hidden className="h-6 w-6" />
              </Link>
              <CartLink />
            </div>
          </div>
        </header>

        <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu" side="left">
          <nav aria-label="Menu" className="flex flex-col">
            {nav.map((n) => (
              <Link key={n.to} to={n.to} className={cn('flex min-h-tap items-center justify-between rounded-control px-2 text-lead font-medium hover:bg-surface-2', focusRing)}>
                {n.label}
                {n.to === '/custom' && <CustomBadge />}
              </Link>
            ))}
            <hr className="my-3 border-line" />
            {[
              { to: '/wishlist', label: 'Wishlist' },
              { to: '/account/designs', label: 'My designs' },
              { to: '/account/orders', label: 'Orders' },
              { to: '/help', label: 'Help' },
              { to: '/account', label: 'Account' },
            ].map((n) => (
              <Link key={n.to} to={n.to} className={cn('flex min-h-tap items-center rounded-control px-2 text-body hover:bg-surface-2', focusRing)}>
                {n.label}
              </Link>
            ))}
          </nav>
        </Sheet>

        <main id="main" className="flex-1">
          <Outlet />
        </main>

        <footer className="mt-12 border-t border-line bg-surface-2">
          <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 md:flex-row md:items-center md:justify-between">
            <p className="font-display text-lead">Brush and Blush</p>
            <nav aria-label="Footer">
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-small">
                {FOOTER.map((f) => (
                  <li key={f.to}>
                    <Link to={f.to} className={cn('text-ink-muted hover:text-ink', focusRing)}>
                      {f.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </footer>
      </div>
    </ToastProvider>
  );
}

/** "Coming soon" only while the API says the custom switch is off (ui-review 2.1). */
function CustomBadge() {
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
  return off ? <Badge tone="neutral">Coming soon</Badge> : null;
}
