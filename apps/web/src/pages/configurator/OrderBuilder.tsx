import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, CircleCheck, Plus, ShieldCheck } from 'lucide-react';
import type { CartDto, SupplyChoice } from '@bb/contracts';
import { Button, Card, ImageFrame, OptionCard, OptionGroup, PriceTag, Sheet, Skeleton, StepTransition, cn, formatCents } from '@bb/ui';
import type { ConfiguratorSlotProps } from '../design/slots';
import { commerceApi, useCart, useCartLoader } from '../../lib/commerce';
import { HttpError } from '../../lib/http';
import {
  STEPS,
  STEP_PARAM,
  MAX_EXTRA_SCENES,
  canAddScene,
  clearOrderReturn,
  clearScenes,
  loadScenes,
  nextStep,
  orderLines,
  parseStep,
  prevStep,
  readOrderReturn,
  requestFromParams,
  returnPathFor,
  saveScenes,
  setOrderReturn,
  splitPreview,
  stepIndex,
  writeSelectionParams,
  type OrderReturn,
  type SceneDesign,
  type SceneDraft,
  type StepId,
} from './builderLogic';
import { useSceneQuote } from './useSceneQuote';
import { Adjustments, Breakdown, DeliverySizeFields, MediumFields } from './SelectionFields';
import { ExtrasEditor } from './ExtrasEditor';
import { InCartList, OwnPhotoCard, SceneEditor, ScenePicker, useOwnPhotoNavigate } from './AddMore';
import { Disclosure, LineExtrasList, LineThumb, StepNav, SummaryRow, prettySize, signedCents } from './builderUi';

const session = () => (typeof window === 'undefined' ? null : window.sessionStorage);

/**
 * Price + primary action. Phones: a fixed bottom bar (brand-v2 §8.6). Desktop: an elevated card at the end of the
 * buy column. One element for both, so the CTA exists once in the DOM.
 */
export function PriceBar({ price, caption, action }: { price: ReactNode; caption?: ReactNode; action: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-sticky border-t border-line bg-surface/95 px-gutter py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:static lg:z-auto lg:rounded-card lg:border-0 lg:bg-surface lg:p-6 lg:shadow-e2 lg:backdrop-blur-none">
      <div className="flex items-center justify-between gap-4 lg:flex-col lg:items-stretch lg:gap-5">
        <div className="min-w-0 lg:flex lg:items-end lg:justify-between lg:gap-4">
          {caption && <div className="hidden min-w-0 text-small text-ink-muted lg:block">{caption}</div>}
          <div className="leading-none lg:text-right">{price}</div>
          {caption && <div className="mt-1 truncate text-micro text-ink-muted lg:hidden">{caption}</div>}
        </div>
        <div className="shrink-0 [&>button]:lg:w-full">{action}</div>
      </div>
    </div>
  );
}

/**
 * Stepped order builder on the design page (replaces the long configurator form):
 *   1 Delivery & size -> 2 Medium -> 3 Supplies & extras -> 4 Add more (another scene / your photo) -> 5 Review.
 * The step and this design's selection live in the URL (`?step=extras&size=…&x=id:2`), so steps are deep-linkable
 * and the browser's back/forward moves between them. Every price is the server's: a quote per scene and, on the
 * review step, a cart preview for the whole order (CFG-5 shared supplies included). Defaults are a valid kit, so
 * "Add to cart" works from any step (purchase.md §1 tap budget).
 */
export function OrderBuilder({ design }: ConfiguratorSlotProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const step = parseStep(params);
  const setCart = useCart((s) => s.set);
  const cart = useCartLoader();
  const [initial] = useState(() => requestFromParams(params));
  const { quote, pending, error: quoteError, ask } = useSceneQuote(design.id, initial);
  const primary: SceneDesign = useMemo(() => ({ id: design.id, slug: design.slug, title: design.title, audience: design.audience, previewUrl: design.previewUrl }), [design]);
  const [scenes, setScenes] = useState<SceneDraft[]>(() => (session() ? loadScenes(session()!, design.id) : []));
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<CartDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orderReturn, setReturn] = useState<OrderReturn | null>(() => (session() ? readOrderReturn(session()!) : null));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const lastIndex = useRef(stepIndex(step));

  // This design's selection follows every server answer into the URL (replace: a change is not a history step).
  useEffect(() => {
    if (!quote) return;
    setParams((p) => writeSelectionParams(p, quote.selection), { replace: true });
  }, [quote]);

  useEffect(() => {
    if (session()) saveScenes(session()!, design.id, scenes);
  }, [scenes, design.id]);

  // Back on the page that started "use your own photo": the round trip is over.
  useEffect(() => {
    if (orderReturn && orderReturn.designId === design.id && session()) clearOrderReturn(session()!);
  }, [orderReturn, design.id]);

  // Keyboard and screen-reader users land on the new step's heading.
  useEffect(() => {
    lastIndex.current = stepIndex(step);
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const goTo = (id: StepId) => {
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.set(STEP_PARAM, id);
      return n;
    });
  };

  const lines = orderLines(design.id, quote?.selection ?? null, scenes);
  const waitingScenes = scenes.filter((s) => !s.selection).length;
  const comingBackFromPhoto = orderReturn && orderReturn.designId !== design.id ? orderReturn : null;

  const addToCart = async (supplyChoices: Array<{ mediumId: string; choice: SupplyChoice }> = []) => {
    if (!quote || lines.length === 0) return;
    setAdding(true);
    setError(null);
    try {
      const next = await commerceApi.addItems({ lines, supplyChoices });
      setCart(next);
      setAdded(next);
      setScenes([]);
      if (session()) clearScenes(session()!, design.id);
    } catch (e) {
      if (e instanceof HttpError && e.code === 'events_form_required') navigate(`/groups/events?design=${encodeURIComponent(design.id)}&people=${quote.selection.copies}`);
      else setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setAdding(false);
    }
  };

  const startOwnPhoto = useOwnPhotoNavigate();
  const onOwnPhoto = () => {
    const ret = { path: returnPathFor(location.pathname, params), designId: design.id, title: design.title };
    if (session()) setOrderReturn(session()!, ret);
    startOwnPhoto();
  };

  if (!quote) {
    return (
      <div aria-busy="true" className="space-y-6">
        {quoteError ? (
          <p role="alert" className="rounded-card bg-surface-2 p-5 text-small text-danger">
            We couldn't load prices. {quoteError}
          </p>
        ) : (
          <>
            <p className="sr-only">Loading options…</p>
            <div aria-hidden className="grid grid-cols-5 gap-2">
              {STEPS.map((s) => (
                <Skeleton key={s.id} shape="circle" className="mx-auto h-11 w-11" />
              ))}
            </div>
            <div aria-hidden className="grid grid-cols-3 gap-3">
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-36 w-full" />
            </div>
            <Skeleton className="h-24 w-full" />
          </>
        )}
      </div>
    );
  }

  const current = stepIndex(step);
  const back = prevStep(step);
  const forward = nextStep(step);
  const direction: 1 | -1 = current >= lastIndex.current ? 1 : -1;
  const askNow = (p: Parameters<typeof ask>[0], t?: Parameters<typeof ask>[1]) => void ask(p, t);
  const sel = quote.selection;
  const caption = [
    prettySize(quote.options.size.find((o) => o.value === sel.sizeId)?.label ?? ''),
    quote.options.kitType.find((o) => o.value === sel.kitType)?.label,
    sel.kitType === 'download' ? null : quote.options.medium.find((o) => o.value === sel.mediumId)?.label,
    sel.kitType === 'download' ? null : `${sel.copies} ${sel.copies === 1 ? 'copy' : 'copies'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section aria-labelledby="order-builder-heading" className="space-y-8">
      <h2 id="order-builder-heading" className="sr-only">
        Build your order
      </h2>

      {comingBackFromPhoto && (
        <Card tone="highlight" padding="sm" role="status">
          <p className="text-small">
            Adding your photo outline to your order with {comingBackFromPhoto.title}. Add it to the cart, then go back to finish.
          </p>
        </Card>
      )}

      <StepNav steps={STEPS} current={current} onSelect={(id) => goTo(id as StepId)} />

      <h3 ref={headingRef} tabIndex={-1} className="scroll-mt-32 rounded-[6px] outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-4 focus-visible:ring-offset-bg">
        <span className="flex items-center gap-3 text-eyebrow uppercase text-ink-muted">
          <span aria-hidden className="h-px w-6 bg-accent" />
          Step {current + 1} of {STEPS.length}
          <span className="sr-only">:</span>
        </span>
        <span className="mt-2 block font-display text-h2 font-normal text-ink">{STEPS[current].label}</span>
      </h3>

      <StepTransition stepKey={step} direction={direction}>
        {step === 'size' && <DeliverySizeFields designId={design.id} quote={quote} ask={askNow} orientation={design.orientation} />}
        {step === 'medium' && <MediumFields designId={design.id} quote={quote} ask={askNow} />}
        {step === 'extras' && <ExtrasEditor quote={quote} disabled={pending} onChange={(v, t) => askNow(v, t)} onSupplySet={(n) => askNow({ supplySet: n }, 'supplySet')} />}
        {step === 'more' && (
          <div className="space-y-8">
            <section aria-labelledby="more-scenes-heading" className="space-y-5">
              <div className="space-y-1">
                <h4 id="more-scenes-heading" className="font-display text-h3 font-normal text-ink">
                  Add another scene
                </h4>
                <p className="text-small text-ink-muted">
                  One order, several designs. Kits with the same medium can share one supply set; we ask on the review step so you never pay twice for the same supplies.
                </p>
              </div>
              {scenes.length > 0 && (
                <ul className="space-y-3">
                  {scenes.map((s, i) => (
                    <li key={s.design.id}>
                      <SceneEditor
                        scene={s}
                        index={i}
                        onSelection={(selection) => setScenes((all) => all.map((x) => (x.design.id === s.design.id ? { ...x, selection } : x)))}
                        onRemove={() => setScenes((all) => all.filter((x) => x.design.id !== s.design.id))}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {picking ? (
                <div className="space-y-4 rounded-card bg-surface-2 p-4 sm:p-5">
                  <ScenePicker
                    primary={primary}
                    scenes={scenes}
                    onPick={(d) => {
                      if (!canAddScene(primary, scenes, d).ok) return;
                      setScenes((all) => [...all, { design: d, selection: null }]);
                      setPicking(false);
                    }}
                  />
                  <Button variant="ghost" size="sm" onClick={() => setPicking(false)}>
                    Close search
                  </Button>
                </div>
              ) : null}
            </section>
            {!picking && (
              <div className={cn('grid gap-4', design.audience !== 'kids' && !comingBackFromPhoto && 'sm:grid-cols-2')}>
                <Card as="div" padding="none" className="flex h-full flex-col overflow-hidden">
                  <div aria-hidden className="relative flex h-36 items-center justify-center bg-rose-50">
                    <ImageFrame src={design.previewUrl ?? undefined} alt="" aspect="portrait" frame="mat" className="w-[4.5rem] -rotate-6 shadow-e2" />
                    <span className="-ml-3 flex aspect-portrait w-[4.5rem] rotate-3 items-center justify-center rounded-image border border-dashed border-rose-700/40 bg-surface/80 text-rose-700 shadow-e1">
                      <Plus className="h-6 w-6" strokeWidth={1.5} />
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-5">
                    <p className="font-display text-h3 font-normal text-ink">{scenes.length ? 'One more scene?' : 'Pair it with another scene'}</p>
                    <p className="text-small text-ink-muted">
                      {scenes.length >= MAX_EXTRA_SCENES ? `That's the most for one order (${MAX_EXTRA_SCENES} extra scenes).` : 'Browse our designs and choose its kit right here.'}
                    </p>
                    <div className="mt-auto pt-3">
                      <Button variant="secondary" disabled={scenes.length >= MAX_EXTRA_SCENES} onClick={() => setPicking(true)} leadingIcon={<Plus aria-hidden className="h-4 w-4" />}>
                        {scenes.length ? 'Add another scene' : 'Choose a scene'}
                      </Button>
                    </div>
                  </div>
                </Card>
                {design.audience !== 'kids' && !comingBackFromPhoto && <OwnPhotoCard onStart={onOwnPhoto} />}
              </div>
            )}
            {cart && <InCartList lines={cart.lines} />}
          </div>
        )}
        {step === 'review' && <ReviewStep lines={lines} waitingScenes={waitingScenes} adding={adding} onAdd={(choices) => void addToCart(choices)} />}
      </StepTransition>

      {step !== 'review' && <Adjustments quote={quote} />}

      {step !== 'review' && step !== 'more' && quote.includes.length > 0 && (
        <div className="border-t border-line pt-6">
          <h4 className="text-eyebrow uppercase text-ink-muted">What's included</h4>
          <ul className="mt-3 grid gap-x-6 gap-y-2 text-small text-ink sm:grid-cols-2">
            {quote.includes.map((i) => (
              <li key={i} className="flex items-start gap-2">
                <Check aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={2.5} />
                {i}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        {back ? (
          <Button variant="ghost" onClick={() => goTo(back)} leadingIcon={<ArrowLeft aria-hidden className="h-4 w-4" />}>
            Back<span className="sr-only sm:not-sr-only">: {STEPS[stepIndex(back)].label}</span>
          </Button>
        ) : (
          <span />
        )}
        {forward && (
          <Button variant="outline" onClick={() => goTo(forward)} trailingIcon={<ArrowRight aria-hidden className="h-4 w-4" />}>
            Next: {STEPS[stepIndex(forward)].label}
          </Button>
        )}
      </div>

      {/* Fixed bottom bar on phones, a card in the column on desktop (ia.md §3). The review step has its own total and button. */}
      {step !== 'review' && (
        <PriceBar
          price={
            <>
              <PriceTag cents={quote.totalCents} size="lg" live pending={pending} />
              {scenes.length > 0 && (
                <p className="mt-1 text-micro text-ink-muted">
                  This scene. {scenes.length} more {scenes.length === 1 ? 'scene' : 'scenes'}: total on Review.
                </p>
              )}
            </>
          }
          caption={caption}
          action={
            <Button size="lg" onClick={() => void addToCart()} loading={adding} disabled={pending}>
              {scenes.length ? `Add ${lines.length} to cart` : 'Add to cart'}
            </Button>
          }
        />
      )}
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}

      <Sheet
        open={!!added}
        onClose={() => setAdded(null)}
        title="Added to your cart"
        footer={
          <div className="flex gap-3">
            {comingBackFromPhoto ? (
              <Button
                fullWidth
                onClick={() => {
                  if (session()) clearOrderReturn(session()!);
                  setReturn(null);
                  navigate(comingBackFromPhoto.path);
                }}
              >
                Back to {comingBackFromPhoto.title}
              </Button>
            ) : (
              <>
                <Button variant="secondary" fullWidth onClick={() => setAdded(null)}>
                  Keep browsing
                </Button>
                <Button fullWidth onClick={() => navigate(useCart.getState().cart?.supplyPrompts.some((p) => p.choice === null) ? '/cart' : '/checkout')}>
                  Checkout
                </Button>
              </>
            )}
          </div>
        }
      >
        <div className="flex items-center gap-4">
          <LineThumb src={design.previewUrl} size="sm" />
          <p className="flex-1 text-body">
            <CircleCheck aria-hidden className="mr-1.5 inline h-4 w-4 -translate-y-px text-success" />
            {added ? `${added.itemCount} ${added.itemCount === 1 ? 'item' : 'items'} in your cart, ${formatCents(added.totals.totalBeforeShippingCents)} before shipping.` : ''}
          </p>
        </div>
      </Sheet>
    </section>
  );
}

/**
 * Step 5: every line this builder adds, with its extras and the server's price breakdown, plus what is already in
 * the cart, the shared-supplies question (CFG-5) and the order total, all from POST /api/cart/preview.
 */
function ReviewStep({
  lines,
  waitingScenes,
  adding,
  onAdd,
}: {
  lines: ReturnType<typeof orderLines>;
  waitingScenes: number;
  adding: boolean;
  onAdd: (choices: Array<{ mediumId: string; choice: SupplyChoice }>) => void;
}) {
  const [preview, setPreview] = useState<CartDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, SupplyChoice>>({});
  const answers = Object.entries(choices).map(([mediumId, choice]) => ({ mediumId, choice }));
  const key = JSON.stringify([lines, answers]);

  useEffect(() => {
    if (lines.length === 0) return;
    let live = true;
    setError(null);
    commerceApi.previewCart(lines, answers).then(
      (p) => live && setPreview(p),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [key]);

  if (error) {
    return (
      <p role="alert" className="rounded-card bg-surface-2 p-5 text-small text-danger">
        {error}
      </p>
    );
  }
  if (!preview)
    return (
      <div aria-busy="true" className="space-y-3">
        <p className="text-small text-ink-muted">Pricing your order…</p>
        <Skeleton className="h-48 w-full" />
      </div>
    );

  const { adding: newLines, inCart } = splitPreview(preview);
  const prompts = preview.supplyPrompts;
  const allChoices = prompts.filter((p) => choices[p.mediumId]).map((p) => ({ mediumId: p.mediumId, choice: choices[p.mediumId] }));

  return (
    <div className="space-y-6">
      {waitingScenes > 0 && (
        <p className="rounded-field bg-surface-2 px-4 py-3 text-small text-warning">
          {waitingScenes === 1 ? 'One scene is' : `${waitingScenes} scenes are`} still loading its options and isn't included yet.
        </p>
      )}

      <Card as="section" tone="elevated" padding="none" aria-labelledby="review-adding" className="overflow-hidden">
        <div className="flex items-baseline justify-between gap-4 px-5 pb-4 pt-5 sm:px-6">
          <h4 id="review-adding" className="text-eyebrow uppercase text-ink">
            Adding now
          </h4>
          <span className="text-small text-ink-muted">
            {newLines.length} {newLines.length === 1 ? 'kit' : 'kits'}
          </span>
        </div>
        <ul className="mx-5 divide-y divide-line border-y border-dashed border-line-strong/40 sm:mx-6">
          {newLines.map((l) => (
            <li key={l.id}>
              <article aria-label={l.designTitle} className="flex gap-4 py-5">
                <LineThumb src={l.thumbnailUrl} size="sm" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-display text-[1.125rem] leading-snug text-ink">{l.designTitle}</p>
                      <p className="mt-0.5 text-small text-ink-muted">
                        {[prettySize(l.sizeLabel), l.mediumName, l.kitType === 'download' ? 'Download' : `${l.copies} ${l.copies === 1 ? 'copy' : 'copies'}`, l.kitType === 'full_kit' && l.supplySet ? `${l.supplySet} colours` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <PriceTag cents={l.lineTotalCents} size="md" />
                  </div>
                  <LineExtrasList line={l} />
                  {l.status !== 'ok' && l.statusMessage && <p className="text-small text-danger">{l.statusMessage}</p>}
                  <Disclosure summary="Price breakdown">
                    <Breakdown lines={l.breakdown} label={`Price breakdown, ${l.designTitle}`} />
                  </Disclosure>
                </div>
              </article>
            </li>
          ))}
        </ul>

        {prompts.map((p) => (
          <div key={p.mediumId} className="border-b border-accent/40 bg-accent-soft px-5 py-5 sm:px-6">
            <OptionGroup
              legend={`${p.kitCount} ${p.mediumName} kits in this order`}
              description={`Share one supply set and save ${formatCents(p.savingCents)}, or keep one set per kit.`}
              value={choices[p.mediumId] ?? p.choice}
              onChange={(v) => setChoices((c) => ({ ...c, [p.mediumId]: v as SupplyChoice }))}
              layout="row"
            >
              <OptionCard value="share" title="Share one set" description={`Save ${formatCents(p.savingCents)}`} />
              <OptionCard value="each" title="One set each" />
            </OptionGroup>
          </div>
        ))}

        <dl className="space-y-2 px-5 py-5 sm:px-6">
          <SummaryRow label="Cart subtotal">{formatCents(preview.totals.subtotalCents)}</SummaryRow>
          {preview.totals.discountCents > 0 && <SummaryRow label="Discount">{signedCents(-preview.totals.discountCents)}</SummaryRow>}
          {preview.totals.supplySavingCents > 0 && <SummaryRow label="Shared supplies">{signedCents(-preview.totals.supplySavingCents)}</SummaryRow>}
          <SummaryRow label="Shipping and tax" muted>
            At checkout
          </SummaryRow>
        </dl>
      </Card>

      {inCart.length > 0 && <InCartList lines={inCart} />}

      <PriceBar
        price={<PriceTag cents={preview.totals.totalBeforeShippingCents} size="lg" live />}
        caption="Cart total before shipping"
        action={
          <Button size="lg" loading={adding} disabled={preview.checkoutBlocked && newLines.some((l) => l.status !== 'ok' && l.status !== 'price_changed')} onClick={() => onAdd(allChoices)}>
            {newLines.length > 1 ? `Add ${newLines.length} to cart` : 'Add to cart'}
          </Button>
        }
      />
      {preview.blockers.length > 0 && (
        <ul className="space-y-1">
          {preview.blockers.map((b) => (
            <li key={b} className="text-small text-danger">
              {b}
            </li>
          ))}
        </ul>
      )}
      <p className="flex items-center gap-2 text-small text-ink-muted">
        <ShieldCheck aria-hidden className="h-4 w-4 shrink-0" />
        Prices are checked again at checkout.
      </p>
    </div>
  );
}
