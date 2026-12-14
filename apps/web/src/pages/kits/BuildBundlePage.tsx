import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Download, Plus, ScrollText, Search, ShoppingBag, Sparkles, X } from 'lucide-react';
import type { CartDto, DesignSummary, KitQuoteRequest } from '@bb/contracts';
import { Button, Card, Chip, Container, EmptyState, IconButton, OptionCard, OptionGroup, PriceTag, Sheet, Skeleton, cn, focusRing } from '@bb/ui';
import { PageHeader } from '../../layout/PageHeader';
import { useCart, usePageTitle } from '../../lib/commerce';
import { catalogApi, useAsync } from '../catalog/api';
import { LoadError, categoryLabel, designAlt } from '../catalog/components';
import { isKitsOff, kitsApi, useKitQuote } from './api';
import { AddedSheet, PreviewImg, CanvasSizeField, KitAdjustments, KitPriceSummary, MediumField, StepTitle, type Ask } from './components';
import { KitsOffState } from './KitPage';
import { DEFAULT_MAX_DESIGNS, KIT_FORMAT_NOTE, MIN_BUNDLE_DESIGNS, nextTierText, toggleTray, trayHint } from './kitLogic';

type ArtFormat = 'outline_only' | 'download';
type TrayDesign = Pick<DesignSummary, 'id' | 'slug' | 'title' | 'previewUrl' | 'categorySlug'>;
interface Stored {
  format: ArtFormat;
  tray: TrayDesign[];
}

const STORE_KEY = 'bb-art-bundle';
const PAGE_STEP = 24;

function loadStored(): Stored {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Stored>) : {};
    return { format: v.format === 'download' ? 'download' : 'outline_only', tray: Array.isArray(v.tray) ? v.tray.filter((d) => d && typeof d.id === 'string') : [] };
  } catch {
    return { format: 'outline_only', tray: [] };
  }
}

/**
 * Build-your-own art bundle (BUN-4, BUN-5, BUN-6): choose Prints or Download, pick designs from every couples
 * category into a tray (2 to the bundle maximum), then size and medium. The tray shows the server's live total, the
 * saving and the next tier. Kids designs never appear (the picker lists the couples collection only; BUN-8).
 * The tray survives a visit to a design page (session storage). `?d=<designId>&slug=<slug>` pre-fills one design.
 */
export function BuildBundlePage() {
  usePageTitle('Build an art bundle');
  const [params] = useSearchParams();
  const setCart = useCart((s) => s.set);
  const [stored] = useState(loadStored);
  const [format, setFormat] = useState<ArtFormat>(params.get('format') === 'download' ? 'download' : stored.format);
  const [tray, setTray] = useState<TrayDesign[]>(stored.tray);
  const [opts, setOpts] = useState<Partial<KitQuoteRequest>>({});
  const [category, setCategory] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [pageSize, setPageSize] = useState(PAGE_STEP);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<CartDto | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  // Pre-fill from the design page: the id goes in at once, the title and preview follow from the catalog.
  useEffect(() => {
    const id = params.get('d');
    if (!id) return;
    const slug = params.get('slug');
    setTray((t) => (t.some((x) => x.id === id) ? t : [...t, { id, slug: slug ?? '', title: '', previewUrl: null, categorySlug: '' }]));
    if (slug) {
      catalogApi.design(slug).then(
        (d) => setTray((t) => (d.audience !== 'couples' ? t.filter((x) => x.id !== id) : t.map((x) => (x.id === d.id ? { id: d.id, slug: d.slug, title: d.title, previewUrl: d.previewUrl, categorySlug: d.categorySlug } : x)))),
        () => undefined,
      );
    }
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORE_KEY, JSON.stringify({ format, tray } satisfies Stored));
    } catch {
      /* private mode: the tray just isn't remembered */
    }
  }, [format, tray]);

  // Search: light debounce so the grid doesn't flash on every key.
  useEffect(() => {
    const t = window.setTimeout(() => setQ(typed.trim()), 250);
    return () => window.clearTimeout(t);
  }, [typed]);
  useEffect(() => setPageSize(PAGE_STEP), [category, q]);

  const request = tray.length >= MIN_BUNDLE_DESIGNS ? { ...opts, designIds: tray.map((d) => d.id), kitType: format, copiesEach: 1 } : null;
  const { quote, pending, error } = useKitQuote(request);
  const maxDesigns = quote?.maxDesigns ?? DEFAULT_MAX_DESIGNS;
  const ask: Ask = (patch) => setOpts((o) => ({ ...o, sizeId: quote?.selection.sizeId, mediumId: quote?.selection.mediumId ?? undefined, ...patch }));

  // Fill in titles for pre-filled designs once the quote knows them.
  useEffect(() => {
    if (!quote) return;
    const known = new Map(quote.designs.map((d) => [d.design.id, d.design]));
    setTray((t) => (t.some((x) => !x.title && known.has(x.id)) ? t.map((x) => (!x.title && known.has(x.id) ? { ...x, ...pick(known.get(x.id)!) } : x)) : t));
  }, [quote]);

  const nav = useAsync(() => catalogApi.nav(), 'nav');
  const categories = nav.data?.collections.find((c) => c.slug === 'couples')?.categories ?? [];
  const listParams = useMemo(() => {
    const p = new URLSearchParams({ collection: 'couples', pageSize: String(pageSize), sort: 'popular' });
    if (category) p.set('category', category);
    if (q) p.set('q', q);
    return p;
  }, [category, q, pageSize]);
  const list = useAsync(() => catalogApi.list(listParams), listParams.toString());
  const items = (list.data?.items ?? []).filter((d) => d.audience === 'couples');

  const toggle = (d: TrayDesign) => setTray((t) => toggleTray(t, pick(d), maxDesigns));
  const chosen = new Set(tray.map((d) => d.id));
  const full = tray.length >= maxDesigns;

  const addToCart = async () => {
    if (!quote || !request) return;
    setAdding(true);
    setAddError(null);
    try {
      const next = await kitsApi.addToCart({ ...request, sizeId: quote.selection.sizeId, mediumId: quote.selection.mediumId ?? undefined, destination: 0 });
      setCart(next);
      setSheetOpen(false);
      setAdded(next);
      setTray([]);
    } catch (e) {
      setAddError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setAdding(false);
    }
  };

  if (isKitsOff(error)) {
    return (
      <Container size="content" className="py-section-sm">
        <KitsOffState />
      </Container>
    );
  }

  const tierText = quote ? nextTierText(quote.nextTier, tray.length, maxDesigns) : null;
  const trayPanel = (where: 'aside' | 'sheet') => (
    <TrayPanel
      where={where}
      tray={tray}
      format={format}
      quote={quote}
      pending={pending}
      errorMessage={error && !isKitsOff(error) ? error.message : null}
      maxDesigns={maxDesigns}
      tierText={tierText}
      ask={ask}
      onRemove={(id) => setTray((t) => t.filter((x) => x.id !== id))}
      onAdd={() => void addToCart()}
      adding={adding}
      addError={addError}
    />
  );

  return (
    <div className="pb-28 lg:pb-0">
      <PageHeader
        size="wide"
        eyebrow="Art only"
        title={
          <>
            Build your own <em>art bundle</em>
          </>
        }
        description="Choose prints or downloads, then pick designs from any category. No paints or pencils, just the art, and the more designs you pick, the more you save."
      >
        <p className="mt-4 text-small text-ink-muted">
          Want supplies too?{' '}
          <Link to="/kits" className="text-ink underline underline-offset-4">
            See our curated kits
          </Link>
          .
        </p>
      </PageHeader>

      <Container size="wide" className="grid gap-10 pb-section pt-8 lg:grid-cols-12 lg:gap-14 lg:pt-12">
        <div className="min-w-0 space-y-10 lg:col-span-8">
          <section aria-labelledby="build-format" className="space-y-4">
            <StepTitle n={1} id="build-format">
              Prints or download?
            </StepTitle>
            <OptionGroup legend="Format" hideLegend value={format} onChange={(v) => setFormat(v as ArtFormat)} layout="row">
              <OptionCard
                value="outline_only"
                icon={<ScrollText className="text-primary" />}
                title="Prints"
                description={KIT_FORMAT_NOTE.outline_only}
              />
              <OptionCard value="download" icon={<Download className="text-primary" />} title="Download" description={KIT_FORMAT_NOTE.download} />
            </OptionGroup>
          </section>

          <section aria-labelledby="build-designs" className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <StepTitle n={2} id="build-designs">
                Pick your designs
              </StepTitle>
              <p className="text-small text-ink-muted" aria-live="polite">
                {tray.length} of up to {maxDesigns} chosen
              </p>
            </div>
            <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
              <label htmlFor="bundle-search" className="sr-only">
                Search designs
              </label>
              <Search aria-hidden strokeWidth={1.5} className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                id="bundle-search"
                type="search"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="Search: sunsets, Paris, picnic…"
                className={cn('min-h-[48px] w-full rounded-field border border-line-strong bg-surface pl-11 pr-4 text-body shadow-e1 placeholder:text-ink-muted/70', focusRing)}
              />
            </form>
            <div role="group" aria-label="Category" className="-mx-gutter flex gap-2 overflow-x-auto px-gutter pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
              <Chip size="sm" selected={!category} onClick={() => setCategory(null)}>
                All categories
              </Chip>
              {categories.map((c) => (
                <Chip key={c.slug} size="sm" selected={category === c.slug} onClick={() => setCategory(category === c.slug ? null : c.slug)}>
                  {c.name}
                </Chip>
              ))}
            </div>

            <div aria-busy={list.status === 'loading'}>
              {list.status === 'loading' && !list.data && (
                <ul aria-hidden className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
                  {Array.from({ length: 8 }, (_, i) => (
                    <li key={i}>
                      <Skeleton className="aspect-portrait w-full" />
                      <Skeleton className="mt-2 h-4 w-3/4" />
                    </li>
                  ))}
                </ul>
              )}
              {list.status === 'error' && <LoadError onRetry={list.reload} />}
              {list.data && items.length === 0 && list.status !== 'error' && (
                <EmptyState
                  icon={<Search aria-hidden className="h-8 w-8" />}
                  title="No designs match."
                  description="Try another word or category."
                  action={
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setTyped('');
                        setCategory(null);
                      }}
                    >
                      Show all designs
                    </Button>
                  }
                />
              )}
              {items.length > 0 && (
                <ul aria-label="Designs" className={cn('grid grid-cols-2 gap-4 transition-opacity duration-base sm:grid-cols-3 xl:grid-cols-4', list.status === 'loading' && 'opacity-60')}>
                  {items.map((d) => {
                    const on = chosen.has(d.id);
                    const blocked = !on && full;
                    return (
                      <li key={d.id}>
                        <button
                          type="button"
                          aria-pressed={on}
                          aria-disabled={blocked || undefined}
                          onClick={() => !blocked && toggle(d)}
                          className={cn(
                            'group relative block w-full rounded-card border bg-surface p-2 text-left transition-[border-color,box-shadow] duration-base',
                            on ? 'border-primary shadow-e2 ring-1 ring-inset ring-primary' : 'border-line hover:border-ink/30 hover:shadow-e1',
                            blocked && 'cursor-not-allowed opacity-60',
                            focusRing,
                          )}
                        >
                          <PreviewImg src={d.previewUrl} alt={designAlt(d)} className="aspect-portrait w-full rounded-image bg-surface-2 object-contain p-[7%]" />
                          <span className="mt-2 block px-1 text-micro uppercase tracking-[0.06em] text-ink-muted">{categoryLabel(d.categorySlug)}</span>
                          <span className="block px-1 pb-1 text-small font-medium leading-snug text-ink">{d.title}</span>
                          <span
                            aria-hidden
                            className={cn(
                              'absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full shadow-e2 transition-colors duration-base',
                              on ? 'bg-primary text-primary-ink' : 'bg-surface text-ink group-hover:bg-primary-soft',
                            )}
                          >
                            {on ? <Check className="h-4 w-4" strokeWidth={2.5} /> : <Plus className="h-4 w-4" />}
                          </span>
                          <span className="sr-only">{on ? ', in your bundle' : blocked ? `, bundle is full (${maxDesigns} designs)` : ', add to bundle'}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {list.data && list.data.total > items.length && pageSize < 96 && (
                <div className="mt-8 flex justify-center">
                  <Button variant="outline" loading={list.status === 'loading'} onClick={() => setPageSize((n) => Math.min(96, n + PAGE_STEP))}>
                    Show more designs
                  </Button>
                </div>
              )}
            </div>
          </section>
        </div>

        <aside aria-label="Your bundle" className="hidden lg:col-span-4 lg:block">
          <div className="lg:sticky lg:top-28">{trayPanel('aside')}</div>
        </aside>
      </Container>

      {/* Phones: the tray as a bar in thumb reach; the full tray opens in a sheet. */}
      <div className="fixed inset-x-0 bottom-0 z-sticky border-t border-line bg-surface/95 px-gutter py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            {quote && tray.length >= MIN_BUNDLE_DESIGNS ? (
              <>
                <PriceTag cents={quote.totalCents} size="md" live pending={pending} />
                <p className="truncate text-micro text-ink-muted">
                  {tray.length} designs{quote.savingCents > 0 ? ` · saving ${quote.savingPct}%` : ''}
                </p>
              </>
            ) : (
              <p className="text-small text-ink-muted">{trayHint(tray.length, maxDesigns)}</p>
            )}
          </div>
          <Button size="lg" onClick={() => setSheetOpen(true)} disabled={tray.length === 0} leadingIcon={<ShoppingBag aria-hidden className="h-4 w-4" />}>
            Your bundle{tray.length ? ` (${tray.length})` : ''}
          </Button>
        </div>
      </div>
      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Your bundle">
        {trayPanel('sheet')}
      </Sheet>

      <AddedSheet cart={added} onClose={() => setAdded(null)} />
    </div>
  );
}

function pick(d: TrayDesign): TrayDesign {
  return { id: d.id, slug: d.slug, title: d.title, previewUrl: d.previewUrl, categorySlug: d.categorySlug };
}

function TrayPanel({
  where,
  tray,
  format,
  quote,
  pending,
  errorMessage,
  maxDesigns,
  tierText,
  ask,
  onRemove,
  onAdd,
  adding,
  addError,
}: {
  where: 'aside' | 'sheet';
  tray: TrayDesign[];
  format: ArtFormat;
  quote: ReturnType<typeof useKitQuote>['quote'];
  pending: boolean;
  errorMessage: string | null;
  maxDesigns: number;
  tierText: string | null;
  ask: Ask;
  onRemove: (id: string) => void;
  onAdd: () => void;
  adding: boolean;
  addError: string | null;
}) {
  const ready = tray.length >= MIN_BUNDLE_DESIGNS && !!quote;
  return (
    <Card tone={where === 'aside' ? 'elevated' : 'default'} padding={where === 'aside' ? 'lg' : 'none'} className={cn('space-y-5', where === 'sheet' && 'border-0 shadow-none')}>
      {where === 'aside' && <h2 className="text-eyebrow uppercase text-ink-muted">Your bundle</h2>}
      <p className="text-small text-ink-muted">
        {format === 'download' ? 'Downloads' : 'Prints'} · {trayHint(tray.length, maxDesigns)}
      </p>
      {tray.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {tray.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2.5">
              <PreviewImg src={d.previewUrl} alt="" className="aspect-portrait w-10 shrink-0 rounded-[4px] bg-surface-2 object-contain p-0.5" />
              <span className="min-w-0 flex-1 truncate text-small text-ink">{d.title || 'Design'}</span>
              <IconButton size="sm" label={`Remove ${d.title || 'design'}`} icon={<X aria-hidden className="h-4 w-4" />} onClick={() => onRemove(d.id)} />
            </li>
          ))}
        </ul>
      )}
      {tierText && (
        <p className="flex items-center gap-2 rounded-field bg-accent-soft px-3 py-2 text-small text-ink" aria-live="polite">
          <Sparkles aria-hidden className="h-4 w-4 shrink-0 text-accent" />
          {tierText}
        </p>
      )}
      {errorMessage && (
        <p role="alert" className="text-small text-danger">
          {errorMessage}
        </p>
      )}
      {ready && quote && (
        <>
          <div className="space-y-3">
            <h3 className="text-eyebrow uppercase text-ink">Size</h3>
            <CanvasSizeField quote={quote} ask={ask} />
          </div>
          {format === 'outline_only' && quote.options.medium.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-eyebrow uppercase text-ink">What will you colour with?</h3>
              <MediumField quote={quote} ask={ask} />
            </div>
          )}
          <KitAdjustments quote={quote} />
          <KitPriceSummary quote={quote} pending={pending} />
        </>
      )}
      <Button size="lg" fullWidth disabled={!ready || pending} loading={adding} onClick={onAdd} leadingIcon={<ShoppingBag aria-hidden className="h-4 w-4" />}>
        Add bundle to cart
      </Button>
      {addError && (
        <p role="alert" className="text-small text-danger">
          {addError}
        </p>
      )}
    </Card>
  );
}
