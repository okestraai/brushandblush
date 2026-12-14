import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AdminArea, AuthUser } from '@bb/contracts';
import { ChevronRight, ChevronsLeft, ChevronsRight, CornerDownLeft, Keyboard, LayoutDashboard, LogOut, Search, TimerReset } from 'lucide-react';
import { Badge, Button, Container, Dialog, DropdownMenu, EmptyState, Tooltip, cn, focusRing, focusRingInverse } from '@bb/ui';
import { ApiError, areas as fetchAreas, counts as fetchCounts, me, signOut } from './api';
import { SignIn } from './SignIn';
import { chordTarget } from './lib/keys';
import { environmentOf } from './lib/format';
import { AREA_PATH, areaForPath, navItems } from './lib/nav';
import { AREA_META, GROUP_ORDER } from './ui/nav-meta';
import { Kbd, Wordmark } from './ui/kit';
import { ReviewQueuePage } from './pages/ReviewQueue';
import { CatalogPage } from './pages/Catalog';
import { PricesPage } from './pages/Prices';
import { OrdersPage } from './pages/Orders';
import { SettingsPage } from './pages/Settings';
import { AuditPage } from './pages/Audit';
import { PipelinePage } from './pages/Pipeline';
import { OverviewPage, type QueueCounts } from './pages/Overview';
import { UploadModerationPage } from './custom-moderation/UploadModerationPage';
import { CustomerReviewsPage } from './pages/CustomerReviews';

const SESSION_MS = 12 * 3600_000;
const COLLAPSE_KEY = 'bb.admin.sidebar';

function usePath(): [string, (p: string) => void] {
  const read = () => window.location.hash.replace(/^#/, '') || '/';
  const [path, setPath] = useState(read);
  useEffect(() => {
    const on = () => setPath(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  // Each new page opens at the top (2026-12-13); query-only changes (filters, paging params) keep the scroll.
  const route = path.split('?')[0];
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [route]);
  return [path, (p) => (window.location.hash = p)];
}

/** M6 admin console shell (admin.md §1): role-scoped nav, environment chip, counts, session warning. */
export function Console() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<AdminArea[]>([]);
  const [badge, setBadge] = useState<QueueCounts>({});
  const [path, go] = usePath();
  const [signedInAt, setSignedInAt] = useState(Date.now());
  const [expiring, setExpiring] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === 'collapsed');
  const [palette, setPalette] = useState(false);
  const chord = useRef<string | null>(null);
  const env = environmentOf(window.location.hostname);

  const load = useCallback(async () => {
    try {
      const u = await me();
      if (u.role === 'customer' || !u.mfaVerified) {
        setUser(null);
        if (u.role === 'customer') setNotice('This console is for staff only.');
      } else setUser(u);
    } catch {
      setUser(null);
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const refreshCounts = useCallback(() => {
    fetchCounts().then(
      (c) => setBadge({ review: c.review, needsSecond: c.needsSecond, uploads: c.uploads, reviews: c.reviews }),
      () => undefined,
    );
  }, []);

  useEffect(() => {
    if (!user) return;
    fetchAreas().then(
      (a) => setAllowed(a.areas),
      (e) => {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setUser(null);
      },
    );
    refreshCounts();
    const t = setInterval(refreshCounts, 60_000);
    return () => clearInterval(t);
  }, [user, refreshCounts]);

  // Session expiry warning 2 min before the 12 h staff session ends.
  useEffect(() => {
    if (!user) return;
    const t = setInterval(() => setExpiring(Date.now() - signedInAt > SESSION_MS - 120_000), 30_000);
    return () => clearInterval(t);
  }, [user, signedInAt]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      // Ctrl/Cmd+K: jump-to palette (navigation only).
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!user) return;
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      const target = chordTarget(chord.current, e.key);
      chord.current = e.key === 'g' ? 'g' : null;
      if (target && allowed.includes(target)) go(AREA_PATH[target]);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [allowed, go, user]);

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? 'expanded' : 'collapsed');
      return !c;
    });

  if (checking) return <BootScreen />;
  if (!user)
    return (
      <SignIn
        notice={notice}
        onSignedIn={(u) => {
          setSignedInAt(Date.now());
          setNotice(null);
          setUser(u);
        }}
      />
    );

  const overview = (path === '/' || path === '/overview') && allowed.length > 0;
  const area = overview ? null : areaForPath(path, allowed);
  const nav = navItems(allowed);
  const page = (() => {
    if (overview) return <OverviewPage user={user} allowed={allowed} counts={badge} go={go} />;
    switch (area) {
      case 'review':
        return <ReviewQueuePage user={user} onChanged={refreshCounts} />;
      case 'catalog':
        return <CatalogPage user={user} path={path} go={go} />;
      case 'prices':
        return <PricesPage />;
      case 'orders':
        return <OrdersPage path={path} go={go} />;
      case 'settings':
        return <SettingsPage />;
      case 'audit':
        return <AuditPage />;
      case 'pipeline':
        return <PipelinePage />;
      case 'uploads':
        // ADM-8 / G-36: moderators only (ADMIN_AREAS.uploads is owner-excluded); the API also refuses everyone else.
        return user.role === 'moderator' && user.mfaVerified ? <UploadModerationPage /> : <EmptyState title="Only moderators can open the upload queue." />;
      case 'reviews':
        return <CustomerReviewsPage user={user} onChanged={refreshCounts} />;
      default:
        return <EmptyState title="Your role has no admin areas." description="Ask the store owner to give your account a staff role." />;
    }
  })();

  const crumbs: Array<{ label: string; href?: string }> = [{ label: 'Admin', href: allowed.length ? '#/' : undefined }];
  if (overview) crumbs.push({ label: 'Overview' });
  else if (area) {
    const detail = area === 'orders' ? decodeURIComponent(path.split('/')[2] ?? '') : '';
    crumbs.push({ label: navItems([area])[0]?.label ?? area, href: detail ? `#${AREA_PATH[area]}` : undefined });
    if (detail) crumbs.push({ label: detail });
  }

  return (
    <div className="flex min-h-screen bg-bg text-ink">
      <a href="#main" className={cn('sr-only z-toast rounded-control bg-surface px-4 py-2 text-small shadow-e3 focus:not-sr-only focus:fixed focus:left-4 focus:top-3', focusRing)}>
        Skip to content
      </a>
      <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} nav={nav} area={area} overview={overview} counts={badge} hasAreas={allowed.length > 0} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-header flex h-14 items-center gap-4 border-b border-line bg-surface/90 px-6 backdrop-blur-md">
          <nav aria-label="Breadcrumb" className="min-w-0">
            <ol className="flex items-center gap-1.5 text-small">
              {crumbs.map((c, i) => (
                <li key={i} className="flex min-w-0 items-center gap-1.5">
                  {i > 0 && <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-ink-muted/70" />}
                  {c.href && i < crumbs.length - 1 ? (
                    <a href={c.href} className={cn('rounded-sm text-ink-muted transition-colors hover:text-ink', focusRing)}>
                      {c.label}
                    </a>
                  ) : (
                    <span aria-current={i === crumbs.length - 1 ? 'page' : undefined} className={cn('truncate', i === crumbs.length - 1 ? 'font-medium text-ink' : 'text-ink-muted')}>
                      {c.label}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </nav>

          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPalette(true)}
              className={cn(
                'hidden h-9 w-64 items-center gap-2 rounded-field border border-line bg-bg px-3 text-small text-ink-muted shadow-e1 transition-colors hover:border-line-strong hover:text-ink md:flex',
                focusRing,
              )}
            >
              <Search aria-hidden className="h-4 w-4" />
              <span className="flex-1 text-left">Jump to…</span>
              <Kbd>Ctrl K</Kbd>
            </button>
            <Badge tone={env.tone} className={cn(env.tone === 'neutral' && 'ring-1 ring-inset ring-line')}>
              <span aria-hidden className={cn('mr-0.5 h-1.5 w-1.5 rounded-full', env.tone === 'danger' ? 'bg-danger' : env.tone === 'warning' ? 'bg-warning' : 'bg-success')} />
              {env.label}
            </Badge>
            <span aria-hidden className="h-6 w-px bg-line" />
            <DropdownMenu
              trigger={
                <button type="button" className={cn('flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2 transition-colors hover:bg-ink/5', focusRing)} aria-label={`Account menu for ${user.name ?? user.email}`}>
                  <Avatar name={user.name ?? user.email} />
                  <span className="hidden text-left leading-tight lg:block">
                    <span className="block max-w-[12rem] truncate text-small font-medium text-ink">{user.name ?? user.email}</span>
                    <span className="block text-micro capitalize text-ink-muted">{user.role.replace('_', ' ')}</span>
                  </span>
                </button>
              }
              items={[
                { type: 'label', label: user.email },
                { label: 'Jump to…', icon: <Search />, shortcut: 'Ctrl K', onSelect: () => setPalette(true) },
                { type: 'separator' },
                { label: 'Sign out', icon: <LogOut />, onSelect: () => void signOut().finally(() => setUser(null)) },
              ]}
            />
          </div>
        </header>

        {expiring && (
          <div role="alert" className="flex items-center gap-2 border-b border-accent/60 bg-accent-soft px-6 py-2 text-small text-ink">
            <TimerReset aria-hidden className="h-4 w-4 text-warning" />
            Your staff session ends in about 2 minutes. Save your work; you will need to sign in again with your code.
          </div>
        )}

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          {area === 'review' ? <div className="px-6 py-6">{page}</div> : <Container size="wide" className="py-8 lg:px-10">{page}</Container>}
        </main>
      </div>

      <JumpPalette open={palette} onClose={() => setPalette(false)} nav={nav} hasOverview={allowed.length > 0} go={go} />
    </div>
  );
}

function Sidebar({ collapsed, onToggle, nav, area, overview, counts, hasAreas }: { collapsed: boolean; onToggle: () => void; nav: ReturnType<typeof navItems>; area: AdminArea | null; overview: boolean; counts: QueueCounts; hasAreas: boolean }) {
  const chords = nav.filter((n) => AREA_META[n.area].chord).slice(0, 2).map((n) => ({ key: AREA_META[n.area].chord!.split(" ")[1], label: n.area === "review" ? "review" : n.area === "uploads" ? "uploads" : "orders" }));
  const groups = GROUP_ORDER.map((g) => ({ group: g, items: nav.filter((n) => AREA_META[n.area].group === g) })).filter((g) => g.items.length);
  return (
    <aside
      data-surface="dusk"
      className={cn(
        'shrink-0 bg-dusk text-on-dusk transition-[width] duration-slow ease-emphasized motion-reduce:transition-none',
        collapsed ? 'w-[72px]' : 'w-60',
      )}
    >
      <div className="sticky top-0 flex h-screen flex-col bg-dusk-glow">
      <div className={cn('flex h-14 shrink-0 items-center border-b border-on-dusk/10', collapsed ? 'justify-center px-2' : 'gap-2 px-5')}>
        <a href={hasAreas ? '#/' : '#'} className={cn('flex items-baseline gap-2 rounded-sm', focusRingInverse)}>
          {collapsed ? <Wordmark tone="inverse" compact /> : <Wordmark tone="inverse" className="text-[1.25rem]" />}
          {!collapsed && <span className="text-[0.625rem] font-semibold uppercase tracking-[0.18em] text-gold-on-dusk">Admin</span>}
        </a>
      </div>

      <nav aria-label="Admin areas" className="bb-scroll-dusk flex-1 overflow-y-auto px-3 py-4">
        {hasAreas && <NavLink href="#/" label="Overview" icon={<LayoutDashboard />} active={overview} collapsed={collapsed} />}
        {groups.map(({ group, items }) => (
          <div key={group} className="mt-5">
            {collapsed ? (
              <div aria-hidden className="mx-3 mb-2 h-px bg-on-dusk/10" />
            ) : (
              <p className="mb-1.5 px-3 text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-on-dusk-muted">{group}</p>
            )}
            <ul className="space-y-0.5">
              {items.map((n) => {
                const Icon = AREA_META[n.area].icon;
                const count = counts[n.area as keyof QueueCounts];
                return (
                  <li key={n.area}>
                    <NavLink href={`#${n.path}`} label={n.label} icon={<Icon />} active={n.area === area} collapsed={collapsed} count={count || undefined} />
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-on-dusk/10 p-3">
        {!collapsed && chords.length > 0 && (
          <p className="mb-2 flex items-center gap-1 whitespace-nowrap px-2 text-micro text-on-dusk-muted">
            <Keyboard aria-hidden className="mr-1 h-3.5 w-3.5" />
            {chords.map((c, i) => (
              <span key={c.key} className={cn('flex items-center gap-1', i > 0 && 'ml-1.5')}>
                <Kbd tone="onDusk">g</Kbd>
                <Kbd tone="onDusk">{c.key}</Kbd>
                <span>{c.label}</span>
              </span>
            ))}
          </p>
        )}
        <Tooltip content={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} side="right">
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            className={cn('flex min-h-[36px] w-full items-center gap-3 rounded-[10px] px-3 text-small text-on-dusk-muted transition-colors hover:bg-dusk-raised hover:text-on-dusk', collapsed && 'justify-center px-0', focusRingInverse)}
          >
            {collapsed ? <ChevronsRight aria-hidden className="h-4 w-4" /> : <ChevronsLeft aria-hidden className="h-4 w-4" />}
            {!collapsed && <span>Collapse</span>}
          </button>
        </Tooltip>
      </div>
      </div>
    </aside>
  );
}

function NavLink({ href, label, icon, active, collapsed, count }: { href: string; label: string; icon: React.ReactNode; active: boolean; collapsed: boolean; count?: number }) {
  const link = (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? (count ? `${label}, ${count} waiting` : label) : undefined}
      className={cn(
        'group relative flex min-h-[38px] items-center gap-3 rounded-[10px] px-3 text-small transition-[background-color,color] duration-fast',
        active ? 'bg-dusk-raised font-medium text-on-dusk shadow-[inset_0_0_0_1px_rgb(var(--bb-color-on-dusk)/0.06)]' : 'text-on-dusk-muted hover:bg-dusk-raised/60 hover:text-on-dusk',
        collapsed && 'justify-center px-0',
        focusRingInverse,
      )}
    >
      {active && <span aria-hidden className="absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" />}
      <span aria-hidden className={cn('inline-flex [&>svg]:h-4 [&>svg]:w-4', active ? 'text-gold-on-dusk' : 'text-on-dusk-muted group-hover:text-on-dusk')}>
        {icon}
      </span>
      {!collapsed && <span className="flex-1 truncate">{label}</span>}
      {!collapsed && count ? <span className="rounded-tag bg-on-dusk/10 px-1.5 py-px text-micro font-semibold tabular-nums text-on-dusk">{count}</span> : null}
      {collapsed && count ? <span aria-hidden className="absolute right-2.5 top-2 h-1.5 w-1.5 rounded-full bg-accent" /> : null}
    </a>
  );
  return collapsed ? (
    <Tooltip content={count ? `${label} · ${count}` : label} side="right">
      {link}
    </Tooltip>
  ) : (
    link
  );
}

function Avatar({ name }: { name: string }) {
  const initials = name
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join('');
  return (
    <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-soft font-display text-small text-ink ring-2 ring-surface">
      {initials || 'B'}
    </span>
  );
}

/** Ctrl/Cmd+K: filterable list of the areas this role can open, with their `g` chords. Navigation only. */
function JumpPalette({ open, onClose, nav, hasOverview, go }: { open: boolean; onClose: () => void; nav: ReturnType<typeof navItems>; hasOverview: boolean; go: (p: string) => void }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const entries = useMemo(() => {
    const all = [...(hasOverview ? [{ label: 'Overview', path: '/', description: 'Queue counts and recent activity.', chord: undefined as string | undefined, icon: LayoutDashboard }] : []), ...nav.map((n) => ({ label: n.label, path: n.path, description: AREA_META[n.area].description, chord: AREA_META[n.area].chord, icon: AREA_META[n.area].icon }))];
    const t = q.trim().toLowerCase();
    return t ? all.filter((e) => `${e.label} ${e.description}`.toLowerCase().includes(t)) : all;
  }, [nav, hasOverview, q]);
  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
    }
  }, [open]);
  const pick = (path: string) => {
    go(path);
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} title="Jump to" size="md">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
        <input
          autoFocus
          aria-label="Filter areas"
          placeholder="Type an area, e.g. orders"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.min(a + 1, entries.length - 1)));
            if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
            if (e.key === 'Enter' && entries[active]) pick(entries[active].path);
          }}
          className={cn('block min-h-[44px] w-full rounded-field border border-line-strong bg-surface pl-9 pr-3 text-body text-ink shadow-e1', focusRing)}
        />
      </div>
      <ul className="mt-3 space-y-0.5 pb-2" role="listbox" aria-label="Areas">
        {entries.map((e, i) => {
          const Icon = e.icon;
          return (
            <li key={e.path} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(e.path)}
                className={cn('flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors', i === active ? 'bg-surface-2' : 'hover:bg-surface-2/60', focusRing)}
              >
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-primary-soft text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-small font-medium text-ink">{e.label}</span>
                  <span className="block truncate text-micro text-ink-muted">{e.description}</span>
                </span>
                {e.chord && (
                  <span className="flex gap-1">
                    {e.chord.split(' ').map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                )}
                {i === active && <CornerDownLeft aria-hidden className="h-4 w-4 text-ink-muted" />}
              </button>
            </li>
          );
        })}
        {entries.length === 0 && <li className="px-3 py-6 text-center text-small text-ink-muted">No area matches “{q}”.</li>}
      </ul>
    </Dialog>
  );
}

function BootScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg" role="status">
      <Wordmark className="text-[1.75rem]" />
      <span className="h-0.5 w-24 overflow-hidden rounded-full bg-surface-3">
        <span className="block h-full w-1/2 animate-shimmer bg-[linear-gradient(90deg,transparent,rgb(var(--bb-color-primary)),transparent)] bg-[length:200%_100%] motion-reduce:animate-none" />
      </span>
      <span className="sr-only">Loading the admin console…</span>
    </div>
  );
}

export function ReloadButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="secondary" onClick={onClick}>
      Try again
    </Button>
  );
}
