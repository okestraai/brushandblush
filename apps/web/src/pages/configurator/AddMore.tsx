import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Plus, Search, ShoppingBag, Wand2 } from 'lucide-react';
import { CATALOG_ROUTES, CUSTOM_ROUTES, CUSTOM_WEB, type CartLine, type CollectionAudience, type CustomConfigDto, type DesignListResponse, type DesignSummary } from '@bb/contracts';
import { Badge, Button, Card, ImageFrame, PriceTag, Skeleton } from '@bb/ui';
import { http } from '../../lib/http';
import { canAddScene, extrasSummary, pickerAudience, quoteRequestFrom, SCENE_REFUSAL_TEXT, type SceneDesign, type SceneDraft } from './builderLogic';
import { useSceneQuote } from './useSceneQuote';
import { Adjustments, DeliverySizeFields, MediumFields } from './SelectionFields';
import { ExtrasEditor } from './ExtrasEditor';
import { LineThumb, inputClasses, prettySize } from './builderUi';

const toScene = (d: DesignSummary): SceneDesign => ({ id: d.id, slug: d.slug, title: d.title, audience: d.audience, previewUrl: d.previewUrl });

/**
 * "Add another scene": browse or search the catalogue for one audience only (CAT-7: a kids page lists kids designs,
 * a couples page couples designs; the API never mixes them either).
 */
export function ScenePicker({ primary, scenes, onPick }: { primary: SceneDesign; scenes: SceneDraft[]; onPick: (d: SceneDesign) => void }) {
  const audience: CollectionAudience = pickerAudience(primary.audience);
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [results, setResults] = useState<DesignSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const p = new URLSearchParams({ audience, pageSize: '12', sort: 'popular' });
    if (submitted) p.set('q', submitted);
    setError(null);
    http<DesignListResponse>(`${CATALOG_ROUTES.designs}?${p}`).then(
      (r) => live && setResults(r.items),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [audience, submitted]);

  const search = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(query.trim());
  };

  return (
    <div className="space-y-5">
      <form role="search" onSubmit={search} className="flex gap-2">
        <label htmlFor="scene-search" className="sr-only">
          Search {audience === 'kids' ? 'kids' : 'couples'} designs
        </label>
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            id="scene-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={audience === 'kids' ? 'Search kids designs' : 'Search designs for two'}
            maxLength={100}
            className={`${inputClasses} pl-11`}
          />
        </div>
        <Button type="submit" variant="secondary" size="lg">
          Search
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-small text-danger">
          We couldn't load designs. {error}
        </p>
      )}
      {!results && !error && (
        <ul aria-hidden className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="space-y-2">
              <Skeleton className="aspect-portrait w-full" />
              <Skeleton shape="text" lines={1} />
            </li>
          ))}
        </ul>
      )}
      {results && results.length === 0 && <p className="rounded-card bg-surface-2 p-5 text-small text-ink-muted">No designs match "{submitted}".</p>}
      {results && results.length > 0 && (
        <ul aria-label={submitted ? `Results for ${submitted}` : 'Popular designs'} className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3">
          {results.map((d) => {
            const scene = toScene(d);
            const check = canAddScene(primary, scenes, scene);
            const reasonId = `scene-${d.id}-reason`;
            return (
              <li key={d.id} className="flex flex-col gap-2.5">
                <ImageFrame src={d.previewUrl ?? undefined} alt="" aspect="portrait" frame="mat" className={check.ok ? undefined : 'opacity-60'} />
                <p className="font-display text-[1rem] leading-snug text-ink">{d.title}</p>
                <Button
                  size="sm"
                  variant={check.ok ? 'secondary' : 'ghost'}
                  disabled={!check.ok}
                  aria-describedby={!check.ok ? reasonId : undefined}
                  onClick={() => onPick(scene)}
                  leadingIcon={check.ok ? <Plus aria-hidden className="h-4 w-4" /> : undefined}
                >
                  Add this scene
                </Button>
                {!check.ok && (
                  <p id={reasonId} className="text-micro text-ink-muted">
                    {SCENE_REFUSAL_TEXT[check.reason]}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** One extra scene, configured inline with the same fields as this design (server quote per scene). */
export function SceneEditor({ scene, index, onSelection, onRemove }: { scene: SceneDraft; index: number; onSelection: (s: SceneDraft['selection']) => void; onRemove: () => void }) {
  const { quote, pending, error, ask } = useSceneQuote(scene.design.id, scene.selection ? quoteRequestFrom(scene.selection) : {});
  const [open, setOpen] = useState(!scene.selection);
  useEffect(() => {
    if (quote) onSelection(quote.selection);
    // Only a new server answer changes the stored selection.
  }, [quote]);
  const headingId = `scene-${index}-heading`;
  const prefix = `scene-${index}`;
  return (
    <Card as="article" tone="elevated" padding="md" aria-labelledby={headingId} className="space-y-4">
      <div className="flex items-start gap-4">
        <LineThumb src={scene.design.previewUrl} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="text-eyebrow uppercase text-ink-muted">Scene {index + 2}</p>
          <h4 id={headingId} className="mt-1 font-display text-[1.125rem] leading-snug text-ink">
            {scene.design.title}
          </h4>
          {quote && (
            <p className="mt-0.5 text-small text-ink-muted">
              {[
                prettySize(quote.options.size.find((o) => o.value === quote.selection.sizeId)?.label ?? ''),
                quote.options.kitType.find((o) => o.value === quote.selection.kitType)?.label,
                quote.selection.kitType === 'download' ? null : `${quote.selection.copies} ${quote.selection.copies === 1 ? 'copy' : 'copies'}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>
        {quote && <PriceTag cents={quote.totalCents} size="md" live pending={pending} liveLabel={`${scene.design.title}:`} />}
      </div>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" aria-expanded={open} aria-controls={`${prefix}-fields`} onClick={() => setOpen((o) => !o)}>
          {open ? 'Done' : 'Change options'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onRemove}>
          Remove scene
        </Button>
      </div>
      {open && quote && (
        <div id={`${prefix}-fields`} className="space-y-9 border-t border-line pt-6">
          <DeliverySizeFields designId={scene.design.id} quote={quote} ask={(p, t) => void ask(p, t)} idPrefix={prefix} />
          <MediumFields designId={scene.design.id} quote={quote} ask={(p, t) => void ask(p, t)} idPrefix={prefix} />
          <ExtrasEditor quote={quote} disabled={pending} idPrefix={prefix} onChange={(v, touched) => void ask(v, touched)} onSupplySet={(n) => void ask({ supplySet: n }, 'supplySet')} />
          <Adjustments quote={quote} />
        </div>
      )}
    </Card>
  );
}

/**
 * "Use your own photo" (PRD §6): links into the custom outline flow. The switch is the server's
 * (`CUSTOM_OUTLINES_ENABLED` via /api/custom/config); off or unknown shows "Coming soon" and no link.
 */
export function OwnPhotoCard({ onStart }: { onStart: () => void }) {
  const [config, setConfig] = useState<CustomConfigDto | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    http<CustomConfigDto>(CUSTOM_ROUTES.config).then(
      (c) => live && setConfig(c),
      () => live && setConfig(null),
    );
    return () => {
      live = false;
    };
  }, []);
  const enabled = !!config?.enabled;
  return (
    <Card as="section" padding="none" aria-labelledby="own-photo-heading" className="flex h-full flex-col overflow-hidden">
      {/* Decorative: a photo becoming line art. */}
      <div aria-hidden className="relative flex h-36 items-center justify-center gap-3 bg-plum-50">
        <span className="flex h-20 w-16 -rotate-6 items-center justify-center rounded-[6px] bg-gradient-to-br from-rose-200 via-gold-100 to-sage-100 shadow-e2">
          <Camera className="h-6 w-6 text-plum-600" strokeWidth={1.5} />
        </span>
        <Wand2 className="h-5 w-5 text-plum-600" strokeWidth={1.5} />
        <span className="flex h-20 w-16 rotate-3 items-center justify-center rounded-[6px] border border-plum-600/40 bg-surface shadow-e2">
          <svg viewBox="0 0 40 50" className="h-12 w-10 text-plum-600" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round">
            <circle cx="14" cy="16" r="5" />
            <circle cx="27" cy="18" r="5" />
            <path d="M5 44c1-10 5-16 9-16s7 4 8 8c1-4 4-8 6-8 4 0 7 6 8 16" />
          </svg>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h4 id="own-photo-heading" className="font-display text-h3 font-normal text-ink">
            Use your own photo
          </h4>
          {config !== undefined && !enabled && <Badge tone="neutral">Coming soon</Badge>}
        </div>
        <p className="text-small text-ink-muted">We turn one of your photos into clean line art, then you choose its kit like any other scene. It joins this cart.</p>
        <div className="mt-auto pt-3">
          {enabled ? (
            <Button variant="secondary" onClick={onStart} leadingIcon={<Camera aria-hidden className="h-4 w-4" />}>
              Start with a photo
            </Button>
          ) : (
            config !== undefined && <p className="text-small text-ink-muted">Photo outlines aren't open yet. Your other scenes are unaffected.</p>
          )}
        </div>
      </div>
    </Card>
  );
}

/** Lines already in the cart (e.g. a photo outline added in the custom flow): shown so the order is complete. */
export function InCartList({ lines }: { lines: CartLine[] }) {
  if (lines.length === 0) return null;
  return (
    <section aria-labelledby="in-cart-heading" className="space-y-3 rounded-card bg-surface-2 p-5">
      <h4 id="in-cart-heading" className="flex items-center gap-2 text-eyebrow uppercase text-ink-muted">
        <ShoppingBag aria-hidden className="h-4 w-4" />
        Already in your cart
      </h4>
      <ul className="divide-y divide-line">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center gap-3 py-2.5 text-small first:pt-0 last:pb-0">
            <LineThumb src={l.thumbnailUrl} size="sm" className="!w-10" />
            <span className="min-w-0 flex-1 text-ink">
              {l.lineType === 'group_pack' ? `Group pack for ${l.headCount}` : l.designTitle}
              {l.isCustom ? ' (your photo)' : ''}
              {extrasSummary(l) ? <span className="text-ink-muted">{` · ${extrasSummary(l)}`}</span> : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function useOwnPhotoNavigate() {
  const navigate = useNavigate();
  return () => navigate(CUSTOM_WEB.guide);
}
