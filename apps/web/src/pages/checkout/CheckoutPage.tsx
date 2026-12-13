import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { POLICY_TEXT, type AddressInput, type CheckoutDestinationInput, type CheckoutQuoteResponse, type PriceChange, type ShippingMethodCode } from '@bb/contracts';
import { Button, Card, OptionCard, OptionGroup, PriceTag, Sheet, formatCents } from '@bb/ui';
import { commerceApi, useCart, usePageTitle } from '../../lib/commerce';
import { HttpError } from '../../lib/http';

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

  if (!quote) return <div className="mx-auto max-w-3xl p-6 text-ink-muted">{error ?? 'Loading checkout…'}</div>;
  const canPay = quote.ready && quote.paymentsEnabled && email.includes('@') && (!quote.requiresDownloadAck || ack) && !paying;

  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-6 pb-28 lg:grid-cols-12 lg:pb-6">
      <div className="space-y-6 lg:col-span-7">
        <h1 className="font-display text-h1">Checkout</h1>

        <Card padding="lg" as="section" aria-labelledby="contact-h" className="space-y-3">
          <h2 id="contact-h" className="font-display text-h3">
            Contact
          </h2>
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} hint="For your receipt and order updates." />
        </Card>

        {quote.needsShipping &&
          [...dests, ...(dests.length < 2 ? [emptyDest()] : [])].slice(0, quote.twoAddressEnabled ? 2 : 1).map((d, i) =>
            i < Math.max(1, quote.destinationsNeeded) ? (
              <Card key={i} padding="lg" as="section" aria-labelledby={`addr-h-${i}`} className="space-y-3">
                <h2 id={`addr-h-${i}`} className="font-display text-h3">
                  {i === 0 ? 'Shipping address' : 'Second address'}
                </h2>
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Full name" autoComplete={`section-${i} shipping name`} value={d.address.name} onChange={(v) => patchAddress(i, { name: v })} />
                  <Field label="Address" autoComplete={`section-${i} shipping address-line1`} value={d.address.line1} onChange={(v) => patchAddress(i, { line1: v })} />
                  <Field label="Apartment, suite (optional)" autoComplete={`section-${i} shipping address-line2`} value={d.address.line2 ?? ''} onChange={(v) => patchAddress(i, { line2: v })} />
                  <Field label="City" autoComplete={`section-${i} shipping address-level2`} value={d.address.city} onChange={(v) => patchAddress(i, { city: v })} />
                  <Field label="State" autoComplete={`section-${i} shipping address-level1`} value={d.address.region} onChange={(v) => patchAddress(i, { region: v })} />
                  <Field label="ZIP code" autoComplete={`section-${i} shipping postal-code`} value={d.address.postalCode} onChange={(v) => patchAddress(i, { postalCode: v })} />
                </div>
                <DestinationQuote quote={quote} index={i} state={d} onMethod={(m) => patch(i, { methodCode: m })} onAccept={() => patch(i, { acceptUnverified: true })} onUseSuggestion={(a) => patch(i, { address: a })} />
                {quote.giftingEnabled && (
                  <div className="space-y-2">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={d.gift} onChange={(e) => patch(i, { gift: e.target.checked })} /> This is a gift
                    </label>
                    {d.gift && (
                      <>
                        <label className="block text-small" htmlFor={`gift-${i}`}>
                          Message card (plain text, up to 250 characters)
                        </label>
                        <textarea id={`gift-${i}`} maxLength={250} value={d.giftMessage} onChange={(e) => patch(i, { giftMessage: e.target.value })} className="w-full rounded-card border border-line-strong bg-surface p-3" rows={3} />
                        <label className="flex items-center gap-2 text-small">
                          <input type="checkbox" checked={d.hidePrices} onChange={(e) => patch(i, { hidePrices: e.target.checked })} /> Leave prices off the packing slip
                        </label>
                      </>
                    )}
                  </div>
                )}
              </Card>
            ) : null,
          )}

        {quote.requiresDownloadAck && (
          <Card padding="lg" as="section" className="space-y-2">
            <h2 className="font-display text-h3">Your download</h2>
            <p className="text-small text-ink-muted">{POLICY_TEXT.licence}</p>
            <label className="flex items-start gap-2 text-body">
              <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} /> {POLICY_TEXT.downloadAck}
            </label>
          </Card>
        )}
        {quote.needsShipping && <p className="text-small text-ink-muted">{POLICY_TEXT.returns}</p>}
      </div>

      <aside className="lg:col-span-5">
        <Card padding="lg" className="space-y-3 lg:sticky lg:top-24">
          <h2 className="font-display text-h3">Order summary</h2>
          <ul className="space-y-1 text-small">
            {quote.cart.lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-2">
                <span>{l.lineType === 'group_pack' ? `Group pack for ${l.headCount}` : `${l.designTitle} · ${l.sizeLabel}${l.kitType === 'download' ? ' · Download' : ` × ${l.copies}`}`}</span>
                <span>{formatCents(l.lineTotalCents + l.children.reduce((n, c) => n + c.lineTotalCents, 0))}</span>
                {quote.twoAddressEnabled && l.kitType !== 'download' && (
                  <select aria-label={`Send ${l.designTitle} to`} value={l.destination} onChange={(e) => void moveLine(l.id, Number(e.target.value) as 0 | 1)} className="rounded-control border border-line-strong bg-surface px-2 text-small">
                    <option value={0}>Address 1</option>
                    <option value={1}>Address 2</option>
                  </select>
                )}
              </li>
            ))}
          </ul>
          <dl className="space-y-1 border-t border-line pt-3 text-body">
            <SumRow label="Subtotal" cents={quote.subtotalCents} />
            {quote.discountCents > 0 && <SumRow label="Discounts" cents={-quote.discountCents} />}
            {quote.needsShipping && <SumRow label="Shipping" cents={quote.shippingCents} pending={!quote.ready} />}
            <SumRow label="Tax" cents={quote.taxCents} pending={!quote.ready} />
            <SumRow label="Total" cents={quote.totalCents} strong />
          </dl>
          {quote.problems.map((p) => (
            <p key={p} className="text-small text-danger">
              {p}
            </p>
          ))}
          {!quote.paymentsEnabled && <p className="text-small text-danger">Checkout is paused for a moment. Please try again shortly.</p>}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg p-3 lg:static lg:border-0 lg:p-0">
            <Button size="lg" fullWidth disabled={!canPay} loading={paying} onClick={() => void pay()}>
              Pay {formatCents(quote.totalCents)}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
        </Card>
      </aside>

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
    </div>
  );
}

function DestinationQuote({ quote, index, state, onMethod, onAccept, onUseSuggestion }: { quote: CheckoutQuoteResponse; index: number; state: DestState; onMethod: (m: ShippingMethodCode) => void; onAccept: () => void; onUseSuggestion: (a: AddressInput) => void }) {
  const q = quote.destinations.find((d) => d.index === index);
  if (!q) return null;
  const check = q.addressCheck;
  return (
    <div className="space-y-3">
      {check.status === 'suggested' && check.suggestion && !state.acceptUnverified && (
        <Card tone="sunken" padding="sm" role="status">
          <p className="text-small">{check.message ?? 'Did you mean this address?'}</p>
          <p className="text-small font-semibold">{[check.suggestion.line1, check.suggestion.city, check.suggestion.region, check.suggestion.postalCode].join(', ')}</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => onUseSuggestion(check.suggestion!)}>
              Use this
            </Button>
            <Button size="sm" variant="ghost" onClick={onAccept}>
              Keep mine
            </Button>
          </div>
        </Card>
      )}
      {(check.status === 'invalid' || check.status === 'unsupported') && <p className="text-small text-danger">{check.message}</p>}
      {q.methods.length > 0 && (
        <OptionGroup legend="Shipping method" value={q.selectedMethod} onChange={(v) => onMethod(v as ShippingMethodCode)} layout="stack" variant="row" note={q.note ?? undefined}>
          {q.methods.map((m) => (
            <OptionCard key={m.code} value={m.code} title={m.label} description={`Arrives ${m.arrivesFrom} to ${m.arrivesBy}`} price={m.amountCents === 0 ? 'Free' : <PriceTag cents={m.amountCents} size="sm" />} disabled={!m.available} disabledReason={m.reason ?? undefined} />
          ))}
        </OptionGroup>
      )}
      {q.methods.length === 0 && q.note && <p className="text-small text-ink-muted">{q.note}</p>}
    </div>
  );
}

function SumRow({ label, cents, pending, strong }: { label: string; cents: number; pending?: boolean; strong?: boolean }) {
  return (
    <div className={strong ? 'flex justify-between border-t border-line pt-2 font-semibold' : 'flex justify-between'}>
      <dt>{label}</dt>
      <dd>{pending ? 'Add your address' : cents < 0 ? `−${formatCents(-cents)}` : formatCents(cents)}</dd>
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', autoComplete, hint }: { label: string; value: string; onChange: (v: string) => void; type?: string; autoComplete?: string; hint?: string }) {
  const id = `f-${label.replace(/\W+/g, '-').toLowerCase()}-${autoComplete?.split(' ')[0] ?? ''}`;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-small font-medium">
        {label}
      </label>
      <input id={id} type={type} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} className="min-h-tap w-full rounded-control border border-line-strong bg-surface px-4" />
      {hint && <p className="text-micro text-ink-muted">{hint}</p>}
    </div>
  );
}
