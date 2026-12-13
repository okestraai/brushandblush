import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Heart } from 'lucide-react';
import type { DesignSummary } from '@bb/contracts';
import { Button, Card, EmptyState, buttonClasses } from '@bb/ui';
import { ApiFailure, catalogApi, useAsync } from '../catalog/api';
import { DesignGrid, GridSkeleton, LoadError, NotFoundState, PageShell, useTitle } from '../catalog/components';
import { useWishlistStore } from './store';

/** Kids and couples saved designs are shown as two separate lists, never one mixed grid (CAT-7). */
function Sections({ couples, kids }: { couples: DesignSummary[]; kids: DesignSummary[] }) {
  return (
    <div className="space-y-10">
      {couples.length > 0 && (
        <section aria-labelledby="wl-couples">
          <h2 id="wl-couples" className="font-display text-h2">
            For two and groups
          </h2>
          <div className="mt-4">
            <DesignGrid items={couples} label="For two and groups" />
          </div>
        </section>
      )}
      {kids.length > 0 && (
        <section aria-labelledby="wl-kids">
          <h2 id="wl-kids" className="font-display text-h2">
            For little artists
          </h2>
          <div className="mt-4">
            <DesignGrid items={kids} label="For little artists" />
          </div>
        </section>
      )}
    </div>
  );
}

/** CAT-9: the customer's wishlist with a shareable link. */
export function WishlistPage() {
  useTitle('Your wishlist');
  const state = useAsync(() => catalogApi.wishlist(), 'wishlist');
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [confirmOff, setConfirmOff] = useState(false);
  // Hearts on the tiles update the shared store; drop un-saved designs from this page straight away.
  const store = useWishlistStore();
  const keep = (list: DesignSummary[]) => (store.status === 'ready' ? list.filter((d) => store.ids.has(d.id)) : list);
  const shareToken = token === undefined ? (state.data?.shareToken ?? null) : token;
  const shareUrl = shareToken ? `${window.location.origin}/wishlist/shared/${shareToken}` : null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote('');
    try {
      await fn();
    } catch {
      setNote('That didn’t work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (state.status === 'error' && state.error instanceof ApiFailure && state.error.status === 401) {
    return (
      <PageShell>
        <EmptyState
          icon={<Heart aria-hidden className="h-8 w-8" />}
          title="Sign in to see your wishlist"
          description="Save designs with the heart and share the list with your partner."
          action={
            <Link to="/sign-in?next=/wishlist" className={buttonClasses({ variant: 'primary' })}>
              Sign in
            </Link>
          }
        />
      </PageShell>
    );
  }

  const w = state.data;
  const empty = w && w.couples.length === 0 && w.kids.length === 0;
  return (
    <PageShell busy={state.status === 'loading'}>
      <h1 className="font-display text-h1">Your wishlist</h1>
      {state.status === 'loading' && !w && (
        <div className="mt-6">
          <GridSkeleton count={4} />
        </div>
      )}
      {state.status === 'error' && !w && <LoadError onRetry={state.reload} />}
      {w && (
        <>
          <Card padding="md" tone="sunken" className="mt-4 space-y-3">
            <p className="text-small">Share a read-only link with your partner. Anyone with the link can see it; stop sharing at any time.</p>
            {shareUrl ? (
              <>
                <input readOnly value={shareUrl} aria-label="Shared wishlist link" className="w-full rounded-control border border-line-strong bg-surface px-3 min-h-tap text-small" onFocus={(e) => e.currentTarget.select()} />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => run(async () => { await navigator.clipboard.writeText(shareUrl); setNote('Link copied.'); })} disabled={busy}>
                    Copy link
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(async () => { setToken((await catalogApi.share(true)).shareToken); setNote('New link made. The old one no longer works.'); })}>
                    New link
                  </Button>
                  {!confirmOff ? (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmOff(true)}>
                      Stop sharing
                    </Button>
                  ) : (
                    <span role="group" aria-label="Confirm" className="flex flex-wrap items-center gap-2 text-small">
                      Turn off this link? Anyone who has it won’t be able to open it. You can make a new one later.
                      <Button size="sm" variant="danger" disabled={busy} onClick={() => run(async () => { await catalogApi.unshare(); setToken(null); setConfirmOff(false); setNote('Sharing stopped.'); })}>
                        Turn off link
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmOff(false)}>
                        Keep it
                      </Button>
                    </span>
                  )}
                </div>
              </>
            ) : (
              <Button size="sm" disabled={busy} onClick={() => run(async () => setToken((await catalogApi.share()).shareToken))}>
                Create a share link
              </Button>
            )}
            <p role="status" aria-live="polite" className="text-micro text-ink-muted">
              {note}
            </p>
          </Card>
          {w.unavailableCount > 0 && (
            <p className="mt-4 text-small text-ink-muted">
              {w.unavailableCount} saved {w.unavailableCount === 1 ? 'design is' : 'designs are'} no longer available.
            </p>
          )}
          <div className="mt-8">
            {empty ? (
              <EmptyState
                icon={<Heart aria-hidden className="h-8 w-8" />}
                title="Nothing saved yet"
                description="Tap the heart on any design to keep it here."
                action={
                  <Link to="/couples" className={buttonClasses({ variant: 'primary' })}>
                    Browse couples scenes
                  </Link>
                }
              />
            ) : (
              <Sections couples={keep(w.couples)} kids={keep(w.kids)} />
            )}
          </div>
        </>
      )}
    </PageShell>
  );
}

/** Public read-only view of a shared wishlist (noindex is set server-side). */
export function SharedWishlistPage() {
  const { token = '' } = useParams();
  const state = useAsync(() => catalogApi.sharedWishlist(token), token);
  const w = state.data;
  useTitle(w ? `${w.ownerName ? `${w.ownerName}’s` : 'A'} wishlist` : null);

  if (state.status === 'error' && !w) {
    const missing = state.error instanceof ApiFailure && state.error.status === 404;
    return <PageShell>{missing ? <NotFoundState title="This wishlist link isn’t active." /> : <LoadError onRetry={state.reload} />}</PageShell>;
  }
  return (
    <PageShell busy={state.status === 'loading'}>
      <h1 className="font-display text-h1">{w ? `${w.ownerName ? `${w.ownerName}’s` : 'A shared'} wishlist` : 'Wishlist'}</h1>
      <p className="mt-1 text-small text-ink-muted">Saved on Brush and Blush.</p>
      <div className="mt-6">
        {!w && <GridSkeleton count={4} />}
        {w && w.couples.length === 0 && w.kids.length === 0 && <EmptyState icon={<Heart aria-hidden className="h-8 w-8" />} title="Nothing here yet" />}
        {w && <Sections couples={w.couples} kids={w.kids} />}
      </div>
    </PageShell>
  );
}
