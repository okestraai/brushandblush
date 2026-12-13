import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import type { CartDto, CartLine } from '@bb/contracts';
import { Badge, Button, Card, EmptyState, OptionCard, OptionGroup, PriceTag, QuantityStepper, formatCents } from '@bb/ui';
import { commerceApi, useCart, usePageTitle } from '../../lib/commerce';
import { HttpError } from '../../lib/http';

const KIT: Record<string, string> = { outline_only: 'Outline only', full_kit: 'Full kit', download: 'Download' };

/** Cart (CHK-1, CHK-5, CHK-8, CFG-5, CFG-7, EC-CART-01..07). Totals always come from the server. */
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

  if (!cart) return <div className="mx-auto max-w-3xl p-6 text-ink-muted">{error ?? 'Loading your cart…'}</div>;
  if (cart.lines.length === 0) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <EmptyState icon={<ShoppingBag aria-hidden />} title="Your cart is empty" description="Pick a design and we'll put the kit together." action={<Button onClick={() => navigate('/couples')}>Browse designs</Button>} />
      </div>
    );
  }

  const changed = cart.lines.some((l) => l.status === 'price_changed');
  const promo = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim()) void run(() => commerceApi.applyPromo(code.trim()));
  };

  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-6 lg:grid-cols-12">
      <section className="space-y-4 lg:col-span-7" aria-labelledby="cart-heading">
        <h1 id="cart-heading" className="font-display text-h1">
          Your cart
        </h1>
        {changed && (
          <Card tone="highlight" padding="md" role="status">
            <p className="text-body">Some prices changed since you added them.</p>
            <Button size="sm" className="mt-2" onClick={() => void run(commerceApi.acceptPrices)}>
              OK, use the new prices
            </Button>
          </Card>
        )}
        {cart.supplyPrompts.map((p) => (
          <Card key={p.mediumId} padding="md">
            <OptionGroup legend={`You have ${p.kitCount} ${p.mediumName} kits`} description={`Share one supply set and save ${formatCents(p.savingCents)}, or keep one set per kit.`} value={p.choice} onChange={(v) => void run(() => commerceApi.supplyChoice(p.mediumId, v))} layout="row">
              <OptionCard value="share" title="Share one set" description={`Save ${formatCents(p.savingCents)}`} />
              <OptionCard value="each" title="One set each" />
            </OptionGroup>
          </Card>
        ))}
        <ul className="space-y-3">
          {cart.lines.map((l) => (
            <li key={l.id}>
              <LineCard line={l} busy={busy} run={run} />
            </li>
          ))}
        </ul>
      </section>

      <aside className="lg:col-span-5" aria-labelledby="summary-heading">
        <Card padding="lg" className="space-y-4 lg:sticky lg:top-24">
          <h2 id="summary-heading" className="font-display text-h3">
            Summary
          </h2>
          <form onSubmit={promo} className="flex gap-2">
            <label htmlFor="promo" className="sr-only">
              Promo code
            </label>
            <input id="promo" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Promo code" className="min-h-tap flex-1 rounded-control border border-line-strong bg-surface px-4" />
            <Button type="submit" variant="secondary" disabled={busy}>
              Apply
            </Button>
          </form>
          {cart.promo && (
            <p role="status" className={cart.promo.status === 'invalid' ? 'text-small text-danger' : 'text-small text-success'}>
              {cart.promo.code}: {cart.promo.message}{' '}
              <button type="button" className="underline" onClick={() => void run(commerceApi.clearPromo)}>
                Remove
              </button>
            </p>
          )}
          <dl className="space-y-1 text-body">
            <Row label="Subtotal" cents={cart.totals.subtotalCents} />
            {cart.totals.discountCents > 0 && <Row label="Discount" cents={-cart.totals.discountCents} />}
            {cart.totals.supplySavingCents > 0 && <Row label="Shared supplies" cents={-cart.totals.supplySavingCents} />}
            <div className="flex justify-between text-small text-ink-muted">
              <dt>Shipping and tax</dt>
              <dd>At checkout</dd>
            </div>
          </dl>
          {cart.blockers.map((b) => (
            <p key={b} className="text-small text-danger">
              {b}
            </p>
          ))}
          <Button size="lg" fullWidth disabled={cart.checkoutBlocked || changed || busy} onClick={() => navigate('/checkout')}>
            Checkout · {formatCents(cart.totals.totalBeforeShippingCents)}
          </Button>
          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
        </Card>
      </aside>
    </div>
  );
}

function Row({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex justify-between">
      <dt>{label}</dt>
      <dd>{cents < 0 ? `−${formatCents(-cents)}` : formatCents(cents)}</dd>
    </div>
  );
}

function LineCard({ line, busy, run }: { line: CartLine; busy: boolean; run: (fn: () => Promise<CartDto>) => Promise<void> }) {
  const isPack = line.lineType === 'group_pack';
  const total = line.lineTotalCents + line.children.reduce((n, c) => n + c.lineTotalCents, 0);
  return (
    <Card padding="md" className="space-y-2">
      <div className="flex items-start justify-between gap-4">
        {line.thumbnailUrl && <img src={line.thumbnailUrl} alt="" className="h-20 w-16 shrink-0 rounded-control border border-line object-cover" />}
        <div className="flex-1">
          <p className="font-semibold">{isPack ? `Group pack for ${line.headCount}` : <Link to={`/designs/${line.designSlug}`}>{line.designTitle}</Link>}</p>
          <p className="text-small text-ink-muted">{[line.sizeLabel, line.mediumName, KIT[line.kitType], line.supplySet && line.kitType === 'full_kit' ? `${line.supplySet} colours` : null].filter(Boolean).join(' · ')}</p>
          {line.sharesSupplySet && <Badge tone="info">Shares a supply set</Badge>}
          {line.status !== 'ok' && line.statusMessage && <p className={line.status === 'price_changed' ? 'text-small text-warning' : 'text-small text-danger'}>{line.statusMessage}</p>}
        </div>
        <PriceTag cents={total} compareAtCents={line.previousLineTotalCents ?? undefined} size="md" />
      </div>
      {isPack && (
        <ul className="text-small text-ink-muted">
          {line.children.map((c) => (
            <li key={c.id}>
              {c.designTitle} × {c.copies}
            </li>
          ))}
        </ul>
      )}
      {line.alternatives && (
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
      <div className="flex items-center justify-between">
        {line.kitType !== 'download' && !isPack ? (
          <QuantityStepper label="Copies" size="sm" value={line.copies} min={1} max={30} disabled={busy} onChange={(copies) => void run(() => commerceApi.updateItem(line.id, { copies }))} />
        ) : (
          <span />
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => commerceApi.removeItem(line.id))}>
          Remove
        </Button>
      </div>
    </Card>
  );
}
