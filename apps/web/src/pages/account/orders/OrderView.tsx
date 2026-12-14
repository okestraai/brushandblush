import { useState } from 'react';
import { isParentLine, type OrderDto } from '@bb/contracts';
import { Badge, Button, Card, PriceTag, buttonClasses, cn, formatCents } from '@bb/ui';
import { commerceApi } from '../../../lib/commerce';
import { extrasSummary } from '../../configurator/builderLogic';
import { orderItemTitle, orderKitSummary, topLevelItems } from '../../kits/kitLogic';

const STATUS: Record<string, string> = {
  paid: 'Paid',
  in_production: 'Being made',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  on_hold: 'On hold',
};
const PARCEL: Record<string, string> = {
  pending: 'Preparing',
  submitted: 'With our printer',
  in_production: 'Being made',
  shipped: 'On its way',
  delivered: 'Delivered',
  problem: 'Needs attention',
  cancelled: 'Cancelled',
};

/** Order detail shared by confirmation, account and guest-link views (ORD-1..5, DIG-4, CFG-8 per-parcel status). */
export function OrderView({ order: initial, viewToken }: { order: OrderDto; viewToken?: string | null }) {
  const [order, setOrder] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const act = async (fn: () => Promise<OrderDto>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      setOrder(await fn());
      setMessage(done);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };
  const statusTone = order.status === 'on_hold' ? 'warning' : order.status === 'cancelled' || order.status === 'refunded' ? 'neutral' : 'success';
  const rowCls = 'flex items-baseline justify-between gap-4';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
        <p className="text-small text-ink-muted">
          Order <span className="font-display text-h3 font-normal text-ink">{order.number}</span>
        </p>
        <Badge tone={statusTone} casing="text">
          {STATUS[order.status] ?? order.status}
        </Badge>
      </div>

      {order.downloads.length > 0 && (
        <Card tone="highlight" padding="lg" as="section" aria-labelledby="dl-h" className="space-y-4">
          <h2 id="dl-h" className="font-display text-h3 font-normal">
            Your files
          </h2>
          <ul className="divide-y divide-accent/30">
            {order.downloads.map((d) => (
              <li key={d.orderItemId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="text-body">
                  {d.title} <span className="text-ink-muted">· {d.sizeLabel}</span>
                </span>
                {d.fileStatus !== 'ready' ? (
                  <span className="text-small text-ink-muted">Preparing your file…</span>
                ) : d.limitReached ? (
                  <span className="text-small text-ink-muted">Download limit reached. Contact us and we'll reset it.</span>
                ) : (
                  <span className="flex flex-wrap items-center gap-2">
                    {d.pdfUrl && (
                      <a className={buttonClasses({ variant: 'secondary', size: 'sm' })} href={d.pdfUrl}>
                        PDF
                      </a>
                    )}
                    {d.pngUrl && (
                      <a className={buttonClasses({ variant: 'secondary', size: 'sm' })} href={d.pngUrl}>
                        PNG
                      </a>
                    )}
                    <span className="text-micro text-ink-muted">{d.remaining} downloads left</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <Button size="sm" variant="link" disabled={busy} onClick={() => void act(() => commerceApi.reissue(order.number, viewToken), 'We emailed fresh links.')}>
            Email me new links
          </Button>
        </Card>
      )}

      {order.shipments.length > 0 && (
        <div className={cn('grid gap-4', order.shipments.length > 1 && 'md:grid-cols-2')}>
          {order.shipments.map((s) => (
            <Card key={s.id} padding="lg" as="section" className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-h3 font-normal">
                  {order.shipments.length > 1 ? `Parcel ${s.destination + 1}` : 'Delivery'}
                  {s.isGift ? ' (gift)' : ''}
                </h2>
                <Badge tone={s.status === 'problem' ? 'warning' : 'neutral'} casing="text">
                  {PARCEL[s.status] ?? s.status}
                </Badge>
              </div>
              {s.address && <p className="text-small text-ink-muted">{[s.address.name, s.address.line1, s.address.city, s.address.region, s.address.postalCode].join(', ')}</p>}
              {s.trackingUrl && (
                <a className={buttonClasses({ variant: 'link' })} href={s.trackingUrl} target="_blank" rel="noreferrer">
                  Track: {s.carrier} {s.trackingNumber}
                </a>
              )}
              {s.problemReason === 'address_undeliverable' && <p className="text-small text-warning">The carrier couldn't deliver this parcel. Check the address in the link we emailed you.</p>}
            </Card>
          ))}
        </div>
      )}

      <Card tone="elevated" padding="lg" as="section" aria-label="Order summary" className="space-y-4">
        <h2 className="text-eyebrow uppercase text-ink-muted">In this order</h2>
        <ul className="divide-y divide-line">
          {topLevelItems(order.items).map((i) => {
            const kids = order.items.filter((c) => c.parentId === i.id);
            const parent = isParentLine(i.lineType);
            return (
              <li key={i.id} className={cn(rowCls, 'py-3')}>
                <span className="min-w-0">
                  <span className="font-display text-[1.0625rem] font-normal text-ink">{orderItemTitle(i)}</span>
                  {parent ? (
                    <>
                      <span className="block text-small text-ink-muted">{orderKitSummary(i, kids.length)}</span>
                      {kids.length > 0 && (
                        <span className="mt-1 block text-small text-ink-muted">
                          {kids.map((c) => (i.lineType === 'group_pack' || c.copies > 1) && c.kitType !== 'download' ? `${c.designTitle} × ${c.copies}` : c.designTitle).join(', ')}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="block text-small text-ink-muted">
                      {i.sizeLabel}
                      {i.kitType === 'download' ? ' · Download' : ` × ${i.copies}`}
                    </span>
                  )}
                  {extrasSummary({ addOns: i.addOns ?? [], extraSupplySets: i.extraSupplySets ?? 0 }) && (
                    <span className="block text-small text-ink-muted">Extras: {extrasSummary({ addOns: i.addOns ?? [], extraSupplySets: i.extraSupplySets ?? 0 })}</span>
                  )}
                </span>
                <span className="shrink-0 text-small tabular-nums">{formatCents(i.lineTotalCents + kids.reduce((n, c) => n + c.lineTotalCents, 0))}</span>
              </li>
            );
          })}
        </ul>
        <dl className="space-y-2 border-t border-line pt-4 text-small">
          {order.discountCents > 0 && (
            <div className={rowCls}>
              <dt className="text-ink-muted">Discounts</dt>
              <dd className="tabular-nums">−{formatCents(order.discountCents)}</dd>
            </div>
          )}
          <div className={rowCls}>
            <dt className="text-ink-muted">Shipping</dt>
            <dd className="tabular-nums">{formatCents(order.shippingCents)}</dd>
          </div>
          <div className={rowCls}>
            <dt className="text-ink-muted">Tax</dt>
            <dd className="tabular-nums">{formatCents(order.taxCents)}</dd>
          </div>
          <div className={cn(rowCls, 'border-t border-line pt-3')}>
            <dt className="font-medium text-ink">Total</dt>
            <dd>
              <PriceTag cents={order.totalCents} size="lg" />
            </dd>
          </div>
        </dl>
      </Card>

      {order.canCancel && (
        <Button variant="secondary" disabled={busy} onClick={() => void act(() => commerceApi.cancel(order.number, viewToken), 'Your order is cancelled and refunded.')}>
          Cancel order
        </Button>
      )}
      {message && (
        <p role="status" className="text-small text-ink-muted">
          {message}
        </p>
      )}
    </div>
  );
}
