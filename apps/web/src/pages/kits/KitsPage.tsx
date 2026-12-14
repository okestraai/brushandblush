import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Download, Layers, Package, PiggyBank, ScrollText, SearchX } from 'lucide-react';
import type { BundleKind, KitListQuery } from '@bb/contracts';
import { Button, Card, Chip, Container, EmptyState, buttonClasses, cn } from '@bb/ui';
import { PageHeader } from '../../layout/PageHeader';
import { usePageTitle } from '../../lib/commerce';
import { catalogApi, useAsync } from '../catalog/api';
import { LoadError } from '../catalog/components';
import { isKitsOff, kitsApi } from './api';
import { KIT_GRID, KitCard, KitCardSkeleton } from './components';
import { KitsOffState } from './KitPage';
import { PAIRING_LABEL } from './kitLogic';

const KINDS: Array<{ value: BundleKind | null; label: string }> = [
  { value: null, label: 'All kits' },
  { value: 'couples', label: 'Couples' },
  { value: 'group', label: 'Groups' },
];
const PAIRINGS = ['woman_man', 'two_women', 'two_men'] as const;

/** The art-only pathway (BUN-4, BUN-5): prints or downloads, any designs, no supplies. */
export function ArtOnlyCard({ className }: { className?: string }) {
  return (
    <Card tone="highlight" padding="lg" as="section" aria-labelledby="art-only-heading" className={cn('flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className="flex items-start gap-4">
        <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface text-primary shadow-e1">
          <ScrollText className="h-5 w-5" />
        </span>
        <div>
          <h2 id="art-only-heading" className="font-display text-h3 font-normal text-ink">
            Art only? Build your own bundle
          </h2>
          <p className="mt-1 max-w-xl text-small text-ink-muted">
            Pick 2 or more designs from any category, as prints or downloads. No supplies, and the more you pick, the more you save.
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-micro text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <ScrollText aria-hidden className="h-3.5 w-3.5" /> Prints, posted
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Download aria-hidden className="h-3.5 w-3.5" /> Download to print at home
            </span>
          </p>
        </div>
      </div>
      <Link to="/kits/build" className={cn(buttonClasses({ size: 'lg' }), 'shrink-0')}>
        Build a bundle <ArrowRight aria-hidden className="h-4 w-4" />
      </Link>
    </Card>
  );
}

/**
 * Kits listing (BUN-1): what a kit is, the art-only entry, filters (kind, who's in it, category) in the URL, and the
 * kit cards. Kids are never bundled (BUN-8), so there is no kids filter and no kids imagery.
 */
export function KitsPage() {
  usePageTitle('Curated kits');
  const [params, setParams] = useSearchParams();
  const kind = (['couples', 'group'] as const).find((k) => k === params.get('kind')) ?? null;
  const pairing = kind === 'group' ? null : (PAIRINGS.find((p) => p === params.get('pairing')) ?? null);
  const category = kind === 'group' ? null : params.get('category') || null;
  const query: KitListQuery = { ...(kind ? { kind } : {}), ...(pairing ? { pairing } : {}), ...(category ? { category } : {}) };
  const kits = useAsync(() => kitsApi.list(query), JSON.stringify(query));
  const nav = useAsync(() => catalogApi.nav(), 'nav');
  const categories = nav.data?.collections.find((c) => c.slug === 'couples')?.categories ?? [];

  const setFilter = (key: 'kind' | 'pairing' | 'category', value: string | null) => {
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (value) n.set(key, value);
        else n.delete(key);
        if (key === 'kind' && value === 'group') {
          n.delete('pairing');
          n.delete('category');
        }
        return n;
      },
      { replace: true },
    );
  };
  const filtered = !!(kind || pairing || category);

  return (
    <>
      <PageHeader
        size="wide"
        eyebrow="Curated kits"
        title={
          <>
            Several scenes, <em>one box</em>
          </>
        }
        description="Designs chosen to go together, one shared supply set, and a saving on every design. For couples and for groups."
      >
        <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-small text-ink">
          <li className="flex items-center gap-2">
            <Layers aria-hidden className="h-4 w-4 text-primary" /> 2 to 6 artworks for two, or a print for everyone
          </li>
          <li className="flex items-center gap-2">
            <Package aria-hidden className="h-4 w-4 text-primary" /> One shared supply set
          </li>
          <li className="flex items-center gap-2">
            <PiggyBank aria-hidden className="h-4 w-4 text-primary" /> The more designs, the bigger the saving
          </li>
        </ul>
      </PageHeader>

      <Container size="wide" className="space-y-10 pb-section pt-8 lg:pt-12">
        <ArtOnlyCard />

        <section aria-labelledby="kits-heading" className="space-y-6">
          <h2 id="kits-heading" className="sr-only">
            Kits
          </h2>
          <div className="space-y-4">
            <div role="group" aria-label="Kits for" className="flex flex-wrap gap-2">
              {KINDS.map((k) => (
                <Chip key={k.label} selected={kind === k.value} onClick={() => setFilter('kind', k.value)}>
                  {k.label}
                </Chip>
              ))}
            </div>
            {kind !== 'group' && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                <p id="kits-pairing" className="text-eyebrow uppercase text-ink-muted sm:w-28">
                  Who's in it
                </p>
                <div role="group" aria-labelledby="kits-pairing" className="-mx-gutter flex gap-2 overflow-x-auto px-gutter pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
                  <Chip size="sm" selected={!pairing} onClick={() => setFilter('pairing', null)}>
                    Anyone
                  </Chip>
                  {PAIRINGS.map((p) => (
                    <Chip key={p} size="sm" selected={pairing === p} onClick={() => setFilter('pairing', pairing === p ? null : p)}>
                      {PAIRING_LABEL[p]}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
            {kind !== 'group' && categories.length > 0 && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
                <p id="kits-category" className="text-eyebrow uppercase text-ink-muted sm:w-28 sm:pt-2">
                  Category
                </p>
                <div role="group" aria-labelledby="kits-category" className="-mx-gutter flex gap-2 overflow-x-auto px-gutter pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
                  <Chip size="sm" selected={!category} onClick={() => setFilter('category', null)}>
                    Any
                  </Chip>
                  {categories.map((c) => (
                    <Chip key={c.slug} size="sm" selected={category === c.slug} onClick={() => setFilter('category', category === c.slug ? null : c.slug)}>
                      {c.name}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div aria-live="polite" aria-busy={kits.status === 'loading'}>
            {kits.status === 'loading' && !kits.data && (
              <ul aria-hidden className={KIT_GRID}>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <li key={i}>
                    <KitCardSkeleton />
                  </li>
                ))}
              </ul>
            )}
            {kits.status === 'error' && (isKitsOff(kits.error) ? <KitsOffState /> : <LoadError onRetry={kits.reload} />)}
            {kits.status !== 'error' && kits.data && kits.data.length === 0 && (
              <EmptyState
                icon={<SearchX aria-hidden className="h-8 w-8" />}
                title="No kits match those filters."
                description="Try fewer filters, or build your own bundle from any designs."
                action={
                  filtered ? (
                    <Button variant="secondary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
                secondaryAction={
                  <Link to="/kits/build" className={buttonClasses({ variant: 'link' })}>
                    Build your own bundle
                  </Link>
                }
              />
            )}
            {kits.status !== 'error' && kits.data && kits.data.length > 0 && (
              <>
                <p className="mb-5 text-small text-ink-muted">
                  {kits.data.length} {kits.data.length === 1 ? 'kit' : 'kits'}
                </p>
                <ul className={cn(KIT_GRID, 'transition-opacity duration-base', kits.status === 'loading' && 'opacity-60')}>
                  {kits.data.map((k) => (
                    <li key={k.id}>
                      <KitCard kit={k} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>
      </Container>
    </>
  );
}
