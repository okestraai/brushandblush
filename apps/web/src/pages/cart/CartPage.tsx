import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, Package, Paintbrush, PencilLine, PiggyBank, RefreshCw, ShieldCheck, Tag, Trash2, Truck } from 'lucide-react';
import { isParentLine, type CartDto, type CartLine, type QuoteResponse } from '@bb/contracts';
import { Badge, Button, Card, Container, EmptyState, OptionCard, OptionGroup, PriceTag, QuantityStepper, Skeleton, buttonClasses, formatCents } from '@bb/ui';
import { commerceApi, useCart, usePageTitle } from '../../lib/commerce';
import { HttpError } from '../../lib/http';
import { ExtrasEditor, type ExtrasValue } from '../configurator/ExtrasEditor';
import { Breakdown } from '../configurator/SelectionFields';
import { extrasSummary } from '../configurator/builderLogic';
import { Disclosure, IconDisc, LineExtrasList, LineThumb, SummaryRow, inputClasses, prettySize, signedCents } from '../configurator/builderUi';
import { cartLineTitle, cartLineTotal, parentLineSummary } from '../kits/kitLogic';

const KIT: Record<string, string> = { outline_only: 'Outline only', full_kit: 'Full kit', download: 'Download' };

/** Cart (CHK-1, CHK-5, CHK-8, CFG-4, CFG-5, CFG-7, EC-CART-01..07). Totals always come from the server; each line lists its extras and can edit them. */
export function CartPage() {
  usePageTitle('Your cart');
  const navigate = useNavigate();
  const { cart, set } = useCart();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');

  useEffect(() => {
    void commerceApi.cart().then(set, (e: Error) => setError(e.message));
  }, [set]);

  const run = async (fn: () => Promise<CartDto>) => {
    setBusy(true);
    setError(null);
    try {
      set(await fn());
    } catch (e) {
      setError(e instanceof HttpError && e.code === 'events_form_required' ? 'For more than 30 copies, tell us about your event.' : e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  if (!cart) {
    return (
      <Container size="content" className="py-10 lg:py-16">
        {error ? (
          <EmptyState tone="error" title="Your cart didn't load." description={`Your items are safe. Try again in a moment. (${error})`} action={<Button onClick={() => window.location.reload()}>Try again</Button>} />
        ) : (
          <div aria-busy="true" className="grid gap-10 lg:grid-cols-12">
            <p className="sr-only">Loading your cart…</p>
            <div aria-hidden className="space-y-8 lg:col-span-8">
              <Skeleton className="h-12 w-56" />
              {[0, 1].map((i) => (
                <div key={i} className="flex gap-5">
                  <Skeleton className="aspect-portrait w-24" />
                  <div className="flex-1 space-y-3">
                    <Skeleton shape="text" lines={3} />
                  </div>
                </div>
              ))}
            </div>
            <Skeleton className="h-80 w-full lg:col-span-4" />
          </div>
        )}
      </Container>
    );
  }
  if (cart.lines.length === 0) {
    return (
      <Container size="narrow" className="py-section">
        <EmptyState
          icon={<Paintbrush aria-hidden />}
          title="Nothing here yet."
          description="Start with a scene you'd both hang on the fridge."
          action={
            <Button onClick={() => navigate('/couples')} trailingIcon={<ArrowRight aria-hidden className="h-4 w-4" />}>
              Browse couples
            </Button>
          }
          secondaryAction={
            <Link to="/kids" className={buttonClasses({ variant: 'link' })}>
              Or kits for kids
            </Link>
          }
        />
      </Container>
    );
  }

  const changed = cart.lines.some((l) => l.status === 'price_changed');
  const promo = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim()) void run(() => commerceApi.applyPromo(code.trim()));
  };

  return (
    <Container size="content" className="pb-section-sm pt-8 lg:pt-14">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
        <h1 id="cart-heading" className="font-display text-h1 font-normal text-ink">
          Your cart
        </h1>
        <p className="pb-2 text-small text-ink-muted">
          {cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'}
        </p>
      </div>

      <div className="mt-8 grid gap-10 lg:mt-10 lg:grid-cols-12 lg:gap-14">
        <section className="space-y-6 lg:col-span-8" aria-labelledby="cart-heading">
          {changed && (
            <Card tone="highlight" padding="md" role="status" className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-body">
                <RefreshCw aria-hidden className="h-4 w-4 shrink-0" />
                Some prices changed since you added them.
              </p>
              <Button size="sm" onClick={() => void run(commerceApi.acceptPrices)}>
                OK, use the new prices
              </Button>
            </Card>
          )}
          {cart.supplyPrompts.map((p) => (
            <Card key={p.mediumId} tone="highlight" padding="lg" className="space-y-4">
              <div className="flex items-start gap-3">
                <IconDisc className="bg-surface text-ink">
                  <Package />
                </IconDisc>
                <div>
                  <p className="font-display text-h3 font-normal text-ink">One supply set or two?</p>
                  <p className="text-small text-ink-muted">Kits with the same medium can share. Nothing changes unless you choose.</p>
                </div>
              </div>
              <OptionGroup legend={`You have ${p.kitCount} ${p.mediumName} kits`} description={`Share one supply set and save ${formatCents(p.savingCents)}, or keep one set per kit.`} value={p.choice} onChange={(v) => void run(() => commerceApi.supplyChoice(p.mediumId, v))} layout="row">
                <OptionCard value="share" title="Share one set" description={`Save ${formatCents(p.savingCents)}`} />
                <OptionCard value="each" title="One set each" />
              </OptionGroup>
            </Card>
          ))}
          <ul className="divide-y divide-line">
            {cart.lines.map((l) => (
              <li key={l.id} className="py-7 first:pt-0 last:pb-0">
                <LineCard line={l} busy={busy} run={run} />
              </li>
            ))}
          </ul>
        </section>

        <aside className="lg:col-span-4" aria-labelledby="summary-heading">
          <div className="space-y-5 lg:sticky lg:top-28">
            <Card tone="elevated" padding="lg" className="space-y-5">
              <h2 id="summary-heading" className="font-display text-h3 font-normal">
                Order summary
              </h2>
              <dl className="space-y-2.5">
                <SummaryRow label="Subtotal">{formatCents(cart.totals.subtotalCents)}</SummaryRow>
                {cart.totals.discountCents > 0 && <SummaryRow label="Discount">{signedCents(-cart.totals.discountCents)}</SummaryRow>}
                {cart.totals.supplySavingCents > 0 && <SummaryRow label="Shared supplies">{signedCents(-cart.totals.supplySavingCents)}</SummaryRow>}
                <SummaryRow label="Shipping and tax" muted>
                  At checkout
                </SummaryRow>
              </dl>

              <form onSubmit={promo} className="space-y-2 border-t border-line pt-5">
                <label htmlFor="promo" className="flex items-center gap-2 text-small font-medium text-ink">
                  <Tag aria-hidden className="h-3.5 w-3.5 text-ink-muted" />
                  Promo code
                </label>
                <div className="flex gap-2">
                  <input id="promo" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" className={`${inputClasses} uppercase placeholder:normal-case`} placeholder="Enter code" />
                  <Button type="submit" variant="secondary" size="lg" disabled={busy}>
                    Apply
                  </Button>
                </div>
                {cart.promo && (
                  <p role="status" className={cart.promo.status === 'invalid' ? 'text-small font-medium text-danger' : 'text-small font-medium text-success'}>
                    {cart.promo.code}: {cart.promo.message}{' '}
                    <button type="button" className="font-normal text-ink underline underline-offset-4" onClick={() => void run(commerceApi.clearPromo)}>
                      Remove
                    </button>
                  </p>
                )}
              </form>

              <div className="flex items-end justify-between gap-4 border-t border-line pt-5">
                <div>
                  <p className="text-body font-medium text-ink">Total</p>
                  <p className="text-micro text-ink-muted">Before shipping and tax</p>
                </div>
                <PriceTag cents={cart.totals.totalBeforeShippingCents} size="lg" />
              </div>

              {cart.blockers.map((b) => (
                <p key={b} className="text-small text-danger">
                  {b}
                </p>
              ))}
              <Button size="lg" fullWidth disabled={cart.checkoutBlocked || changed || busy} onClick={() => navigate('/checkout')} leadingIcon={<Lock aria-hidden className="h-4 w-4" />}>
                Checkout · {formatCents(cart.totals.totalBeforeShippingCents)}
              </Button>
              {error && (
                <p role="alert" className="text-small text-danger">
                  {error}
                </p>
              )}
            </Card>
            <ul className="space-y-2.5 px-2 text-small text-ink-muted">
              <li className="flex items-center gap-2.5">
                <ShieldCheck aria-hidden className="h-4 w-4 shrink-0 text-ink" strokeWidth={1.75} />
                Secure payment. Prices are checked again at checkout.
              </li>
              <li className="flex items-center gap-2.5">
                <Truck aria-hidden className="h-4 w-4 shrink-0 text-ink" strokeWidth={1.75} />
                Printed to order. Arrival dates shown at checkout.
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </Container>
  );
}

function LineCard({ line, busy, run }: { line: CartLine; busy: boolean; run: (fn: () => Promise<CartDto>) => Promise<void> }) {
  // CFG-7 / BUN-1: kits and group packs are parent lines with their designs as children; one Remove for the whole thing.
  const isPack = isParentLine(line.lineType);
  const isKit = line.lineType === 'bundle';
  const [editing, setEditing] = useState(false);
  const extras = extrasSummary(line);
  const canEditExtras = !isPack && line.kitType !== 'download' && line.status !== 'retired';
  const total = cartLineTotal(line);
  const title = cartLineTitle(line);
  const kitHref = line.kit?.slug ? `/kits/${encodeURIComponent(line.kit.slug)}` : null;
  const dimmed = line.status === 'retired' || line.status === 'unavailable';
  const titleLinkClass = 'underline-offset-4 hover:underline focus-visible:rounded-[4px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';
  return (
    <article aria-label={title} className="flex gap-4 sm:gap-6">
      {isPack ? (
        <LineThumb src={line.thumbnailUrl ?? line.children[0]?.thumbnailUrl} size="lg" className={dimmed ? 'opacity-50' : undefined} />
      ) : (
        <Link to={`/designs/${line.designSlug}`} tabIndex={-1} aria-hidden className="shrink-0">
          <LineThumb src={line.thumbnailUrl} size="lg" className={dimmed ? 'opacity-50' : undefined} />
        </Link>
      )}
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-display text-h3 font-normal leading-snug text-ink">
              {isPack ? (
                kitHref ? (
                  <Link to={kitHref} className={titleLinkClass}>
                    {title}
                  </Link>
                ) : (
                  title
                )
              ) : (
                <Link to={`/designs/${line.designSlug}`} className={titleLinkClass}>
                  {line.designTitle}
                </Link>
              )}
            </p>
            <p className="mt-1 text-small text-ink-muted">
              {isPack
                ? parentLineSummary(line)
                : [prettySize(line.sizeLabel), line.mediumName, KIT[line.kitType], line.supplySet && line.kitType === 'full_kit' ? `${line.supplySet} colours` : null].filter(Boolean).join(' · ')}
            </p>
          </div>
          <PriceTag cents={total} compareAtCents={line.previousLineTotalCents ?? undefined} size="md" className="shrink-0" />
        </div>

        {(line.kitType === 'download' || line.sharesSupplySet || line.isCustom || isKit) && (
          <div className="flex flex-wrap gap-2">
            {isKit && <Badge tone="gold">{line.kit?.slug ? 'Curated kit' : 'Art bundle'}</Badge>}
            {line.kitType === 'download' && <Badge tone="neutral">Download</Badge>}
            {line.isCustom && <Badge tone="gold">Your photo</Badge>}
            {line.sharesSupplySet && <Badge tone="info">Shares a supply set</Badge>}
          </div>
        )}
        {(line.kitSavingCents ?? 0) > 0 && (
          <p className="flex items-center gap-2 text-small font-medium text-success">
            <PiggyBank aria-hidden className="h-4 w-4 shrink-0" />
            You save {formatCents(line.kitSavingCents ?? 0)} vs buying separately
          </p>
        )}
        {line.status !== 'ok' && line.statusMessage && <p className={line.status === 'price_changed' ? 'text-small font-medium text-warning' : 'text-small font-medium text-danger'}>{line.statusMessage}</p>}

        <LineExtrasList line={line} />

        {isPack && line.children.length > 0 && (
          <ul aria-label={`Designs in ${title}`} className="space-y-2">
            {line.children.map((c) => (
              <li key={c.id} className="flex items-center gap-3 text-small">
                <LineThumb src={c.thumbnailUrl} size="sm" className="!w-10" />
                <Link to={`/designs/${c.designSlug}`} className={`min-w-0 flex-1 text-ink ${titleLinkClass}`}>
                  {c.designTitle}
                </Link>
                {c.kitType !== 'download' && (c.copies > 1 || !isKit) && <span className="tabular-nums text-ink-muted">× {c.copies}</span>}
              </li>
            ))}
          </ul>
        )}

        {!isPack && line.alternatives && (
          <div className="flex flex-wrap gap-2">
            {line.alternatives.supplySets.map((s) => (
              <Button key={s} size="sm" variant="secondary" onClick={() => void run(() => commerceApi.updateItem(line.id, { supplySet: s }))}>
                Switch to {s} colours
              </Button>
            ))}
            {line.alternatives.outlineOnly && (
              <Button size="sm" variant="secondary" onClick={() => void run(() => commerceApi.updateItem(line.id, { kitType: 'outline_only' }))}>
                Switch to Outline only
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-1">
          {line.kitType !== 'download' && !isPack ? (
            <QuantityStepper label="Copies" size="sm" value={line.copies} min={1} max={30} disabled={busy} onChange={(copies) => void run(() => commerceApi.updateItem(line.id, { copies }))} />
          ) : (
            <span />
          )}
          <div className="flex items-center gap-1">
            {canEditExtras && (
              <Button size="sm" variant="ghost" aria-expanded={editing} aria-controls={`extras-${line.id}`} onClick={() => setEditing((e) => !e)} leadingIcon={<PencilLine aria-hidden className="h-4 w-4" />}>
                {editing ? 'Done' : extras ? 'Edit extras' : 'Add extras'}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => commerceApi.removeItem(line.id))} leadingIcon={<Trash2 aria-hidden className="h-4 w-4" />} className="text-ink-muted hover:text-danger">
              {isKit ? 'Remove kit' : isPack ? 'Remove pack' : 'Remove'}<span className="sr-only"> {title}</span>
            </Button>
          </div>
        </div>

        {line.breakdown.length > 0 && (
          <Disclosure summary="Price breakdown">
            <div className="max-w-sm">
              <Breakdown lines={line.breakdown} label={`Price breakdown, ${title}`} />
            </div>
          </Disclosure>
        )}

        {editing && canEditExtras && (
          <div id={`extras-${line.id}`} className="rounded-card bg-surface-2 p-4 sm:p-6">
            <LineExtras line={line} busy={busy} run={run} />
          </div>
        )}
      </div>
    </article>
  );
}

/**
 * "Edit extras" on a cart line: the line's options come from a fresh server quote (matching frame only, kids-safe,
 * stock); every change is saved with PATCH /api/cart/items/:id and the line re-priced by the server.
 */
function LineExtras({ line, busy, run }: { line: CartLine; busy: boolean; run: (fn: () => Promise<CartDto>) => Promise<void> }) {
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify([line.sizeId, line.mediumId, line.kitType, line.supplySet, line.copies, line.addOns.map((a) => [a.id, a.qty]), line.extraSupplySets]);
  useEffect(() => {
    let live = true;
    commerceApi
      .quote(line.designId, {
        sizeId: line.sizeId,
        mediumId: line.mediumId,
        kitType: line.kitType,
        supplySet: line.supplySet,
        copies: line.copies,
        addOns: line.addOns.map((a) => ({ id: a.id, qty: a.qty })),
        extraSupplySets: line.extraSupplySets,
      })
      .then(
        (q) => live && setQuote(q),
        (e: Error) => live && setError(e.message),
      );
    return () => {
      live = false;
    };
  }, [line.designId, key]);
  if (error) return <p role="alert" className="text-small text-danger">{error}</p>;
  if (!quote) return <p aria-busy="true" className="text-small text-ink-muted">Loading extras…</p>;
  const save = (v: ExtrasValue) => void run(() => commerceApi.updateItem(line.id, { addOns: v.addOns, extraSupplySets: line.kitType === 'full_kit' ? v.extraSupplySets : undefined }));
  return <ExtrasEditor quote={quote} disabled={busy} idPrefix={`line-${line.id}`} onChange={save} onSupplySet={(n) => void run(() => commerceApi.updateItem(line.id, { supplySet: n }))} />;
}
