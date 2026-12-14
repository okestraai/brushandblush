import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, SlidersHorizontal, SearchX } from 'lucide-react';
import type { CollectionAudience, DesignListResponse, DesignSummary, FilterOptions } from '@bb/contracts';
import { Button, Card, Chip, Container, DropdownMenu, EmptyState, Eyebrow, ImageFrame, Reveal, Section, Sheet, buttonClasses, cn, focusRing } from '@bb/ui';
import { lifestyle, type LifestyleImage } from '../../lib/lifestyle';
import { catalogApi, useAsync } from './api';
import { Breadcrumbs, DesignGrid, GridSkeleton, LoadError, NotFoundState, PageShell, useTitle, type Crumb } from './components';

const PAGE_SIZE = 24;
const FILTER_KEYS = ['size', 'orientation', 'detailLevel', 'medium', 'pairing', 'ageBand'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const STATIC_GROUPS: Record<'orientation' | 'detailLevel' | 'pairing' | 'ageBand', { legend: string; options: Array<[string, string]>; hint?: string }> = {
  orientation: { legend: 'Orientation', options: [['portrait', 'Portrait'], ['landscape', 'Landscape']] }, // no square sizes exist (DECISIONS)
  detailLevel: { legend: 'Detail', options: [['simple', 'Simple'], ['medium', 'Medium'], ['intricate', 'Intricate']], hint: 'Simple = big open shapes, good for a first go.' },
  pairing: { legend: 'Who’s in it', options: [['woman_man', 'Woman & man'], ['two_women', 'Two women'], ['two_men', 'Two men']], hint: 'Find couples that look like you.' },
  ageBand: { legend: 'Age', options: [['age_3_5', 'Age 3–5'], ['age_6_8', 'Age 6–8'], ['age_9_12', 'Age 9–12']] },
};
const SORTS = [
  { value: 'popular', label: 'Popular' },
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
];

export type ListingMode = { kind: 'collection'; collection: CollectionAudience } | { kind: 'view'; defaultView: string } | { kind: 'search' };

function filterLabel(key: FilterKey, value: string, opts: FilterOptions | null): string {
  if (key === 'size') return opts?.sizes.find((s) => s.code === value)?.label ?? value;
  if (key === 'medium') return opts?.mediums.find((m) => m.code === value)?.name ?? value;
  return STATIC_GROUPS[key].options.find(([v]) => v === value)?.[1] ?? value;
}

/**
 * CAT-1, CAT-3, CAT-6, STO-3, STO-5: collection / category listing, merchandising view (Groups) and search.
 * Filter and sort state lives in the URL (ia.md "Query parameters"); "Show more" appends pages and writes ?page=.
 * One audience per page (CAT-7): kids listings show the age filter and never pairing.
 */
export function ListingPage({ mode }: { mode: ListingMode }) {
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const [sheetOpen, setSheetOpen] = useState(false);
  const wide = useMediaQuery('(min-width: 1024px)');
  const filtersState = useAsync(() => catalogApi.filters(), 'filters');
  const filterOpts = filtersState.data;

  const audience: CollectionAudience | null = mode.kind === 'collection' ? mode.collection : mode.kind === 'search' ? ((search.get('audience') as CollectionAudience) ?? 'couples') : null;
  const viewSlug = mode.kind === 'view' ? (params.view ?? mode.defaultView) : null;
  const category = mode.kind === 'collection' ? params.category : undefined;
  const q = search.get('q')?.trim() ?? '';
  const wantedPages = Math.max(1, Math.min(20, Number(search.get('page')) || 1));

  // Query for the API: URL filters + scope. `page` is handled here, not passed through.
  const baseQuery = useMemo(() => {
    const p = new URLSearchParams();
    for (const k of [...FILTER_KEYS, 'sort'] as const) for (const v of search.getAll(k)) p.append(k, v);
    if (mode.kind === 'collection') {
      p.set('collection', mode.collection);
      if (category) p.set('category', category);
    }
    if (mode.kind === 'search') {
      if (q) p.set('q', q);
      p.set('audience', audience ?? 'couples');
    }
    p.set('pageSize', String(PAGE_SIZE));
    return p;
  }, [search, mode, category, q, audience]);
  const key = `${viewSlug ?? ''}|${baseQuery.toString()}`;

  const fetchPage = useCallback(
    (page: number) => {
      const p = new URLSearchParams(baseQuery);
      p.set('page', String(page));
      return viewSlug ? catalogApi.view(viewSlug, p) : catalogApi.list(p);
    },
    [baseQuery, viewSlug],
  );

  const first = useAsync<DesignListResponse>(async () => {
    const pages = await Promise.all(Array.from({ length: wantedPages }, (_, i) => fetchPage(i + 1)));
    return { ...pages[0], items: pages.flatMap((p) => p.items), page: pages.length };
  }, key);

  const [more, setMore] = useState<{ items: DesignSummary[]; page: number; error: boolean; loading: boolean }>({ items: [], page: 0, error: false, loading: false });
  useEffect(() => setMore({ items: [], page: 0, error: false, loading: false }), [key]);

  const data = first.data;
  const items = data ? [...data.items, ...more.items] : [];
  const loadedPage = (data?.page ?? 0) + more.page;
  const total = data?.total ?? 0;
  const scope = data?.scope;

  const showMore = async () => {
    setMore((m) => ({ ...m, loading: true, error: false }));
    try {
      const next = await fetchPage(loadedPage + 1);
      setMore((m) => ({ items: [...m.items, ...next.items], page: m.page + 1, error: false, loading: false }));
      const s = new URLSearchParams(search);
      s.set('page', String(loadedPage + 1));
      setSearch(s, { replace: true, preventScrollReset: true });
    } catch {
      setMore((m) => ({ ...m, loading: false, error: true }));
    }
  };

  const setFilter = (k: FilterKey | 'sort', values: string[]) => {
    const s = new URLSearchParams(search);
    s.delete(k);
    s.delete('page');
    for (const v of values) s.append(k, v);
    setSearch(s, { replace: false });
  };
  const toggle = (k: FilterKey, v: string) => {
    const cur = search.getAll(k);
    setFilter(k, cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  const clearAll = () => {
    const s = new URLSearchParams();
    if (q) s.set('q', q);
    if (mode.kind === 'search' && audience) s.set('audience', audience);
    setSearch(s);
  };

  const isKids = (scope?.audience ?? audience) === 'kids';
  const groups: FilterKey[] = ['size', 'orientation', 'detailLevel', 'medium', isKids ? 'ageBand' : 'pairing'];
  const applied = groups.flatMap((k) => search.getAll(k).map((v) => ({ k, v })));

  const heading =
    mode.kind === 'search' ? (q ? `Results for “${q}”` : 'Search') : (scope?.category?.name ?? scope?.view?.name ?? scope?.collection?.name ?? '');
  const intro = mode.kind === 'search' ? null : (scope?.category?.description ?? scope?.view?.description ?? scope?.collection?.description ?? null);
  useTitle(heading || null);

  const crumbs: Crumb[] = [];
  if (scope?.collection) crumbs.push({ label: scope.collection.name, href: `/${scope.collection.slug}` });
  if (scope?.category) crumbs.push({ label: scope.category.name });
  if (scope?.view) crumbs.push({ label: scope.view.name });

  const notFound = first.status === 'error' && 'status' in first.error && (first.error as { status: number }).status === 404;
  const nav = useAsync(() => catalogApi.nav(), 'nav');
  if (notFound) {
    return (
      <PageShell>
        <NotFoundState title="We couldn’t find that shelf." />
      </PageShell>
    );
  }

  const filterGroups = (
    <div className="space-y-8">
      {groups.map((k) => {
        const options: Array<[string, string]> =
          k === 'size'
            ? (filterOpts?.sizes ?? []).map((s) => [s.code, s.label])
            : k === 'medium'
              ? (filterOpts?.mediums ?? []).filter((m) => !isKids || m.kidsSafe).map((m) => [m.code, m.name])
              : STATIC_GROUPS[k].options;
        const legend = k === 'size' ? 'Size' : k === 'medium' ? 'Medium' : STATIC_GROUPS[k].legend;
        const hint = k === 'size' || k === 'medium' ? undefined : STATIC_GROUPS[k].hint;
        const count = search.getAll(k).length;
        return (
          <fieldset key={k}>
            <legend className="mb-3 flex items-center gap-2 text-eyebrow uppercase text-ink-muted">
              {legend}
              {count > 0 && <span className="rounded-tag bg-primary-soft px-1.5 text-micro font-semibold normal-case tracking-normal text-ink">{count}</span>}
            </legend>
            <div className="flex flex-wrap gap-2">
              {options.map(([v, label]) => (
                <Chip key={v} selected={search.getAll(k).includes(v)} onClick={() => toggle(k, v)}>
                  {label}
                </Chip>
              ))}
            </div>
            {hint && <p className="mt-2.5 text-small text-ink-muted">{hint}</p>}
          </fieldset>
        );
      })}
    </div>
  );

  const pageAudience = scope?.audience ?? audience;
  const collectionSlug = scope?.collection?.slug ?? (mode.kind === 'collection' ? mode.collection : null);
  const hero = heroFor(mode.kind, collectionSlug, category, viewSlug, isKids);
  const lede = intro ?? hero.lede;
  const categories = collectionSlug ? (nav.data?.collections.find((c) => c.slug === collectionSlug)?.categories ?? []) : [];
  const sortLabel = SORTS.find((s) => s.value === (search.get('sort') ?? 'popular'))?.label ?? 'Popular';

  return (
    <div aria-busy={first.status === 'loading'} data-theme={pageAudience === 'kids' ? 'kids' : undefined} className="bg-bg font-body text-ink">
      {/* Editorial category header (brand-v2 §8.4) */}
      <Section tone="blush" spacing="none" className="overflow-hidden">
        <Container size="wide" className={cn('grid items-center gap-8 py-10 lg:gap-16', hero.image ? 'lg:grid-cols-12 lg:py-14' : 'lg:py-16')}>
          <Reveal trigger="mount" className={cn(hero.image && 'lg:col-span-7')}>
            {crumbs.length > 0 && <Breadcrumbs items={crumbs} className="mb-6" />}
            <Eyebrow rule>{hero.eyebrow}</Eyebrow>
            <h1 className="mt-5 text-balance font-display text-display-l font-normal text-ink [&_em]:font-light [&_em]:italic [&_em]:text-primary">{heading ? decorate(heading) : ' '}</h1>
            {lede && <p className="mt-6 max-w-2xl text-pretty text-lead text-ink-muted">{lede}</p>}
          </Reveal>
          {hero.image && (
            <Reveal trigger="mount" delay={0.12} className="hidden lg:col-span-5 lg:block">
              <ImageFrame {...lifestyle(hero.image, '(min-width: 1024px) 40vw, 100vw')} aspect="landscape" elevated priority />
            </Reveal>
          )}
        </Container>
        {categories.length > 0 && (
          <Container size="wide" className="pb-8 lg:pb-10">
            <nav aria-label={`${scope?.collection?.name ?? 'Collection'} categories`} className="-mx-gutter overflow-x-auto px-gutter [scrollbar-width:none] lg:mx-0 lg:overflow-visible lg:px-0">
              <ul className="flex w-max gap-2 lg:w-auto lg:flex-wrap">
                <li>
                  <CategoryLink to={`/${collectionSlug}`} active={!category}>
                    All
                  </CategoryLink>
                </li>
                {categories.map((c) => (
                  <li key={c.slug}>
                    <CategoryLink to={`/${collectionSlug}/${c.slug}`} active={category === c.slug}>
                      {c.name}
                    </CategoryLink>
                  </li>
                ))}
              </ul>
            </nav>
          </Container>
        )}
      </Section>

      {/* Sticky toolbar: filters left, count + sort right */}
      <div className="sticky top-16 z-sticky border-y border-line bg-bg/90 backdrop-blur-md lg:top-20">
        <Container size="wide" className="flex min-h-[64px] items-center gap-3 py-2">
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<SlidersHorizontal aria-hidden strokeWidth={1.5} className="h-4 w-4" />}
            onClick={() => setSheetOpen(true)}
          >
            Filters{applied.length ? ` · ${applied.length}` : ''}
          </Button>
          <div role="group" aria-label="Detail" className="hidden items-center gap-2 lg:flex">
            {STATIC_GROUPS.detailLevel.options.map(([v, label]) => (
              <Chip key={v} selected={search.getAll('detailLevel').includes(v)} onClick={() => toggle('detailLevel', v)}>
                {label}
              </Chip>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2 sm:gap-4">
            <p role="status" aria-live="polite" className="hidden text-small text-ink-muted sm:block">
              {data ? `${total} ${total === 1 ? 'design' : 'designs'}` : ''}
            </p>
            <DropdownMenu
              trigger={
                <button
                  type="button"
                  aria-label={`Sort: ${sortLabel}`}
                  className={cn('inline-flex min-h-[40px] items-center gap-2 rounded-chip px-3 text-small font-medium text-ink hover:bg-ink/5', focusRing)}
                >
                  <span className="text-ink-muted">Sort:</span> {sortLabel}
                  <ChevronDown aria-hidden strokeWidth={1.5} className="h-4 w-4" />
                </button>
              }
              items={[
                { type: 'label', label: 'Sort by' },
                ...SORTS.map((s) => ({
                  label: s.label,
                  icon: s.label === sortLabel ? <Check /> : <span className="h-4 w-4" />,
                  onSelect: () => setFilter('sort', [s.value]),
                })),
              ]}
            />
          </div>
        </Container>
      </div>

      <Container size="wide" className="pb-section pt-8 lg:pt-10">
        {mode.kind === 'search' && (
          <div className="mb-6 flex flex-wrap items-center gap-2" role="group" aria-label="Search in">
            {(['couples', 'kids'] as const).map((a) => (
              <Chip
                key={a}
                selected={audience === a}
                onClick={() => {
                  const s = new URLSearchParams(search);
                  s.set('audience', a);
                  s.delete('page');
                  s.delete('pairing');
                  s.delete('ageBand');
                  setSearch(s);
                }}
              >
                {a === 'couples' ? 'Couples & groups' : 'Kids'}
              </Chip>
            ))}
            {data?.otherAudienceTotal ? (
              <span className="ml-2 text-small text-ink-muted">
                {data.otherAudienceTotal} more in {audience === 'kids' ? 'Couples' : 'Kids'}
              </span>
            ) : null}
          </div>
        )}

        {applied.length > 0 && (
          <div className="mb-8 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-eyebrow uppercase text-ink-muted">Filtered by</span>
            {applied.map(({ k, v }) => (
              <Chip key={`${k}-${v}`} onRemove={() => toggle(k, v)}>
                {filterLabel(k, v, filterOpts)}
              </Chip>
            ))}
            <Button variant="link" size="sm" onClick={clearAll} className="ml-2">
              Clear all
            </Button>
          </div>
        )}

        <section aria-label="Designs">
          {first.status === 'loading' && !data && <GridSkeleton />}
          {first.status === 'error' && !data && <LoadError onRetry={first.reload} note="Your filters are saved." />}
          {data && items.length === 0 && (
            <EmptyState
              icon={<SearchX aria-hidden className="h-8 w-8" />}
              title={mode.kind === 'search' && applied.length === 0 ? `No scenes match “${q}”.` : 'No scenes match all of those.'}
              description={applied.length ? 'Try removing a filter.' : 'Try a different word, or browse a collection.'}
              action={
                applied.length ? (
                  <Button variant="secondary" onClick={clearAll}>
                    Clear filters
                  </Button>
                ) : (
                  <Link to="/couples" className={buttonClasses({ variant: 'secondary' })}>
                    Browse couples scenes
                  </Link>
                )
              }
            />
          )}
          {data && items.length > 0 && (
            <DesignGrid items={items} dimmed={first.status === 'loading'} label={heading} insertAfter={8} insert={<EditorialBreak kids={isKids} />} />
          )}

          {data && items.length > 0 && (
            <div className="mt-16 flex flex-col items-center gap-4">
              <p className="text-small text-ink-muted">
                Showing {items.length} of {total}
              </p>
              <div aria-hidden className="h-px w-48 overflow-hidden rounded-full bg-line">
                <div className="h-full bg-primary transition-[width] duration-slow" style={{ width: `${total ? Math.min(100, (items.length / total) * 100) : 0}%` }} />
              </div>
              {more.error && (
                <p role="alert" className="text-small text-danger">
                  Couldn’t load more. Your scenes are still here.
                </p>
              )}
              {items.length < total && (
                <Button variant="outline" size="lg" loading={more.loading} onClick={showMore}>
                  {more.error ? 'Try again' : 'Show more'}
                </Button>
              )}
            </div>
          )}
        </section>
      </Container>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Filters"
        side={wide ? 'right' : 'bottom'}
        footer={
          <div className="flex gap-3">
            <Button variant="ghost" onClick={clearAll}>
              Clear all
            </Button>
            <Button fullWidth onClick={() => setSheetOpen(false)}>
              Show {total} {total === 1 ? 'design' : 'designs'}
            </Button>
          </div>
        }
      >
        {filterGroups}
      </Sheet>
    </div>
  );
}

/* --------------------------------------------------------------------------------------------- */

/** Wraps the last word of a heading in <em> for the italic rosewood accent (visual only). */
function decorate(text: string) {
  const i = text.lastIndexOf(' ');
  if (i < 0 || text.startsWith('Results')) return text;
  return (
    <>
      {text.slice(0, i + 1)}
      <em>{text.slice(i + 1)}</em>
    </>
  );
}

function CategoryLink({ to, active, children }: { to: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      to={to}
      ref={(el) => {
        // Centre the active category in the horizontal scroller (phones) without scrolling the page.
        const sc = el?.closest('nav');
        if (active && el && sc && sc.scrollWidth > sc.clientWidth) {
          const r = el.getBoundingClientRect();
          const box = sc.getBoundingClientRect();
          sc.scrollLeft += r.left - box.left - box.width / 2 + r.width / 2;
        }
      }}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'inline-flex min-h-[40px] items-center whitespace-nowrap rounded-chip border px-4 text-small font-medium transition-colors duration-base',
        active ? 'border-ink bg-ink text-bg' : 'border-line-strong/40 bg-surface/70 text-ink hover:border-ink/50 hover:bg-surface',
        focusRing,
      )}
    >
      {children}
    </Link>
  );
}

const CATEGORY_IMAGES: Record<string, LifestyleImage> = { 'paint-night-scenery': 'finished-skyline' };

/** Editorial copy and imagery for each shelf. API descriptions win when present. CAT-7: kids get kids imagery only. */
function heroFor(kind: ListingMode['kind'], collection: string | null, category: string | undefined, _view: string | null, kids: boolean): { eyebrow: string; lede: string | null; image: LifestyleImage | null } {
  if (kind === 'search') return { eyebrow: 'Search', lede: null, image: null };
  if (kind === 'view') return { eyebrow: 'Groups & parties', lede: 'Big, joyful scenes that work for a table of six or a party of thirty. Everyone gets their own sheet.', image: 'groups' };
  if (kids || collection === 'kids')
    return { eyebrow: category ? 'Kids collection' : 'For little artists', lede: 'Bold, simple outlines with washable, kid-safe supplies. Dinosaurs, rockets, sea creatures and more.', image: 'kids' };
  return {
    eyebrow: category ? 'The couples collection' : 'For two',
    lede: 'Hand-finished scenes drawn for two people to colour side by side. Choose who’s in it, the detail and the size.',
    image: (category && CATEGORY_IMAGES[category]) || 'for-two',
  };
}

/** One editorial break inside the grid (brand-v2 §8.4). */
function EditorialBreak({ kids }: { kids: boolean }) {
  if (kids) {
    return (
      <Card tone="dusk" padding="xl" className="bg-dusk-glow text-center">
        <Eyebrow tone="gold" className="justify-center">
          Every kids kit
        </Eyebrow>
        <p className="mx-auto mt-4 max-w-2xl text-balance font-display text-h1 font-normal text-on-dusk">
          Washable, <em className="font-light italic text-gold-on-dusk">kid-safe</em> supplies, always.
        </p>
      </Card>
    );
  }
  return (
    <figure className="group relative overflow-hidden rounded-card">
      <ImageFrame {...lifestyle('kit-flatlay', '100vw')} aspect="cinema" scrim zoomOnHover className="hidden sm:block" />
      <ImageFrame {...lifestyle('kit-flatlay', '100vw')} aspect="square" scrim className="sm:hidden" />
      <span className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-6 sm:p-10">
        <Eyebrow as="span" tone="inverse" className="text-on-dusk/85">
          What’s in the box
        </Eyebrow>
        <span className="max-w-xl text-balance font-display text-h1 font-normal text-on-dusk">
          Everything for the evening, in <em className="font-light italic">one box</em>
        </span>
      </span>
    </figure>
  );
}

/** Filter sheet slides from the right on desktop, up from the bottom on phones. */
function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}
