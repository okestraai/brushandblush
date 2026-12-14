import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Expand, Gauge, Heart, Info, Palette, RectangleHorizontal, RectangleVertical, Smile, Square } from 'lucide-react';
import { POLICY_TEXT, type DesignDetail } from '@bb/contracts';
import { Accordion, Button, Carousel, Container, Dialog, Divider, Eyebrow, IconButton, ImageFrame, PriceTag, Section, SectionHeader, Skeleton, StarRating, cn } from '@bb/ui';
import { ApiFailure, catalogApi, useAsync } from '../catalog/api';
import { Breadcrumbs, DesignCard, LoadError, NotFoundState, useTitle } from '../catalog/components';
import { WishlistButton } from '../wishlist/WishlistButton';
import { ReviewsSection } from './ReviewsSection';
import { getConfigurator, onConfiguratorRegistered } from './slots';
import { BundleNudge, DesignKitsStrip } from '../kits/DesignKits';

const DETAIL: Record<string, string> = { simple: 'Simple', medium: 'Medium detail', intricate: 'Intricate detail' };
const PAIRING: Record<string, string> = { woman_man: 'Woman & man', two_women: 'Two women', two_men: 'Two men' };
const AGE: Record<string, string> = { age_3_5: 'Ages 3–5', age_6_8: 'Ages 6–8', age_9_12: 'Ages 9–12' };
const ORIENT: Record<string, string> = { portrait: 'Portrait', landscape: 'Landscape', square: 'Square' };
const ORIENT_ICON = { portrait: RectangleVertical, landscape: RectangleHorizontal, square: Square } as const;
const FRAME_ASPECT = { portrait: 'portrait', landscape: 'landscape', square: 'square' } as const;
/** Keeps the whole sheet in view beside the buy column on desktop (aspect-aware max width). */
const FIT_VIEWPORT = {
  portrait: 'lg:max-w-[calc((100vh_-_21rem)_*_0.8)]',
  landscape: 'lg:max-w-[calc((100vh_-_21rem)_*_1.25)]',
  square: 'lg:max-w-[calc(100vh_-_21rem)]',
} as const;

/** Wrapper for every state: the storefront layout already provides <main>. Kids pages re-skin via data-theme (CAT-7). */
function DesignShell({ audience, busy, children }: { audience?: 'couples' | 'kids' | null; busy?: boolean; children: React.ReactNode }) {
  return (
    <div aria-busy={busy || undefined} data-theme={audience === 'kids' ? 'kids' : undefined} className="bg-bg pb-28 font-body text-ink lg:pb-0">
      {children}
    </div>
  );
}

function ConfiguratorSlot({ design }: { design: DesignDetail }) {
  const [Comp, setComp] = useState(() => getConfigurator());
  useEffect(() => onConfiguratorRegistered(() => setComp(() => getConfigurator())), []);
  if (Comp) return <Comp design={design} />;
  // Until commerce registers the configurator: what the design offers, read-only (CAT-4).
  return (
    <div aria-label="Sizes and price" className="rounded-card bg-surface-2 p-5">
      <p className="text-eyebrow uppercase text-ink-muted">Sizes</p>
      <p className="mt-1">{design.sizes.map((s) => s.label).join(' · ') || 'Sizes coming soon'}</p>
      <p className="mt-4 text-eyebrow uppercase text-ink-muted">Price</p>
      <PriceTag cents={design.fromPriceCents} prefix="from " size="lg" />
    </div>
  );
}

type View = 'outline' | 'coloured';

function Gallery({ design }: { design: DesignDetail }) {
  const [view, setView] = useState<View>('outline');
  const [zoom, setZoom] = useState(false);
  // Hide the coloured toggle if that image cannot load (the page must still work: purchase.md §3.5).
  const [colouredOk, setColouredOk] = useState(true);
  useEffect(() => {
    setColouredOk(true);
    if (!design.colouredExampleUrl) return;
    const img = new Image();
    img.onerror = () => {
      setColouredOk(false);
      setView('outline');
    };
    img.src = design.colouredExampleUrl;
    return () => {
      img.onerror = null;
    };
  }, [design.colouredExampleUrl]);
  const srcFor = (v: View) => (v === 'outline' ? design.previewUrl : (design.colouredExampleUrl ?? design.previewUrl));
  const src = srcFor(view);
  const label = (v: View) => (v === 'outline' ? 'Outline' : 'Coloured example');
  const alt = `${view === 'outline' ? 'Line drawing' : 'Coloured example'}: ${design.title}`;
  const views: View[] = design.colouredExampleUrl && colouredOk ? ['outline', 'coloured'] : ['outline'];
  return (
    <div>
      {/* The stage: an oat wall with the sheet mounted on it, like a print in a gallery. */}
      <div className="relative flex items-center justify-center rounded-card bg-surface-3 p-6 sm:p-10 lg:h-[calc(100vh_-_15rem)] lg:min-h-[28rem] lg:p-12">
        <ImageFrame
          key={src ?? 'none'}
          src={src ?? undefined}
          alt={alt}
          aspect={FRAME_ASPECT[design.orientation]}
          frame="plain"
          elevated
          priority
          sizes="(min-width: 1024px) 50vw, 100vw"
          className={cn('w-full', FIT_VIEWPORT[design.orientation])}
          imgClassName="object-contain bg-surface"
        />
        {src && (
          <div className="absolute right-3 top-3 sm:right-4 sm:top-4">
            <IconButton variant="glass" label="Enlarge preview" icon={<Expand />} onClick={() => setZoom(true)} />
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {views.length > 1 ? (
          <div role="group" aria-label="Preview" className="flex gap-3">
            {views.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn(
                  'group flex min-h-tap items-center gap-3 rounded-field border bg-surface py-1.5 pl-1.5 pr-4 text-small transition-[border-color,box-shadow] duration-base',
                  'outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
                  view === v ? 'border-primary text-ink shadow-e2' : 'border-line text-ink-muted hover:border-line-strong hover:text-ink',
                )}
              >
                <ImageFrame src={srcFor(v) ?? undefined} alt="" aspect="square" frame="plain" className="w-10" imgClassName="object-contain bg-surface" />
                <span className={view === v ? 'font-medium' : undefined}>{label(v)}</span>
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <p className="flex items-start gap-2 text-small text-ink-muted sm:max-w-xs sm:text-right">
          <Info aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0 sm:order-last" />
          Preview is watermarked and low resolution. Your print is clean and full size.
        </p>
      </div>

      <Dialog open={zoom} onClose={() => setZoom(false)} title={`${design.title}: ${label(view).toLowerCase()}`} size="lg" closeLabel="Close preview">
        {src && <img src={src} alt={alt} className="mx-auto max-h-[72vh] w-auto rounded-image bg-surface object-contain" />}
      </Dialog>
    </div>
  );
}

function MetaChip({ icon: Icon, children }: { icon: typeof Heart; children: React.ReactNode }) {
  return (
    <li className="inline-flex items-center gap-1.5 rounded-chip border border-line bg-surface px-3 py-1.5 text-small text-ink">
      <Icon aria-hidden className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.75} />
      {children}
    </li>
  );
}

function listJoin(items: string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}` : (items[0] ?? '');
}

/** CAT-4 / STO-4 design page (catalog lane: everything but the configurator, which is commerce's slot). */
export function DesignPage() {
  const { slug = '' } = useParams();
  const state = useAsync(() => catalogApi.design(slug), slug);
  const similar = useAsync(() => catalogApi.similar(slug), `similar|${slug}`);
  const d = state.data && state.data.slug === slug ? state.data : null;
  useTitle(d?.title);

  if (state.status === 'error' && !d) {
    const missing = state.error instanceof ApiFailure && state.error.status === 404;
    return (
      <DesignShell>
        <Container size="content" className="py-section-sm">
          {missing ? <NotFoundState /> : <LoadError onRetry={state.reload} />}
        </Container>
      </DesignShell>
    );
  }
  if (!d) {
    return (
      <DesignShell busy>
        <Container size="wide" className="pt-6 lg:pt-10">
          <div aria-hidden className="grid gap-10 lg:grid-cols-12 lg:gap-16">
            <Skeleton className="aspect-portrait w-full lg:col-span-7 lg:aspect-auto lg:h-[calc(100vh_-_11rem)]" />
            <div className="space-y-5 lg:col-span-5">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-12 w-4/5" />
              <Skeleton shape="text" lines={3} />
              <Skeleton className="h-40 w-full" />
              <Button disabled fullWidth size="lg">
                Add to cart
              </Button>
            </div>
          </div>
        </Container>
      </DesignShell>
    );
  }

  const OrientIcon = ORIENT_ICON[d.orientation];
  const audienceFact = d.audience === 'kids' ? (d.ageBand ? AGE[d.ageBand] : null) : PAIRING[d.pairing ?? ''];
  const mediums = d.recommendedMediums.map((m) => m.name.toLowerCase());
  const sizesLine = d.sizes.map((s) => s.label.replace(/(\d)\s*x\s*(\d)/gi, '$1 × $2')).join(' · ');

  const details = [
    {
      value: 'included',
      title: "What's included",
      content: (
        <dl className="space-y-4">
          <div>
            <dt className="font-medium text-ink">Full kit</dt>
            <dd className="text-ink-muted">Outline, paper and supplies. Everything for the night, with a printed colour guide and a how-to card.</dd>
          </div>
          <div>
            <dt className="font-medium text-ink">Outline only</dt>
            <dd className="text-ink-muted">Printed outline and colour guide. Bring your own supplies.</dd>
          </div>
          <div>
            <dt className="font-medium text-ink">Download</dt>
            <dd className="text-ink-muted">PDF and PNG to print at home. {POLICY_TEXT.licence}</dd>
          </div>
          <p className="text-small text-ink-muted">Your exact kit is listed in the builder as you choose.</p>
        </dl>
      ),
    },
    {
      value: 'paper',
      title: 'Paper & supplies',
      content: (
        <div className="space-y-4">
          <p className="text-ink-muted">We match the paper to what you colour with, so the lines behave and the colour sits right.</p>
          {d.recommendedMediums.length > 0 && (
            <ul className="divide-y divide-line rounded-field border border-line bg-surface">
              {d.recommendedMediums.map((m) => (
                <li key={m.id} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                  <span className="font-medium text-ink">{m.name}</span>
                  <span className="text-small text-ink-muted sm:text-right">{m.surface}</span>
                </li>
              ))}
            </ul>
          )}
          {sizesLine && <p className="text-small text-ink-muted">Sizes for this scene: {sizesLine}.</p>}
        </div>
      ),
    },
    {
      value: 'shipping',
      title: 'Shipping & returns',
      content: (
        <ul className="space-y-2 text-ink-muted">
          <li>Each kit is printed to order. Shipping options, arrival dates and tax are shown at checkout.</li>
          <li>{POLICY_TEXT.returns}</li>
          <li>{POLICY_TEXT.downloads}</li>
        </ul>
      ),
    },
  ];

  return (
    <DesignShell audience={d.audience}>
      <Container size="wide" className="pt-5 lg:pt-8">
        <Breadcrumbs
          items={[
            { label: d.collectionName, href: `/${d.collectionSlug}` },
            { label: d.categoryName, href: `/${d.collectionSlug}/${d.categorySlug}` },
            { label: d.title },
          ]}
        />
        <div className="mt-5 grid gap-10 lg:mt-8 lg:grid-cols-12 lg:gap-14 xl:gap-20">
          <div className="lg:col-span-7">
            <div className="lg:sticky lg:top-28">
              <Gallery design={d} />
            </div>
          </div>

          <div className="lg:col-span-5">
            <Eyebrow rule>
              {d.collectionName} · {d.categoryName}
            </Eyebrow>
            <div className="mt-4 flex items-start justify-between gap-4">
              <h1 className="text-balance font-display text-h1 font-normal text-ink">{d.title}</h1>
              <div className="pt-1">
                <WishlistButton designId={d.id} title={d.title} />
              </div>
            </div>
            {d.reviewSummary.count > 0 && d.reviewSummary.average !== null && (
              <a href="#reviews" className="mt-3 inline-flex items-center gap-2 rounded-[6px] text-small text-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                <StarRating value={d.reviewSummary.average} size="sm" /> {d.reviewSummary.average.toFixed(1)} · {d.reviewSummary.count} {d.reviewSummary.count === 1 ? 'review' : 'reviews'}
              </a>
            )}
            <ul aria-label="About this design" className="mt-5 flex flex-wrap gap-2">
              <MetaChip icon={Gauge}>{DETAIL[d.detailLevel]}</MetaChip>
              <MetaChip icon={OrientIcon}>{ORIENT[d.orientation]}</MetaChip>
              {audienceFact && <MetaChip icon={d.audience === 'kids' ? Smile : Heart}>{audienceFact}</MetaChip>}
            </ul>
            {d.description && <p className="mt-6 max-w-reading text-lead text-ink-muted">{d.description}</p>}
            {mediums.length > 0 && (
              <p className="mt-4 flex items-start gap-2 text-body text-ink">
                <Palette aria-hidden className="mt-1 h-4 w-4 shrink-0 text-primary" />
                Best with {listJoin(mediums)}.
              </p>
            )}
            <Divider variant="rule" className="my-8" />
            <ConfiguratorSlot design={d} />
            <BundleNudge design={d} />
          </div>
        </div>
      </Container>

      {/* BUN-1: couples designs only; the strip renders nothing for kids designs (BUN-8, CAT-7). */}
      <div className="mt-section">
        <DesignKitsStrip design={d} />
      </div>

      <Section tone="surface">
        <Container size="content" className="grid gap-10 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <SectionHeader
              eyebrow="The kit"
              title={
                <>
                  {d.audience === 'kids' ? (
                    <>
                      Everything in <em>the kit</em>
                    </>
                  ) : (
                    <>
                      Everything for <em>the evening</em>
                    </>
                  )}
                </>
              }
              description="Choose how it arrives and what you colour with. We print the scene to order and match the paper to your medium."
            />
          </div>
          <div className="lg:col-span-7">
            <Accordion items={details} type="multiple" defaultValue={['included']} headingLevel={3} />
          </div>
        </Container>
      </Section>

      {/* Kids-design reviews are text-only pending the owner (QA M2-F08). */}
      <Section tone="bg">
        <Container size="content">
          <ReviewsSection slug={d.slug} title={d.title} textOnly={d.audience === 'kids'} />
        </Container>
      </Section>

      {similar.data && similar.data.length > 0 && (
        <Section tone="sunken" aria-labelledby="similar">
          <Container size="content">
            <SectionHeader
              eyebrow="You might also like"
              title={
                <span id="similar">
                  More like <em>this</em>
                </span>
              }
            />
            <div className="mt-10 md:mt-14">
              <Carousel label="More like this" variant="rail">
                {similar.data.slice(0, 8).map((s, i) => (
                  <DesignCard key={s.id} d={s} eager={i < 4} sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, 78vw" />
                ))}
              </Carousel>
            </div>
          </Container>
        </Section>
      )}
    </DesignShell>
  );
}
