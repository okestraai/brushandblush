import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, Gift, Lock, MapPin, ShieldCheck } from 'lucide-react';
import { POLICY_TEXT, isParentLine, type AddressInput, type CheckoutDestinationInput, type CheckoutQuoteResponse, type PriceChange, type ShippingMethodCode } from '@bb/contracts';
import { Button, Card, Container, OptionCard, OptionGroup, PriceTag, Sheet, Skeleton, Stepper, cn, formatCents } from '@bb/ui';
import { commerceApi, useCart, usePageTitle } from '../../lib/commerce';
import { HttpError } from '../../lib/http';
import { LineExtrasList, LineThumb, SummaryRow, inputClasses, prettySize, signedCents } from '../configurator/builderUi';
import { cartLineTitle, cartLineTotal, parentLineSummary } from '../kits/kitLogic';

const EMPTY: AddressInput = { name: '', line1: '', line2: '', city: '', region: '', postalCode: '', country: 'US' };

interface DestState {
  address: AddressInput;
  methodCode: ShippingMethodCode | null;
  gift: boolean;
  giftMessage: string;
  hidePrices: boolean;
  acceptUnverified: boolean;
}
const emptyDest = (): DestState => ({ address: { ...EMPTY }, methodCode: null, gift: false, giftMessage: '', hidePrices: true, acceptUnverified: false });
const complete = (a: AddressInput) => !!(a.name && a.line1 && a.city && a.region && a.postalCode);

const checkboxClasses = 'mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded-[5px] border-line-strong accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2';

/** A numbered form section in a card (Fraunces step number, display heading). */
function FormSection({ n, id, title, description, children }: { n: number; id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card as="section" padding="none" aria-labelledby={id} className="p-5 sm:p-7">
      <div className="flex items-start gap-4">
        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-accent font-display text-[1.0625rem] text-ink">
          {n}
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 id={id} className="font-display text-h3 font-normal text-ink">
            {title}
          </h2>
          {description && <p className="mt-1 text-small text-ink-muted">{description}</p>}
        </div>
      </div>
      <div className="mt-6 space-y-5 sm:pl-[3.25rem]">{children}</div>
    </Card>
  );
}

/**
 * Single-page stepped checkout (purchase.md §2 step 7, checkout wireframe): contact, address(es), shipping
 * method, gift options, licence text and download acknowledgement, then Pay. Tax and shipping come from the
 * server before Pay is enabled (CHK-4); a changed total opens the "Something changed" sheet (CHK-8).
 * Two addresses (CFG-8) and gifting (CHK-10) follow flows/gifting-and-two-addresses.md.
 */
export function CheckoutPage() {
  usePageTitle('Checkout');
  const navigate = useNavigate();
  const setCart = useCart((s) => s.set);
  const [email, setEmail] = useState('');
  const [dests, setDests] = useState<DestState[]>([emptyDest()]);
  const [ack, setAck] = useState(false);
  const [quote, setQuote] = useState<CheckoutQuoteResponse | null>(null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changes, setChanges] = useState<PriceChange[] | null>(null);
  const [tick, setTick] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const timer = useRef<number>();

  const body = useMemo(() => {
    const needs = quote ? quote.destinationsNeeded : 1;
    const destinations: CheckoutDestinationInput[] = dests
      .slice(0, Math.max(needs, 0))
      .filter((d) => complete(d.address))
      .map((d) => ({ address: { ...d.address, line2: d.address.line2 || undefined }, methodCode: d.methodCode ?? undefined, gift: d.gift ? { message: d.giftMessage, hidePrices: d.hidePrices } : null, acceptUnverifiedAddress: d.acceptUnverified }));
    return { email: email.includes('@') ? email : undefined, destinations };
  }, [email, dests, quote]);

  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      commerceApi.checkoutQuote(body).then(
        (q) => {
          setQuote(q);
          setCart(q.cart);
          if (q.cart.lines.length === 0) navigate('/cart', { replace: true });
        },
        (e: Error) => setError(e.message),
      );
    }, 350);
    return () => window.clearTimeout(timer.current);
  }, [JSON.stringify(body), tick]);

  /** CFG-8: move a shipped line to the other address. */
  const moveLine = async (lineId: string, destination: 0 | 1) => {
    setCart(await commerceApi.updateItem(lineId, { destination }));
    setTick((n) => n + 1);
  };

  const grow = (ds: DestState[], i: number) => (ds.length > i ? ds : [...ds, ...Array.from({ length: i + 1 - ds.length }, emptyDest)]);
  const patch = (i: number, p: Partial<DestState>) => setDests((ds) => grow(ds, i).map((d, j) => (j === i ? { ...d, ...p } : d)));
  const patchAddress = (i: number, p: Partial<AddressInput>) => setDests((ds) => grow(ds, i).map((d, j) => (j === i ? { ...d, address: { ...d.address, ...p }, acceptUnverified: false } : d)));

  const pay = async () => {
    if (!quote) return;
    setPaying(true);
    setError(null);
    try {
      const res = await commerceApi.createCheckout({ email, destinations: body.destinations, expectedTotalCents: quote.totalCents, acceptDownloadTerms: ack });
      window.location.assign(res.redirectUrl);
    } catch (e) {
      setPaying(false);
      if (e instanceof HttpError && e.code === 'price_changed') {
        const d = e.details as { changes?: PriceChange[] } | undefined;
        setChanges(d?.changes ?? []);
        setQuote(await commerceApi.checkoutQuote(body));
      } else setError(e instanceof Error ? e.message : 'Something went wrong');
    }
  };

  if (!quote) {
    return (
      <Container size="content" className="py-10 lg:py-16">
        {error ? (
          <p role="alert" className="rounded-card bg-surface-2 p-6 text-danger">
            {error}
          </p>
        ) : (
          <div aria-busy="true" className="grid gap-10 lg:grid-cols-12">
            <p className="sr-only">Loading checkout…</p>
            <div aria-hidden className="space-y-6 lg:col-span-7">
              <Skeleton className="h-12 w-48" />
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-80 w-full" />
            </div>
            <Skeleton className="h-96 w-full lg:col-span-5" />
          </div>
        )}
      </Container>
    );
  }
  const canPay = quote.ready && quote.paymentsEnabled && email.includes('@') && (!quote.requiresDownloadAck || ack) && !paying;
  const payHint = !email.includes('@')
    ? 'Add your email to continue.'
    : !quote.ready
      ? quote.needsShipping
        ? 'Add your shipping address to see shipping and tax.'
        : 'Calculating tax…'
      : quote.requiresDownloadAck && !ack
        ? 'Tick the download terms to continue.'
        : null;
  let section = 1;

  return (
    <Container size="content" className="pb-32 pt-8 lg:pb-section-sm lg:pt-12">
      <div className="flex flex-col gap-6 border-b border-line pb-6 md:flex-row md:items-end md:justify-between">
        <h1 className="font-display text-h1 font-normal text-ink">Checkout</h1>
        <Stepper steps={['Cart', 'Details', 'Payment']} current={1} label="Checkout progress" className="md:w-auto" />
      </div>

      <div className="mt-8 grid gap-8 lg:mt-10 lg:grid-cols-12 lg:gap-14">
        <div className="space-y-5 lg:col-span-7">
          <FormSection n={section++} id="contact-h" title="Contact">
            <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} hint="For your receipt and order updates." />
          </FormSection>

          {quote.needsShipping &&
            [...dests, ...(dests.length < 2 ? [emptyDest()] : [])].slice(0, quote.twoAddressEnabled ? 2 : 1).map((d, i) =>
              i < Math.max(1, quote.destinationsNeeded) ? (
                <FormSection key={i} n={section++} id={`addr-h-${i}`} title={i === 0 ? 'Shipping address' : 'Second address'} description={i === 0 ? 'US addresses only for now.' : 'For the items you send here.'}>
                  <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
                    <div className="col-span-2 md:col-span-6">
                      <Field label="Full name" autoComplete={`section-${i} shipping name`} value={d.address.name} onChange={(v) => patchAddress(i, { name: v })} />
                    </div>
                    <div className="col-span-2 md:col-span-6">
                      <Field label="Address" autoComplete={`section-${i} shipping address-line1`} value={d.address.line1} onChange={(v) => patchAddress(i, { line1: v })} />
                    </div>
                    <div className="col-span-2 md:col-span-6">
                      <Field label="Apartment, suite (optional)" autoComplete={`section-${i} shipping address-line2`} value={d.address.line2 ?? ''} onChange={(v) => patchAddress(i, { line2: v })} />
                    </div>
                    <div className="col-span-2 md:col-span-2">
                      <Field label="City" autoComplete={`section-${i} shipping address-level2`} value={d.address.city} onChange={(v) => patchAddress(i, { city: v })} />
                    </div>
                    <div className="col-span-1 md:col-span-2">
                      <Field label="State" autoComplete={`section-${i} shipping address-level1`} value={d.address.region} onChange={(v) => patchAddress(i, { region: v })} />
                    </div>
                    <div className="col-span-1 md:col-span-2">
                      <Field label="ZIP code" autoComplete={`section-${i} shipping postal-code`} value={d.address.postalCode} onChange={(v) => patchAddress(i, { postalCode: v })} />
                    </div>
                  </div>
                  <DestinationQuote quote={quote} index={i} state={d} onMethod={(m) => patch(i, { methodCode: m })} onAccept={() => patch(i, { acceptUnverified: true })} onUseSuggestion={(a) => patch(i, { address: a })} />
                  {quote.giftingEnabled && (
                    <div className={cn('rounded-field border p-4 transition-colors duration-base', d.gift ? 'border-accent/60 bg-accent-soft' : 'border-line')}>
                      <label className="flex cursor-pointer items-start gap-3">
                        <input type="checkbox" className={checkboxClasses} checked={d.gift} onChange={(e) => patch(i, { gift: e.target.checked })} />
                        <span>
                          <span className="flex items-center gap-2 font-medium text-ink">
                            <Gift aria-hidden className="h-4 w-4 text-primary" />
                            This is a gift
                          </span>
                          <span className="block text-small text-ink-muted">Add a message card and leave prices off.</span>
                        </span>
                      </label>
                      {d.gift && (
                        <div className="mt-4 space-y-3 sm:pl-8">
                          <label className="block text-small font-medium text-ink" htmlFor={`gift-${i}`}>
                            Message card (plain text, up to 250 characters)
                          </label>
                          <textarea id={`gift-${i}`} maxLength={250} value={d.giftMessage} onChange={(e) => patch(i, { giftMessage: e.target.value })} className={`${inputClasses} py-3`} rows={3} />
                          <p className="text-right text-micro text-ink-muted" aria-hidden>
                            {d.giftMessage.length}/250
                          </p>
                          <label className="flex cursor-pointer items-start gap-3 text-small text-ink">
                            <input type="checkbox" className={checkboxClasses} checked={d.hidePrices} onChange={(e) => patch(i, { hidePrices: e.target.checked })} /> Leave prices off the packing slip
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                </FormSection>
              ) : null,
            )}

          {quote.requiresDownloadAck && (
            <FormSection n={section++} id="download-h" title="Your download" description={POLICY_TEXT.licence}>
              <label className="flex cursor-pointer items-start gap-3 rounded-field border border-line p-4 text-body text-ink">
                <input type="checkbox" className={checkboxClasses} checked={ack} onChange={(e) => setAck(e.target.checked)} /> {POLICY_TEXT.downloadAck}
              </label>
            </FormSection>
          )}

          <FormSection n={section++} id="payment-h" title="Payment" description="You'll enter your card on our payment partner's secure page after this step.">
            <p className="flex items-start gap-2 text-small text-ink-muted">
              <Lock aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0" />
              Card details never touch our servers.
            </p>
            {quote.needsShipping && <p className="text-small text-ink-muted">{POLICY_TEXT.returns}</p>}
          </FormSection>
        </div>

        <aside aria-labelledby="summary-h" className="order-first lg:order-last lg:col-span-5">
          <Card tone="elevated" padding="none" className="lg:sticky lg:top-28">
            <button
              type="button"
              className="flex min-h-tap w-full items-center justify-between gap-3 px-5 py-4 text-left lg:hidden"
              aria-expanded={summaryOpen}
              aria-controls="checkout-summary"
              onClick={() => setSummaryOpen((o) => !o)}
            >
              <span className="flex items-center gap-2 text-body font-medium text-ink">
                {summaryOpen ? 'Hide order summary' : 'Show order summary'}
                <ChevronDown aria-hidden className={cn('h-4 w-4 transition-transform duration-base', summaryOpen && 'rotate-180')} />
              </span>
              <PriceTag cents={quote.totalCents} size="md" />
            </button>
            <div id="checkout-summary" className={cn('border-t border-line px-5 pb-5 pt-5 sm:px-7 lg:block lg:border-0 lg:pt-7', !summaryOpen && 'hidden')}>
              <h2 id="summary-h" className="font-display text-h3 font-normal">
                Order summary
              </h2>
              <ul className="mt-5 divide-y divide-line">
                {quote.cart.lines.map((l) => (
                  <li key={l.id} className="flex gap-4 py-4 first:pt-0">
                    <LineThumb src={l.thumbnailUrl ?? l.children[0]?.thumbnailUrl} size="sm" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 text-small font-medium text-ink">{cartLineTitle(l)}</p>
                        <span className="text-small tabular-nums text-ink">{formatCents(cartLineTotal(l))}</span>
                      </div>
                      <p className="text-micro text-ink-muted">{isParentLine(l.lineType) ? parentLineSummary(l) : `${prettySize(l.sizeLabel)}${l.kitType === 'download' ? ' · Download' : ` × ${l.copies}`}`}</p>
                      {(l.kitSavingCents ?? 0) > 0 && <p className="text-micro font-medium text-success">Kit saving {formatCents(l.kitSavingCents ?? 0)}</p>}
                      <LineExtrasList line={l} className="text-micro" />
                      {quote.twoAddressEnabled && l.kitType !== 'download' && (
                        <label className="flex items-center gap-2 text-micro text-ink-muted">
                          <MapPin aria-hidden className="h-3.5 w-3.5" />
                          <select aria-label={`Send ${cartLineTitle(l)} to`} value={l.destination} onChange={(e) => void moveLine(l.id, Number(e.target.value) as 0 | 1)} className="min-h-[32px] rounded-[8px] border border-line-strong bg-surface px-2 text-small text-ink">
                            <option value={0}>Address 1</option>
                            <option value={1}>Address 2</option>
                          </select>
                        </label>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <dl className="mt-2 space-y-2.5 border-t border-line pt-5">
                <SumRow label="Subtotal" cents={quote.subtotalCents} />
                {quote.discountCents > 0 && <SumRow label="Discounts" cents={-quote.discountCents} />}
                {quote.needsShipping && <SumRow label="Shipping" cents={quote.shippingCents} pending={!quote.ready} free />}
                <SumRow label="Tax" cents={quote.taxCents} pending={!quote.ready} />
                <div className="flex items-end justify-between gap-4 border-t border-line pt-4">
                  <dt className="text-body font-medium text-ink">Total</dt>
                  <dd>
                    <PriceTag cents={quote.totalCents} size="lg" />
                  </dd>
                </div>
              </dl>
            </div>
            <div className="space-y-3 px-5 sm:px-7 lg:pb-7">
              {quote.problems.map((p) => (
                <p key={p} className="pb-2 text-small text-danger lg:pb-0">
                  {p}
                </p>
              ))}
              {!quote.paymentsEnabled && <p className="text-small text-danger">Checkout is paused for a moment. Please try again shortly.</p>}
              <div className="fixed inset-x-0 bottom-0 z-sticky border-t border-line bg-surface/95 px-gutter py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
                <Button size="lg" fullWidth disabled={!canPay} loading={paying} onClick={() => void pay()} leadingIcon={<Lock aria-hidden className="h-4 w-4" />}>
                  Pay {formatCents(quote.totalCents)}
                </Button>
                {payHint && quote.paymentsEnabled && <p className="mt-2 text-center text-micro text-ink-muted">{payHint}</p>}
              </div>
              {error && (
                <p role="alert" className="text-small text-danger">
                  {error}
                </p>
              )}
              <p className="hidden items-center justify-center gap-2 text-micro text-ink-muted lg:flex">
                <ShieldCheck aria-hidden className="h-3.5 w-3.5" />
                Secure checkout. Totals are confirmed before you pay.
              </p>
            </div>
          </Card>
        </aside>
      </div>

      <Sheet
        open={changes !== null}
        onClose={() => setChanges(null)}
        title="Something changed"
        description="Prices changed since you started checking out. Here's the new total."
        footer={
          <Button fullWidth onClick={() => setChanges(null)}>
            OK, continue with {formatCents(quote.totalCents)}
          </Button>
        }
      >
        <ul className="space-y-1 text-body">
          {(changes ?? []).map((c) => (
            <li key={c.lineId}>{c.message}</li>
          ))}
        </ul>
      </Sheet>
    </Container>
  );
}

function DestinationQuote({ quote, index, state, onMethod, onAccept, onUseSuggestion }: { quote: CheckoutQuoteResponse; index: number; state: DestState; onMethod: (m: ShippingMethodCode) => void; onAccept: () => void; onUseSuggestion: (a: AddressInput) => void }) {
  const q = quote.destinations.find((d) => d.index === index);
  if (!q) return null;
  const check = q.addressCheck;
  return (
    <div className="space-y-5">
      {check.status === 'suggested' && check.suggestion && !state.acceptUnverified && (
        <div role="status" className="rounded-field border-l-2 border-accent bg-accent-soft p-4">
          <p className="text-small text-ink">{check.message ?? 'Did you mean this address?'}</p>
          <p className="mt-1 text-small font-semibold text-ink">{[check.suggestion.line1, check.suggestion.city, check.suggestion.region, check.suggestion.postalCode].join(', ')}</p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => onUseSuggestion(check.suggestion!)}>
              Use this
            </Button>
            <Button size="sm" variant="ghost" onClick={onAccept}>
              Keep mine
            </Button>
          </div>
        </div>
      )}
      {(check.status === 'invalid' || check.status === 'unsupported') && <p className="text-small font-medium text-danger">{check.message}</p>}
      {q.methods.length > 0 && (
        <OptionGroup legend="Shipping method" value={q.selectedMethod} onChange={(v) => onMethod(v as ShippingMethodCode)} layout="stack" variant="row" note={q.note ?? undefined}>
          {q.methods.map((m) => (
            <OptionCard key={m.code} value={m.code} title={m.label} description={`Arrives ${arrival(m.arrivesFrom)} to ${arrival(m.arrivesBy)}`} price={m.amountCents === 0 ? 'Free' : <PriceTag cents={m.amountCents} size="sm" />} disabled={!m.available} disabledReason={m.reason ?? undefined} />
          ))}
        </OptionGroup>
      )}
      {q.methods.length === 0 && q.note && <p className="text-small text-ink-muted">{q.note}</p>}
    </div>
  );
}

/** "2026-12-18" -> "Fri, Dec 18" (display only; anything else is shown as sent). */
function arrival(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return v;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function SumRow({ label, cents, pending, free }: { label: string; cents: number; pending?: boolean; free?: boolean }) {
  return (
    <SummaryRow label={label} muted={pending}>
      {pending ? 'Add your address' : free && cents === 0 ? 'Free' : signedCents(cents)}
    </SummaryRow>
  );
}

function Field({ label, value, onChange, type = 'text', autoComplete, hint }: { label: string; value: string; onChange: (v: string) => void; type?: string; autoComplete?: string; hint?: string }) {
  const id = `f-${label.replace(/\W+/g, '-').toLowerCase()}-${autoComplete?.split(' ')[0] ?? ''}`;
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-small font-medium text-ink">
        {label}
      </label>
      <input id={id} type={type} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hintId} className={inputClasses} />
      {hint && (
        <p id={hintId} className="text-small text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
