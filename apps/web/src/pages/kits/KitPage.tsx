import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, PackageOpen, ShoppingBag } from 'lucide-react';
import type { BundleKitType, CartDto, KitDetail, KitQuoteRequest } from '@bb/contracts';
import { BundleKitType as BundleKitTypeSchema } from '@bb/contracts';
import { Button, Card, Container, EmptyState, Eyebrow, PriceTag, Skeleton, buttonClasses, cn, focusRing } from '@bb/ui';
import { useCart, usePageTitle } from '../../lib/commerce';
import { HttpError } from '../../lib/http';
import { ApiFailure, useAsync } from '../catalog/api';
import { Breadcrumbs, LoadError, NotFoundState, designAlt } from '../catalog/components';
import { PriceBar } from '../configurator/OrderBuilder';
import { isEventsError, isKitsOff, kitsApi, useKitQuote } from './api';
import {
  AddedSheet,
  CanvasSizeField,
  CopiesEachField,
  FormatField,
  HeadCountField,
  KitAdjustments,
  KitPriceSummary,
  KitSizeField,
  MediumField,
  PreviewImg,
  SavingLine,
  StepTitle,
  SupplySetField,
  type Ask,
} from './components';
import { KIT_FORMAT_LABEL, includedDesignIds, kitEyebrow, kitSizesLabel, requestFromSelection } from './kitLogic';

const DEFAULT_PEOPLE = 6;

function initialFormat(params: URLSearchParams): BundleKitType | undefined {
  const f = BundleKitTypeSchema.safeParse(params.get('format'));
  return f.success ? f.data : undefined;
}

/** Kits are switched off (KITS_ENABLED) or the API is down: one calm page with a way on. */
export function KitsOffState() {
  return (
    <EmptyState
      icon={<PackageOpen aria-hidden className="h-8 w-8" />}
      title="Kits are taking a short break."
      description="Every design is still available on its own. Kits will be back soon."
      action={
        <Link to="/couples" className={buttonClasses({ variant: 'primary' })}>
          Browse couples scenes
        </Link>
      }
    />
  );
}

/**
 * Kit page (BUN-1..4, BUN-6): header, the kit's designs (the ones the chosen size includes are lit, the rest dimmed),
 * then the builder: Format, Kit size (couples) or Number of people (group), Canvas size, Medium, Supply set and
 * Copies of each. Every change re-quotes on the server; options that don't fit stay visible with their reason.
 */
export function KitPage() {
  const { slug = '' } = useParams();
  const detail = useAsync(() => kitsApi.detail(slug), `kit|${slug}`);
  const kit = detail.data && detail.data.slug === slug ? detail.data : null;
  usePageTitle(kit?.name ?? 'Kit');

  if (detail.status === 'error' && !kit) {
    const err = detail.error;
    const missing = (err instanceof HttpError || err instanceof ApiFailure) && err.status === 404;
    return (
      <Container size="content" className="py-section-sm">
        {missing ? <NotFoundState title="This kit has moved on." backHref="/kits" backLabel="See all kits" /> : isKitsOff(err) ? <KitsOffState /> : <LoadError onRetry={detail.reload} />}
      </Container>
    );
  }
  if (!kit) return <KitPageSkeleton />;
  return <KitBuilder key={kit.slug} kit={kit} />;
}

function KitPageSkeleton() {
  return (
    <Container size="wide" aria-busy="true" className="pb-section pt-8 lg:pt-12">
      <p className="sr-only">Loading kit…</p>
      <div aria-hidden className="grid gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="space-y-5 lg:col-span-7">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-12 w-3/4" />
          <Skeleton shape="text" lines={2} />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="aspect-portrait w-full" />
            ))}
          </div>
        </div>
        <div className="space-y-4 lg:col-span-5">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    </Container>
  );
}

function KitBuilder({ kit }: { kit: KitDetail }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const setCart = useCart((s) => s.set);
  const isGroup = kit.kind === 'group';
  const [req, setReq] = useState<Partial<KitQuoteRequest>>(() => ({
    kitSlug: kit.slug,
    kitType: isGroup ? (initialFormat(params) === 'outline_only' ? 'outline_only' : 'full_kit') : (initialFormat(params) ?? 'full_kit'),
    ...(isGroup ? { headCount: Math.max(2, Number(params.get('people')) || DEFAULT_PEOPLE) } : { kitSize: Number(params.get('size')) || kit.kitSizes[0] }),
    copiesEach: 1,
  }));
  const { quote, pending, error } = useKitQuote(req);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<CartDto | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  const ask: Ask = (patch) => setReq((r) => ({ ...r, ...(quote ? requestFromSelection(quote.selection) : {}), ...patch, kitSlug: kit.slug }));

  const kitSize = quote?.selection.kitSize ?? req.kitSize ?? null;
  const included = useMemo(() => {
    if (!isGroup) return includedDesignIds(kit.designs.map((d) => d.id), kitSize);
    return new Set(quote ? quote.designs.map((d) => d.design.id) : kit.designs.map((d) => d.id));
  }, [isGroup, quote, kit.designs, kitSize]);
  const copiesById = new Map((quote?.designs ?? []).map((d) => [d.design.id, d.copies]));

  const addToCart = async () => {
    if (!quote) return;
    setAdding(true);
    setAddError(null);
    try {
      const next = await kitsApi.addToCart({ ...req, ...requestFromSelection(quote.selection), kitSlug: kit.slug, destination: 0 });
      setCart(next);
      setAdded(next);
    } catch (e) {
      if (isEventsError(e)) navigate(`/groups/events?people=${req.headCount ?? ''}`);
      else setAddError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setAdding(false);
    }
  };

  const sel = quote?.selection;
  const isDownload = sel?.kitType === 'download';
  const sections: Array<{ key: string; title: string; body: ReactNode }> = [];
  if (isGroup) sections.push({ key: 'people', title: 'How many people are painting?', body: <HeadCountField quote={quote} value={req.headCount ?? DEFAULT_PEOPLE} onChange={(headCount) => ask({ headCount })} /> });
  if (quote) {
    sections.push({ key: 'format', title: 'Format', body: <FormatField quote={quote} ask={ask} /> });
    if (!isGroup) sections.push({ key: 'size', title: 'Kit size', body: <KitSizeField quote={quote} ask={ask} /> });
    sections.push({ key: 'canvas', title: 'Canvas size', body: <CanvasSizeField quote={quote} ask={ask} /> });
    if (!isDownload) sections.push({ key: 'medium', title: 'Medium', body: <MediumField quote={quote} ask={ask} /> });
    if (sel?.kitType === 'full_kit' && quote.options.supplySet.length > 0) sections.push({ key: 'supplies', title: 'Supply set', body: <SupplySetField quote={quote} ask={ask} /> });
    if (!isGroup && !isDownload) sections.push({ key: 'copies', title: 'Copies of each', body: <CopiesEachField quote={quote} ask={ask} /> });
  }

  const caption = quote
    ? [isGroup ? `${sel?.headCount} people` : `${sel?.kitSize} designs`, KIT_FORMAT_LABEL[quote.selection.kitType]].filter(Boolean).join(' · ')
    : undefined;
  const eventsError = isEventsError(error);

  return (
    <div className="pb-32 lg:pb-0">
      <Container size="wide" className="pt-5 lg:pt-8">
        <Breadcrumbs items={[{ label: 'Kits', href: '/kits' }, { label: isGroup ? 'Group kits' : 'Couples kits', href: `/kits?kind=${kit.kind}` }, { label: kit.name }]} />
      </Container>
      <Container size="wide" className="grid gap-10 pb-section pt-5 lg:grid-cols-12 lg:gap-14 lg:pt-8 xl:gap-20">
        <div className="lg:col-span-7">
          <Eyebrow rule>{kitEyebrow(kit)}</Eyebrow>
          <h1 className="mt-4 text-balance font-display text-h1 font-normal text-ink">{kit.name}</h1>
          {kit.description && <p className="mt-4 max-w-reading text-lead text-ink-muted">{kit.description}</p>}
          <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-small text-ink">
            <li className="flex items-center gap-2">
              <Check aria-hidden className="h-4 w-4 text-accent" strokeWidth={2.5} />
              {isGroup ? 'A print for everyone, shared supplies' : `${kitSizesLabel(kit.kitSizes)}, one shared supply set`}
            </li>
            <li className="flex items-center gap-2">
              <Check aria-hidden className="h-4 w-4 text-accent" strokeWidth={2.5} />
              {isGroup ? 'Prints only if you have supplies' : 'Art only? Choose Prints only or Download'}
            </li>
          </ul>

          <section aria-labelledby="kit-designs" className="mt-10">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="kit-designs" className="font-display text-h3 font-normal text-ink">
                {isGroup ? 'The designs' : `In your ${kitSize ?? ''}-design kit`}
              </h2>
              {!isGroup && kit.designs.length > (kitSize ?? 0) && <p className="text-small text-ink-muted">Dimmed designs join at a bigger kit size.</p>}
              {isGroup && quote && <p className="text-small text-ink-muted">Prints are shared out across the table.</p>}
            </div>
            <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5">
              {kit.designs.map((d) => {
                const on = included.has(d.id);
                const copies = copiesById.get(d.id);
                return (
                  <li key={d.id} className={cn('transition-opacity duration-base', !on && 'opacity-40')}>
                    <Link to={`/designs/${encodeURIComponent(d.slug)}`} className={cn('group block rounded-image', focusRing)}>
                      <PreviewImg src={d.previewUrl} alt={designAlt(d)} className="aspect-portrait w-full rounded-image bg-surface-2 object-contain p-[7%] shadow-hairline" />
                      <span className="mt-2 block text-small font-medium text-ink underline-offset-4 group-hover:underline">{d.title}</span>
                      <span className="block text-micro text-ink-muted">
                        {on ? (isGroup && copies ? `${copies} ${copies === 1 ? 'print' : 'prints'}` : 'Included') : `In the bigger kit`}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <aside aria-label="Build your kit" className="space-y-8 lg:col-span-5">
          {!quote && !error && (
            <div aria-busy="true" className="space-y-4">
              <p className="sr-only">Loading options…</p>
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          )}
          {error && !quote && !eventsError && (
            <p role="alert" className="rounded-card bg-surface-2 p-5 text-small text-danger">
              We couldn't price this kit. {error.message}
            </p>
          )}
          {sections.map((s, i) => (
            <section key={s.key} aria-labelledby={`kit-step-${s.key}`} className="space-y-4">
              <StepTitle n={i + 1} id={`kit-step-${s.key}`}>
                {s.title}
              </StepTitle>
              {s.body}
            </section>
          ))}
          {eventsError && (
            <Card tone="highlight" padding="md" role="status">
              <p className="text-small">
                More than {quote?.maxHeadCount ?? 30} people? We'll plan it with you.{' '}
                <Link className="underline underline-offset-4" to={`/groups/events?people=${req.headCount ?? ''}`}>
                  Tell us about your event
                </Link>
              </p>
            </Card>
          )}
          {quote && error && !eventsError && (
            <p role="alert" className="text-small text-danger">
              That change didn't go through. {error.message}
            </p>
          )}
          {quote && <KitAdjustments quote={quote} />}
          {quote && (
            <Card tone="sunken" padding="md">
              <KitPriceSummary quote={quote} pending={pending} />
            </Card>
          )}
          {quote && (
            <PriceBar
              price={
                <>
                  <PriceTag cents={quote.totalCents} size="lg" live pending={pending} />
                  <SavingLine quote={quote} short className="mt-1 text-micro lg:hidden" />
                </>
              }
              caption={caption}
              action={
                <Button size="lg" onClick={() => void addToCart()} loading={adding} disabled={pending || eventsError} leadingIcon={<ShoppingBag aria-hidden className="h-4 w-4" />}>
                  Add kit to cart
                </Button>
              }
            />
          )}
          {addError && (
            <p role="alert" className="text-small text-danger">
              {addError}
            </p>
          )}
        </aside>
      </Container>
      <AddedSheet cart={added} thumb={kit.designs[0]?.previewUrl ?? null} onClose={() => setAdded(null)} />
    </div>
  );
}
