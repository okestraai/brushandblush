import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Heart, Link2 } from 'lucide-react';
import type { DesignSummary } from '@bb/contracts';
import { Button, Card, Container, EmptyState, SectionHeader, buttonClasses, cn, focusRing } from '@bb/ui';
import { AccountShell, PageHeader } from '../../layout/PageHeader';
import { ApiFailure, catalogApi, useAsync } from '../catalog/api';
import { DesignGrid, GridSkeleton, LoadError, NotFoundState, PageShell, useTitle } from '../catalog/components';
import { useWishlistStore } from './store';

/** Kids and couples saved designs are shown as two separate lists, never one mixed grid (CAT-7). */
function Sections({ couples, kids }: { couples: DesignSummary[]; kids: DesignSummary[] }) {
  return (
    <div className="space-y-16">
      {couples.length > 0 && (
        <section aria-labelledby="wl-couples">
          <SectionHeader id="wl-couples" eyebrow="Couples & groups" title={<>For <em>two</em> and groups</>} />
          <div className="mt-8">
            <DesignGrid items={couples} label="For two and groups" />
          </div>
        </section>
      )}
      {kids.length > 0 && (
        <section aria-labelledby="wl-kids">
          <SectionHeader id="wl-kids" eyebrow="Kids" title={<>For little <em>artists</em></>} />
          <div className="mt-8">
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
      <AccountShell title={<>Your <em>wishlist</em></>}>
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
      </AccountShell>
    );
  }

  const w = state.data;
  const empty = w && w.couples.length === 0 && w.kids.length === 0;
  const savedCount = w ? keep(w.couples).length + keep(w.kids).length : 0;
  return (
    <AccountShell title={<>Your <em>wishlist</em></>} description={w && !empty ? `${savedCount} saved ${savedCount === 1 ? 'design' : 'designs'}, ready for your next evening.` : undefined}>
      <div aria-busy={state.status === 'loading'}>
        {state.status === 'loading' && !w && <GridSkeleton count={3} />}
        {state.status === 'error' && !w && <LoadError onRetry={state.reload} />}
        {w && (
          <>
            <Card tone="elevated" padding="lg" className="grid gap-5 md:grid-cols-[auto_1fr] md:items-start md:gap-6">
              <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
                <Link2 strokeWidth={1.5} className="h-5 w-5" />
              </span>
              <div className="space-y-4">
                <div>
                  <h2 className="font-display text-h3 font-normal">Share with your partner</h2>
                  <p className="mt-1 text-small text-ink-muted">A read-only link. Anyone with the link can see it; stop sharing at any time.</p>
                </div>
                {shareUrl ? (
                  <>
                    <input
                      readOnly
                      value={shareUrl}
                      aria-label="Shared wishlist link"
                      className={cn('min-h-[48px] w-full rounded-field border border-line-strong bg-surface-2/60 px-4 text-small text-ink', focusRing)}
                      onFocus={(e) => e.currentTarget.select()}
                    />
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
                        <span role="group" aria-label="Confirm" className="flex w-full flex-wrap items-center gap-2 rounded-field bg-surface-2 p-3 text-small">
                          <span className="w-full sm:w-auto sm:flex-1">Turn off this link? Anyone who has it won’t be able to open it. You can make a new one later.</span>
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
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(async () => setToken((await catalogApi.share()).shareToken))}>
                    Create a share link
                  </Button>
                )}
                <p role="status" aria-live="polite" className="text-small text-ink-muted empty:hidden">
                  {note}
                </p>
              </div>
            </Card>
            {w.unavailableCount > 0 && (
              <p className="mt-6 text-small text-ink-muted">
                {w.unavailableCount} saved {w.unavailableCount === 1 ? 'design is' : 'designs are'} no longer available.
              </p>
            )}
            <div className="mt-14">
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
      </div>
    </AccountShell>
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
    <div aria-busy={state.status === 'loading'}>
      <PageHeader eyebrow="A shared wishlist" title={w ? <>{w.ownerName ? `${w.ownerName}’s` : 'A shared'} <em>wishlist</em></> : 'Wishlist'} description="Saved on Brush and Blush." />
      <Container size="wide" className="pb-section pt-12">
        {!w && <GridSkeleton count={4} />}
        {w && w.couples.length === 0 && w.kids.length === 0 && <EmptyState icon={<Heart aria-hidden className="h-8 w-8" />} title="Nothing here yet" />}
        {w && <Sections couples={w.couples} kids={w.kids} />}
      </Container>
    </div>
  );
}
