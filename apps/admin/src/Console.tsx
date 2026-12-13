import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminArea, AuthUser } from '@bb/contracts';
import { Badge, Button, ToastProvider, cn } from '@bb/ui';
import { ApiError, areas as fetchAreas, counts as fetchCounts, me, signOut } from './api';
import { SignIn } from './SignIn';
import { chordTarget } from './lib/keys';
import { environmentOf } from './lib/format';
import { AREA_PATH, areaForPath, navItems } from './lib/nav';
import { ReviewQueuePage } from './pages/ReviewQueue';
import { CatalogPage } from './pages/Catalog';
import { PricesPage } from './pages/Prices';
import { OrdersPage } from './pages/Orders';
import { SettingsPage } from './pages/Settings';
import { AuditPage } from './pages/Audit';
import { PipelinePage } from './pages/Pipeline';
import { UploadModerationPage } from './custom-moderation/UploadModerationPage';
import { CustomerReviewsPage } from './pages/CustomerReviews';

const SESSION_MS = 12 * 3600_000;

function usePath(): [string, (p: string) => void] {
  const read = () => window.location.hash.replace(/^#/, '') || '/';
  const [path, setPath] = useState(read);
  useEffect(() => {
    const on = () => setPath(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [path, (p) => (window.location.hash = p)];
}

/** M6 admin console shell (admin.md §1): role-scoped nav, environment chip, counts, session warning. */
export function Console() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<AdminArea[]>([]);
  const [badge, setBadge] = useState<Record<string, number>>({});
  const [path, go] = usePath();
  const [signedInAt, setSignedInAt] = useState(Date.now());
  const [expiring, setExpiring] = useState(false);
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
      (c) => setBadge({ review: c.review, uploads: c.uploads, reviews: c.reviews }),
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
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      const target = chordTarget(chord.current, e.key);
      chord.current = e.key === 'g' ? 'g' : null;
      if (target && allowed.includes(target)) go(AREA_PATH[target]);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [allowed, go]);

  if (checking) return <p className="p-8 text-ink-muted">Loading…</p>;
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

  const area = areaForPath(path, allowed);
  const nav = navItems(allowed);
  const page = (() => {
    switch (area) {
      case 'review':
        return <ReviewQueuePage user={user} onChanged={refreshCounts} />;
      case 'catalog':
        return <CatalogPage user={user} />;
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
        return user.role === 'moderator' && user.mfaVerified ? <UploadModerationPage /> : <p className="p-8">Only moderators can open the upload queue.</p>;
      case 'reviews':
        return <CustomerReviewsPage user={user} onChanged={refreshCounts} />;
      default:
        return <p className="p-8">Your role has no admin areas.</p>;
    }
  })();

  return (
    <ToastProvider>
      <div className="min-h-screen bg-bg text-ink">
        <header className="h-12 bg-ink text-white flex items-center px-4 gap-4 text-sm">
          <span className="font-display">Brush and Blush · Admin</span>
          <Badge tone={env.tone}>{env.label}</Badge>
          <span className="ml-auto">
            {user.name ?? user.email} · {user.role.replace('_', ' ')}
          </span>
          <button
            className="underline"
            onClick={() => {
              void signOut().finally(() => setUser(null));
            }}
          >
            Sign out
          </button>
        </header>
        {expiring && (
          <div role="alert" className="bg-[#FFF6E5] text-warning px-4 py-2 text-sm">
            Your staff session ends in about 2 minutes. Save your work; you will need to sign in again with your code.
          </div>
        )}
        <div className="grid grid-cols-[220px_1fr] min-h-[calc(100vh-3rem)]">
          <nav aria-label="Admin areas" className="bg-surface border-r border-line p-3 text-sm space-y-1">
            {nav.map((n) => (
              <a key={n.area} href={`#${n.path}`} aria-current={n.area === area ? 'page' : undefined} className={cn('flex items-center justify-between px-3 py-2 rounded-lg', n.area === area ? 'bg-primary-soft font-medium' : 'hover:bg-surface-2')}>
                <span>{n.label}</span>
                {badge[n.area] ? <span className="rounded-full bg-ink text-white text-xs px-2">{badge[n.area]}</span> : null}
              </a>
            ))}
            <p className="text-xs text-ink-muted px-3 pt-4">
              Shortcuts: <kbd>?</kbd> on each page · <kbd>g</kbd> <kbd>r</kbd> review · <kbd>g</kbd> <kbd>o</kbd> orders
            </p>
          </nav>
          <main className="p-4 min-w-0">{page}</main>
        </div>
      </div>
    </ToastProvider>
  );
}

export function ReloadButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="secondary" onClick={onClick}>
      Try again
    </Button>
  );
}
