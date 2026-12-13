import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, SearchX } from 'lucide-react';
import type { CollectionAudience, DesignListResponse, DesignSummary, FilterOptions } from '@bb/contracts';
import { Button, Chip, EmptyState, Select, Sheet, buttonClasses } from '@bb/ui';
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
  if (notFound) {
    return (
      <PageShell>
        <NotFoundState title="We couldn’t find that shelf." />
      </PageShell>
    );
  }

  const filterGroups = (
    <div className="space-y-6">
      {groups.map((k) => {
        const options: Array<[string, string]> =
          k === 'size'
            ? (filterOpts?.sizes ?? []).map((s) => [s.code, s.label])
            : k === 'medium'
              ? (filterOpts?.mediums ?? []).filter((m) => !isKids || m.kidsSafe).map((m) => [m.code, m.name])
              : STATIC_GROUPS[k].options;
        const legend = k === 'size' ? 'Size' : k === 'medium' ? 'Medium' : STATIC_GROUPS[k].legend;
        const hint = k === 'size' || k === 'medium' ? undefined : STATIC_GROUPS[k].hint;
        return (
          <fieldset key={k}>
            <legend className="mb-2 text-small font-semibold">{legend}</legend>
            <div className="flex flex-wrap gap-2">
              {options.map(([v, label]) => (
                <Chip key={v} selected={search.getAll(k).includes(v)} onClick={() => toggle(k, v)}>
                  {label}
                </Chip>
              ))}
            </div>
            {hint && <p className="mt-2 text-micro text-ink-muted">{hint}</p>}
          </fieldset>
        );
      })}
    </div>
  );

  return (
    <PageShell busy={first.status === 'loading'} audience={scope?.audience ?? audience}>
      {crumbs.length > 0 && <Breadcrumbs items={crumbs} />}
      <header className="mt-2 mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-h1">{heading}</h1>
          {intro && <p className="mt-1 text-ink-muted">{intro}</p>}
        </div>
        <div className="flex items-end gap-3">
          <p role="status" aria-live="polite" className="text-small text-ink-muted">
            {data ? `${total} ${total === 1 ? 'design' : 'designs'}` : ''}
          </p>
          <Select label="Sort" options={SORTS} value={search.get('sort') ?? 'popular'} onChange={(e) => setFilter('sort', [e.target.value])} />
        </div>
      </header>

      {mode.kind === 'search' && (
        <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Search in">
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
            <span className="text-small text-ink-muted">
              {data.otherAudienceTotal} more in {audience === 'kids' ? 'Couples' : 'Kids'}
            </span>
          ) : null}
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[240px_1fr] lg:gap-8">
        <aside className="hidden lg:block" aria-label="Filters">
          {filterGroups}
        </aside>
        <section>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" className="lg:hidden" leadingIcon={<SlidersHorizontal aria-hidden className="h-4 w-4" />} onClick={() => setSheetOpen(true)}>
              Filters{applied.length ? ` · ${applied.length}` : ''}
            </Button>
            {applied.map(({ k, v }) => (
              <Chip key={`${k}-${v}`} onRemove={() => toggle(k, v)}>
                {filterLabel(k, v, filterOpts)}
              </Chip>
            ))}
            {applied.length > 0 && (
              <Button variant="ghost" size="sm" onClick={clearAll}>
                Clear all
              </Button>
            )}
          </div>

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
          {data && items.length > 0 && <DesignGrid items={items} dimmed={first.status === 'loading'} label={heading} />}

          {data && items.length > 0 && (
            <div className="mt-8 flex flex-col items-center gap-3">
              <p className="text-small text-ink-muted">
                Showing {items.length} of {total}
              </p>
              {more.error && (
                <p role="alert" className="text-small text-danger">
                  Couldn’t load more. Your scenes are still here.
                </p>
              )}
              {items.length < total && (
                <Button variant="secondary" loading={more.loading} onClick={showMore}>
                  {more.error ? 'Try again' : 'Show more'}
                </Button>
              )}
            </div>
          )}
        </section>
      </div>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Filters"
        side="bottom"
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
    </PageShell>
  );
}
