import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { DesignDetail } from '@bb/contracts';
import { Button, Card, PriceTag, Skeleton, StarRating } from '@bb/ui';
import { ApiFailure, catalogApi, useAsync } from '../catalog/api';
import { Breadcrumbs, DesignGrid, LoadError, NotFoundState, PageShell, useTitle } from '../catalog/components';
import { WishlistButton } from '../wishlist/WishlistButton';
import { ReviewsSection } from './ReviewsSection';
import { getConfigurator, onConfiguratorRegistered } from './slots';

const DETAIL: Record<string, string> = { simple: 'Simple', medium: 'Medium detail', intricate: 'Intricate detail' };
const PAIRING: Record<string, string> = { woman_man: 'Woman & man', two_women: 'Two women', two_men: 'Two men' };
const AGE: Record<string, string> = { age_3_5: 'Ages 3–5', age_6_8: 'Ages 6–8', age_9_12: 'Ages 9–12' };
const ORIENT: Record<string, string> = { portrait: 'Portrait', landscape: 'Landscape', square: 'Square' };

function ConfiguratorSlot({ design }: { design: DesignDetail }) {
  const [Comp, setComp] = useState(() => getConfigurator());
  useEffect(() => onConfiguratorRegistered(() => setComp(() => getConfigurator())), []);
  if (Comp) return <Comp design={design} />;
  // Until commerce registers the configurator: what the design offers, read-only (CAT-4).
  return (
    <Card padding="md" tone="sunken" aria-label="Sizes and price">
      <p className="text-small text-ink-muted">Sizes</p>
      <p className="mt-1">{design.sizes.map((s) => s.label).join(' · ') || 'Sizes coming soon'}</p>
      <p className="mt-3 text-small text-ink-muted">Price</p>
      <PriceTag cents={design.fromPriceCents} prefix="from " size="lg" />
    </Card>
  );
}

function Gallery({ design }: { design: DesignDetail }) {
  const [view, setView] = useState<'outline' | 'coloured'>('outline');
  const src = view === 'outline' ? design.previewUrl : (design.colouredExampleUrl ?? design.previewUrl);
  const aspect = design.orientation === 'landscape' ? 'aspect-[5/4]' : design.orientation === 'square' ? 'aspect-square' : 'aspect-[4/5]';
  return (
    <div>
      <div className={`${aspect} overflow-hidden rounded-card bg-surface-2`}>
        {src ? (
          <img src={src} alt={`${view === 'outline' ? 'Line drawing' : 'Coloured example'}: ${design.title}`} className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full items-center justify-center text-small text-ink-muted">Preview unavailable</div>
        )}
      </div>
      {design.colouredExampleUrl && (
        <div role="group" aria-label="Preview" className="mt-3 inline-flex rounded-chip border border-line-strong p-1">
          {(['outline', 'coloured'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`min-h-tap rounded-chip px-4 text-small ${view === v ? 'bg-primary-soft text-ink' : 'text-ink-muted'}`}
            >
              {v === 'outline' ? 'Outline' : 'Coloured example'}
            </button>
          ))}
        </div>
      )}
      <p className="mt-2 text-micro text-ink-muted">Preview is watermarked and low resolution. Your print is clean and full size.</p>
    </div>
  );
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
    return <PageShell>{missing ? <NotFoundState /> : <LoadError onRetry={state.reload} />}</PageShell>;
  }
  if (!d) {
    return (
      <PageShell busy>
        <div aria-hidden className="grid gap-8 lg:grid-cols-2">
          <Skeleton className="aspect-[4/5] w-full" />
          <div className="space-y-4">
            <Skeleton shape="text" lines={2} />
            <Skeleton className="h-40 w-full" />
            <Button disabled fullWidth>
              Add to cart
            </Button>
          </div>
        </div>
      </PageShell>
    );
  }

  const facts = [DETAIL[d.detailLevel], ORIENT[d.orientation], d.audience === 'kids' ? (d.ageBand ? AGE[d.ageBand] : null) : PAIRING[d.pairing]].filter(Boolean).join(' · ');
  const mediums = d.recommendedMediums.map((m) => m.name.toLowerCase());

  return (
    <PageShell audience={d.audience}>
      <Breadcrumbs
        items={[
          { label: d.collectionName, href: `/${d.collectionSlug}` },
          { label: d.categoryName, href: `/${d.collectionSlug}/${d.categorySlug}` },
          { label: d.title },
        ]}
      />
      <div className="mt-4 grid gap-8 lg:grid-cols-2">
        <Gallery design={d} />
        <div className="lg:sticky lg:top-20 lg:self-start space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-h1">{d.title}</h1>
              <p className="mt-1 text-small text-ink-muted">{facts}</p>
              {d.reviewSummary.count > 0 && d.reviewSummary.average !== null && (
                <a href="#reviews" className="mt-2 inline-flex items-center gap-2 text-small underline-offset-2 hover:underline">
                  <StarRating value={d.reviewSummary.average} size="sm" /> {d.reviewSummary.average.toFixed(1)} · {d.reviewSummary.count} {d.reviewSummary.count === 1 ? 'review' : 'reviews'}
                </a>
              )}
            </div>
            <WishlistButton designId={d.id} title={d.title} />
          </div>
          {mediums.length > 0 && <p className="text-body">Best with {mediums.length > 1 ? `${mediums.slice(0, -1).join(', ')} or ${mediums[mediums.length - 1]}` : mediums[0]}.</p>}
          {d.description && <p className="text-body text-ink-muted">{d.description}</p>}
          <ConfiguratorSlot design={d} />
        </div>
      </div>

      {/* Kids-design reviews are text-only pending the owner (QA M2-F08). */}
      <ReviewsSection slug={d.slug} title={d.title} textOnly={d.audience === 'kids'} />

      {similar.data && similar.data.length > 0 && (
        <section aria-labelledby="similar" className="mt-12">
          <h2 id="similar" className="font-display text-h2">
            More like this
          </h2>
          <div className="mt-4">
            <DesignGrid items={similar.data.slice(0, 4)} label="More like this" />
          </div>
        </section>
      )}
    </PageShell>
  );
}
