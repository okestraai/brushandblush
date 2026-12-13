import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ConfigField, KitType, QuoteRequest, QuoteResponse } from '@bb/contracts';
import { Button, OptionCard, OptionGroup, PriceTag, QuantityStepper, Sheet, formatCents } from '@bb/ui';
import type { ConfiguratorSlotProps } from '../design/slots';
import { commerceApi, useCart } from '../../lib/commerce';
import { HttpError } from '../../lib/http';

/**
 * Design-page configurator (purchase.md §3, design wireframe). Every price, rule and reason comes from the quote
 * endpoint (CFG-1..7, DIG-1): the field just touched wins and the server moves anything else to its nearest valid
 * value, reported in `adjustments`. Copies replace formats (DECISIONS): default 2 on Couples designs, 1 elsewhere.
 */
export function Configurator({ design }: ConfiguratorSlotProps) {
  const navigate = useNavigate();
  const setCart = useCart((s) => s.set);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [blockedNote, setBlockedNote] = useState<string | null>(null);
  const seq = useRef(0);

  const ask = useCallback(
    async (patch: QuoteRequest, touched?: ConfigField) => {
      const mine = ++seq.current;
      setPending(true);
      setError(null);
      try {
        const base: QuoteRequest = quote
          ? { sizeId: quote.selection.sizeId, mediumId: quote.selection.mediumId, kitType: quote.selection.kitType, supplySet: quote.selection.supplySet, copies: quote.selection.copies, addOnIds: quote.selection.addOnIds }
          : {};
        const q = await commerceApi.quote(design.id, { ...base, ...patch, touched });
        if (mine === seq.current) setQuote(q);
      } catch (e) {
        if (mine === seq.current) setError(e instanceof Error ? e.message : 'Something went wrong');
      } finally {
        if (mine === seq.current) setPending(false);
      }
    },
    [design.id, quote],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl: QuoteRequest = {};
    if (params.get('size')) fromUrl.sizeId = params.get('size')!;
    if (params.get('medium')) fromUrl.mediumId = params.get('medium')!;
    if (params.get('kit')) fromUrl.kitType = params.get('kit') as KitType;
    if (params.get('copies')) fromUrl.copies = Math.max(1, Number(params.get('copies')) || 1);
    void ask(fromUrl);
  }, [design.id]);

  if (!quote) {
    return (
      <div aria-busy="true" className="rounded-card bg-surface-2 p-6 text-ink-muted">
        {error ? <p role="alert">We couldn't load prices. {error}</p> : 'Loading options…'}
      </div>
    );
  }

  const sel = quote.selection;
  const isDownload = sel.kitType === 'download';

  const add = async () => {
    setAdding(true);
    setError(null);
    try {
      const cart = await commerceApi.addItem({ ...sel, designId: design.id, destination: 0 });
      setCart(cart);
      setAdded(true);
    } catch (e) {
      if (e instanceof HttpError && e.code === 'events_form_required') navigate(`/groups/events?design=${encodeURIComponent(design.id)}&people=${sel.copies}`);
      else setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setAdding(false);
    }
  };

  const reasonNote = (value: string, options: QuoteResponse['options']['size']) => {
    const o = options.find((x) => x.value === value);
    if (o?.reason) setBlockedNote(o.reason);
  };

  return (
    <section aria-labelledby="configure-heading" className="space-y-6">
      <h2 id="configure-heading" className="sr-only">
        Choose your kit
      </h2>

      <OptionGroup legend="Delivery" value={sel.kitType} onChange={(v) => void ask({ kitType: v as KitType }, 'kitType')} layout="grid" columns={3}>
        {quote.options.kitType.map((o) => (
          <OptionCard
            key={o.value}
            value={o.value}
            title={o.label}
            description={o.meta ?? undefined}
            price={o.priceCents !== null ? <PriceTag cents={o.priceCents} size="sm" /> : undefined}
            disabled={!o.allowed}
            disabledReason={o.reason ?? undefined}
            onDisabledClick={() => reasonNote(o.value, quote.options.kitType)}
          />
        ))}
      </OptionGroup>

      <OptionGroup legend="Size" value={sel.sizeId} onChange={(v) => void ask({ sizeId: v }, 'size')} layout="grid" columns={4} note={quote.sizeHint ?? undefined}>
        {quote.options.size.map((o) => (
          <OptionCard key={o.value} value={o.value} title={o.label} disabled={!o.allowed} disabledReason={o.reason ?? undefined} onDisabledClick={() => reasonNote(o.value, quote.options.size)} />
        ))}
      </OptionGroup>

      <OptionGroup
        legend={isDownload ? 'What will you colour with?' : 'Medium'}
        description={isDownload ? 'We add matching paper advice to the print guide.' : undefined}
        value={sel.mediumId}
        onChange={(v) => void ask({ mediumId: v }, 'medium')}
        layout="stack"
        variant="row"
        note={quote.surface.line || undefined}
      >
        {quote.options.medium.map((o) => (
          <OptionCard key={o.value} value={o.value} title={o.label} meta={isDownload ? undefined : (o.meta ?? undefined)} disabled={!o.allowed} disabledReason={o.reason ?? undefined} onDisabledClick={() => reasonNote(o.value, quote.options.medium)} />
        ))}
      </OptionGroup>

      {!isDownload && (
        <QuantityStepper
          label="Copies"
          value={sel.copies}
          min={1}
          max={quote.maxCopies}
          onChange={(copies) => void ask({ copies }, 'copies')}
          maxReason={
            <>
              More than {quote.maxCopies}? <Link to={`/groups/events?design=${encodeURIComponent(design.id)}`}>Tell us about your event</Link>.
            </>
          }
          onExceedMax={(n) => navigate(`/groups/events?design=${encodeURIComponent(design.id)}&people=${n}`)}
          hint={
            <>
              First copy {formatCents(quote.firstCopyCents)}, each extra {formatCents(quote.additionalCopyCents)}.
              {quote.volumeTier ? ` ${quote.volumeTier.pct}% off prints applied.` : quote.nextTier ? ` ${quote.nextTier.pct}% off prints from ${quote.nextTier.from} copies.` : ''}
              {sel.kitType === 'full_kit' && quote.supplySetCount > 0 ? ` ${quote.supplySetCount} supply ${quote.supplySetCount === 1 ? 'set' : 'sets'} included.` : ''}
            </>
          }
        />
      )}

      {sel.kitType === 'full_kit' && quote.options.supplySet.length > 1 && (
        <OptionGroup legend="Supply set" value={sel.supplySet === null ? null : String(sel.supplySet)} onChange={(v) => void ask({ supplySet: Number(v) as 12 | 24 }, 'supplySet')} layout="row">
          {quote.options.supplySet.map((o) => (
            <OptionCard key={o.value} value={o.value} title={o.label} description={o.meta?.startsWith('+') ? `+${formatCents(Number(o.meta.slice(1)))}` : undefined} disabled={!o.allowed} disabledReason={o.reason ?? undefined} />
          ))}
        </OptionGroup>
      )}

      <div aria-live="polite" className="space-y-1 text-small text-ink-muted">
        {quote.adjustments.map((a) => (
          <p key={`${a.field}-${a.to}`}>{a.message}</p>
        ))}
        {blockedNote && <p>{blockedNote}</p>}
      </div>

      <div>
        <h3 className="text-body font-semibold">What's included</h3>
        <ul className="mt-1 list-disc pl-5 text-small text-ink-muted">
          {quote.includes.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>

      {/* Sticky bottom bar on phones, inline on desktop (ia.md §3). */}
      <div className="sticky bottom-0 z-30 -mx-4 flex items-center justify-between gap-4 border-t border-line bg-bg px-4 py-3 lg:static lg:mx-0 lg:border-0 lg:px-0">
        <PriceTag cents={quote.totalCents} size="lg" live pending={pending} />
        <Button size="lg" onClick={() => void add()} loading={adding} disabled={pending}>
          Add to cart
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}

      <Sheet
        open={added}
        onClose={() => setAdded(false)}
        title="Added to your cart"
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" fullWidth onClick={() => setAdded(false)}>
              Keep browsing
            </Button>
            <Button fullWidth onClick={() => navigate(useCart.getState().cart?.supplyPrompts.length ? '/cart' : '/checkout')}>
              Checkout
            </Button>
          </div>
        }
      >
        <p className="text-body">
          {design.title}: {quote.options.size.find((o) => o.value === sel.sizeId)?.label}, {isDownload ? 'download' : `${sel.copies} ${sel.copies === 1 ? 'copy' : 'copies'}`}.
        </p>
      </Sheet>
    </section>
  );
}
