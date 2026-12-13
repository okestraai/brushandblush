import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, formatCents, useToast } from '@bb/ui';
import { ApiError, order as fetchOrder, orderAction, orders, type AdminOrderDetail, type AdminOrderRow, type Page } from '../api';
import { inputToCents, shortDateTime } from '../lib/format';

/** ADM-7 orders for support: search, view, notes, hold / release, refund, reprint (commerce's services behind the API). */
export function OrdersPage({ path, go }: { path: string; go: (p: string) => void }) {
  const number = decodeURIComponent(path.split('/')[2] ?? '');
  return number ? <OrderDetail number={number} back={() => go('/orders')} /> : <OrderList open={(n) => go(`/orders/${encodeURIComponent(n)}`)} />;
}

function OrderList({ open }: { open: (n: string) => void }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [data, setData] = useState<Page<AdminOrderRow> | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    setError(false);
    orders({ q: q || undefined, status: status || undefined }).then(setData, () => setError(true));
  }, [q, status]);
  useEffect(load, [load]);
  return (
    <section>
      <h1 className="font-display text-2xl mb-3">Orders</h1>
      <form
        className="flex gap-2 items-end text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <label className="font-medium">
          Order number or email
          <input className="block mt-1 h-10 w-72 rounded-lg border border-line-strong px-3" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="font-medium">
          Status
          <select className="block mt-1 h-10 rounded-lg border border-line-strong px-2" value={status} onChange={(e) => setStatus(e.target.value)}>
            {['', 'paid', 'on_hold', 'in_production', 'shipped', 'delivered', 'cancelled', 'refunded'].map((s) => (
              <option key={s} value={s}>
                {s ? s.replace('_', ' ') : 'Any'}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" size="sm">
          Search
        </Button>
      </form>
      {error && <EmptyState tone="error" title="Orders didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />}
      {data && data.items.length === 0 && <EmptyState title="No orders match." />}
      {data && data.items.length > 0 && (
        <table className="mt-4 w-full text-sm bg-surface rounded-xl border border-line">
          <thead className="text-left text-ink-muted">
            <tr>
              <th className="p-2">Order</th>
              <th>Email</th>
              <th>Status</th>
              <th>Items</th>
              <th>Total</th>
              <th>Placed</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((o) => (
              <tr key={o.id} className="border-t border-line hover:bg-surface-2 cursor-pointer" onClick={() => open(o.number)}>
                <td className="p-2">
                  <a className="underline font-mono" href={`#/orders/${encodeURIComponent(o.number)}`}>
                    {o.number}
                  </a>
                </td>
                <td>{o.email}</td>
                <td>
                  <Badge>{o.status.replace('_', ' ')}</Badge>
                </td>
                <td>{o.itemCount}</td>
                <td>{formatCents(o.totalCents)}</td>
                <td>{shortDateTime(o.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function OrderDetail({ number, back }: { number: string; back: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<AdminOrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [refund, setRefund] = useState('');
  const [reason, setReason] = useState('');
  const [pick, setPick] = useState<Set<string>>(new Set());
  const load = useCallback(() => {
    setError(null);
    fetchOrder(number).then(setD, (e) => setError(e instanceof ApiError ? e.message : 'The order did not load.'));
  }, [number]);
  useEffect(load, [load]);

  const run = async (action: 'notes' | 'hold' | 'release' | 'refund' | 'reprint', body: unknown, done: string) => {
    try {
      await orderAction(number, action, body);
      toast.show({ title: `${done}. Logged.` });
      setReason('');
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Action failed', tone: 'error' });
    }
  };

  if (error) return <EmptyState tone="error" title={error} action={<Button size="sm" onClick={load}>Try again</Button>} />;
  if (!d) return <p className="text-ink-muted">Loading…</p>;
  const o = d.order;
  const reasonOk = reason.trim().length >= 3;
  const refundCents = refund ? inputToCents(refund) : null;
  return (
    <section className="space-y-4">
      <button className="underline text-sm" onClick={back}>
        ← All orders
      </button>
      <h1 className="font-display text-2xl">
        Order <span className="font-mono">{o.number}</span> <Badge>{o.status.replace('_', ' ')}</Badge>
      </h1>
      <p className="text-sm text-ink-muted">
        {o.email} · placed {shortDateTime(o.createdAt)} · total {formatCents(o.totalCents)} · refunded {formatCents(d.refundedCents)} · refundable {formatCents(d.refundableCents)}
      </p>
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-surface border border-line rounded-xl p-3">
          <h2 className="font-medium mb-2">Items</h2>
          <ul className="text-sm space-y-1">
            {o.items
              .filter((i) => i.lineType !== 'group_pack')
              .map((i) => (
                <li key={i.id} className="flex gap-2 items-center">
                  <input type="checkbox" aria-label={`Select ${i.designTitle} for reprint`} checked={pick.has(i.id)} onChange={(e) => setPick((p) => { const n = new Set(p); if (e.target.checked) n.add(i.id); else n.delete(i.id); return n; })} />
                  {i.designTitle} · {i.sizeLabel} · {i.kitType.replace('_', ' ')} × {i.copies} · {formatCents(i.lineTotalCents)}
                </li>
              ))}
          </ul>
          <h2 className="font-medium mt-3 mb-1">Timeline</h2>
          <ul className="text-xs text-ink-muted">
            {d.events.map((e, i) => (
              <li key={i}>
                {shortDateTime(e.at)}: {e.from ?? 'new'} → {e.to}
                {e.reason ? ` (${e.reason})` : ''}
              </li>
            ))}
          </ul>
          {d.problems.length > 0 && (
            <>
              <h2 className="font-medium mt-3 mb-1">Problems reported</h2>
              <ul className="text-xs">
                {d.problems.map((p) => (
                  <li key={p.id}>
                    {p.kind.replace('_', ' ')} · {p.status}: {p.description}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="bg-surface border border-line rounded-xl p-3 space-y-3 text-sm">
          <label className="block font-medium">
            Reason (logged; needed for hold, release, refund and reprint)
            <input className="block w-full mt-1 h-10 rounded-lg border border-line-strong px-3" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            {['paid', 'in_production'].includes(o.status) && (
              <Button size="sm" variant="secondary" disabled={!reasonOk} onClick={() => void run('hold', { reason }, 'Order on hold')}>
                Hold
              </Button>
            )}
            {o.status === 'on_hold' && (
              <Button size="sm" variant="secondary" disabled={!reasonOk} onClick={() => void run('release', { reason }, 'Order released')}>
                Release
              </Button>
            )}
            <Button size="sm" variant="secondary" disabled={!reasonOk || pick.size === 0} onClick={() => void run('reprint', { itemIds: [...pick], reason }, `Reprint of ${pick.size} item(s) queued`)}>
              Reprint selected ({pick.size})
            </Button>
          </div>
          <div className="flex gap-2 items-end">
            <label className="font-medium">
              Refund amount ($, empty = all {formatCents(d.refundableCents)})
              <input className="block mt-1 h-10 w-32 rounded-lg border border-line-strong px-3" value={refund} onChange={(e) => setRefund(e.target.value)} />
            </label>
            <Button
              size="sm"
              variant="danger"
              disabled={!reasonOk || d.refundableCents === 0 || (refund !== '' && refundCents === null)}
              onClick={() => {
                const amount = refundCents ?? d.refundableCents;
                if (window.confirm(`Refund ${formatCents(amount)} to the customer?`)) void run('refund', { amountCents: refundCents ?? undefined, reason }, `Refunded ${formatCents(amount)}`);
              }}
            >
              Refund
            </Button>
          </div>
          <div>
            <h2 className="font-medium">Internal notes</h2>
            <ul className="text-xs space-y-1 my-1">
              {d.notes.map((n) => (
                <li key={n.id}>
                  <span className="text-ink-muted">
                    {shortDateTime(n.at)} · {n.authorEmail ?? 'staff'}:
                  </span>{' '}
                  {n.body}
                </li>
              ))}
            </ul>
            <textarea aria-label="New note" className="w-full rounded border border-line-strong p-2" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" disabled={!note.trim()} onClick={() => void run('notes', { body: note }, 'Note added').then(() => setNote(''))}>
              Add note
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
