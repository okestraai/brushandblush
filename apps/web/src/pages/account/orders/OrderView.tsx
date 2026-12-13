import { useState } from 'react';
import type { OrderDto } from '@bb/contracts';
import { Badge, Button, Card, formatCents } from '@bb/ui';
import { commerceApi } from '../../../lib/commerce';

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
  return (
    <div className="space-y-4">
      <Card padding="md" className="flex items-center justify-between">
        <span>
          Order <strong>{order.number}</strong>
        </span>
        <Badge tone={order.status === 'on_hold' ? 'warning' : order.status === 'cancelled' || order.status === 'refunded' ? 'neutral' : 'success'}>{STATUS[order.status] ?? order.status}</Badge>
      </Card>

      {order.downloads.length > 0 && (
        <Card padding="md" as="section" aria-labelledby="dl-h" className="space-y-2">
          <h2 id="dl-h" className="font-display text-h3">
            Your files
          </h2>
          {order.downloads.map((d) => (
            <div key={d.orderItemId} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {d.title} · {d.sizeLabel}
              </span>
              {d.fileStatus !== 'ready' ? (
                <span className="text-small text-ink-muted">Preparing your file…</span>
              ) : d.limitReached ? (
                <span className="text-small text-ink-muted">Download limit reached. Contact us and we'll reset it.</span>
              ) : (
                <span className="flex gap-2">
                  {d.pdfUrl && <a className="underline" href={d.pdfUrl}>PDF</a>}
                  {d.pngUrl && <a className="underline" href={d.pngUrl}>PNG</a>}
                  <span className="text-micro text-ink-muted">{d.remaining} downloads left</span>
                </span>
              )}
            </div>
          ))}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => commerceApi.reissue(order.number, viewToken), 'We emailed fresh links.')}>
            Email me new links
          </Button>
        </Card>
      )}

      {order.shipments.map((s) => (
        <Card key={s.id} padding="md" as="section" className="space-y-1">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-h3">{order.shipments.length > 1 ? `Parcel ${s.destination + 1}` : 'Delivery'}{s.isGift ? ' (gift)' : ''}</h2>
            <Badge tone={s.status === 'problem' ? 'warning' : 'neutral'}>{PARCEL[s.status] ?? s.status}</Badge>
          </div>
          {s.address && <p className="text-small text-ink-muted">{[s.address.name, s.address.line1, s.address.city, s.address.region, s.address.postalCode].join(', ')}</p>}
          {s.trackingUrl && (
            <a className="text-small underline" href={s.trackingUrl} target="_blank" rel="noreferrer">
              Track: {s.carrier} {s.trackingNumber}
            </a>
          )}
          {s.problemReason === 'address_undeliverable' && <p className="text-small text-warning">The carrier couldn't deliver this parcel. Check the address in the link we emailed you.</p>}
        </Card>
      ))}

      <Card padding="md" as="section" className="space-y-1">
        <ul className="space-y-1 text-small">
          {order.items
            .filter((i) => i.lineType !== 'group_pack_child')
            .map((i) => (
              <li key={i.id} className="flex justify-between">
                <span>{i.lineType === 'group_pack' ? 'Group pack' : `${i.designTitle} · ${i.sizeLabel}${i.kitType === 'download' ? ' · Download' : ` × ${i.copies}`}`}</span>
                <span>{formatCents(i.lineTotalCents + order.items.filter((c) => c.parentId === i.id).reduce((n, c) => n + c.lineTotalCents, 0))}</span>
              </li>
            ))}
        </ul>
        <dl className="border-t border-line pt-2 text-small">
          {order.discountCents > 0 && <div className="flex justify-between"><dt>Discounts</dt><dd>−{formatCents(order.discountCents)}</dd></div>}
          <div className="flex justify-between"><dt>Shipping</dt><dd>{formatCents(order.shippingCents)}</dd></div>
          <div className="flex justify-between"><dt>Tax</dt><dd>{formatCents(order.taxCents)}</dd></div>
          <div className="flex justify-between font-semibold"><dt>Total</dt><dd>{formatCents(order.totalCents)}</dd></div>
        </dl>
      </Card>

      {order.canCancel && (
        <Button variant="secondary" disabled={busy} onClick={() => void act(() => commerceApi.cancel(order.number, viewToken), 'Your order is cancelled and refunded.')}>
          Cancel order
        </Button>
      )}
      {message && <p role="status" className="text-small">{message}</p>}
    </div>
  );
}
