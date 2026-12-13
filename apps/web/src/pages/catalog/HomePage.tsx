import { Link } from 'react-router-dom';
import type { HomeResponse } from '@bb/contracts';
import { Badge, Card, buttonClasses } from '@bb/ui';
import { catalogApi, useAsync } from './api';
import { DesignGrid, GridSkeleton, LoadError, PageShell } from './components';

const TILE_COPY: Record<HomeResponse['tiles'][number]['key'], string> = {
  couples: 'Sunsets, slow dances and lazy Sundays, drawn for you to colour together.',
  groups: 'Showers, birthdays, team nights. One host, everyone paints.',
  kids: 'Dinosaurs, rockets and sea creatures, with washable supplies.',
  custom: 'Your first date or your dog, turned into an outline.',
};
/** Static fallback so the four entries render even if the API is slow (they are static content, STO-5). */
const FALLBACK_TILES: HomeResponse['tiles'] = [
  { key: 'couples', title: 'For two', href: '/couples', available: true },
  { key: 'groups', title: 'For the group', href: '/groups', available: true },
  { key: 'kids', title: 'For little artists', href: '/kids', available: true },
  { key: 'custom', title: 'From your photo', href: '/custom', available: true },
];

/** STO-1: Couples, then Groups, Kids and Custom. "Loved this week" is couples-only (CAT-7). */
export function HomePage() {
  const home = useAsync(() => catalogApi.home(), 'home');
  const tiles = home.data?.tiles ?? FALLBACK_TILES;

  return (
    <PageShell>
      {home.data?.banner && (
        <p role="note" className="mb-6 rounded-card bg-surface-2 px-4 py-3 text-small">
          {home.data.banner}
        </p>
      )}
      <section className="grid gap-6 lg:grid-cols-2 lg:items-center">
        <div>
          <h1 className="font-display text-display">Your date night, delivered.</h1>
          <p className="mt-3 text-lead text-ink-muted">Pre-drawn scenes, the right paper and paints, at your door. No art skills needed.</p>
          <Link to="/couples" className={`${buttonClasses({ variant: 'primary', size: 'lg' })} mt-6 w-full lg:w-auto`}>
            Find your scene
          </Link>
        </div>
        <div aria-hidden className="hidden lg:block aspect-[5/4] rounded-card bg-surface-2" />
      </section>

      <section aria-labelledby="choose" className="mt-10">
        <h2 id="choose" className="font-display text-h2">
          Choose your evening
        </h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map((tile) => (
            <li key={tile.key}>
              <Card as="article" padding="md" className="h-full relative">
                <h3 className="font-display text-h3">
                  <Link to={tile.href} className="after:absolute after:inset-0">
                    {tile.title}
                  </Link>
                </h3>
                <p className="mt-2 text-small text-ink-muted">{TILE_COPY[tile.key]}</p>
                {!tile.available && (
                  <Badge tone="neutral" className="mt-3">
                    Coming soon
                  </Badge>
                )}
              </Card>
            </li>
          ))}
        </ul>
      </section>

      {!(home.status === 'ready' && home.data.featured.length === 0) && (
        <section aria-labelledby="loved" className="mt-10" aria-busy={home.status === 'loading'}>
          <div className="flex items-baseline justify-between">
            <h2 id="loved" className="font-display text-h2">
              Loved this week
            </h2>
            <Link to="/couples?sort=popular" className="text-small text-primary underline-offset-2 hover:underline">
              See all
            </Link>
          </div>
          <div className="mt-4">
            {home.status === 'loading' && !home.data && <GridSkeleton count={4} />}
            {home.status === 'error' && <LoadError onRetry={home.reload} />}
            {home.data && home.data.featured.length > 0 && <DesignGrid items={home.data.featured.slice(0, 8)} label="Loved this week" />}
          </div>
        </section>
      )}

      <section aria-labelledby="how" className="mt-10">
        <h2 id="how" className="font-display text-h2">
          How it works
        </h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            ['Pick a scene', 'Thousands of outlines, made for two.'],
            ['Choose your medium', 'We match the paper so nothing runs or buckles.'],
            ['Colour together', 'Scan the card for a timer and a playlist.'],
          ].map(([title, body], i) => (
            <li key={title}>
              <Card padding="md" tone="sunken" className="h-full">
                <p className="font-display text-h3">
                  {i + 1} · {title}
                </p>
                <p className="mt-1 text-small text-ink-muted">{body}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>
    </PageShell>
  );
}
