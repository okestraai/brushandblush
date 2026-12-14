import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CircleDot, PackageSearch, PauseCircle, PlayCircle, Printer, Search, Undo2 } from 'lucide-react';
import { Badge, Button, Dialog, EmptyState, RichSelect, cn, focusRing, formatCents, useToast } from '@bb/ui';
import { ApiError, order as fetchOrder, orderAction, orders, type AdminOrderDetail, type AdminOrderRow, type Page } from '../api';
import { inputToCents, shortDateTime } from '../lib/format';
import { PageHeader, PageSkeleton, Table, TableCard, TableFooter, TableSkeleton, Td, TextArea, TextField, Th, checkboxClass, rowClass } from '../ui/kit';
import { orderTone, statusText } from '../ui/status';
import { PrintPackagePanel } from './PrintPackage';

const ANY = '__any';
const STATUSES = ['paid', 'on_hold', 'in_production', 'shipped', 'delivered', 'cancelled', 'refunded'];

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
    <section className="space-y-6">
      <PageHeader title="Orders" description="Find an order by number or email. Holds, refunds and reprints need a logged reason." />
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <TextField label="Order number or email" prefix={<Search />} className="w-80" value={q} onChange={(e) => setQ(e.target.value)} />
        <RichSelect
          size="sm"
          label="Status"
          className="w-48"
          value={status || ANY}
          onValueChange={(v) => setStatus(v === ANY ? '' : v)}
          options={[{ value: ANY, label: 'Any status' }, ...STATUSES.map((s) => ({ value: s, label: statusText(s) }))]}
        />
        <Button type="submit" size="sm" variant="secondary">
          Search
        </Button>
      </form>
      {error && (
        <TableCard>
          <EmptyState tone="error" icon={<AlertTriangle />} title="Orders didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />
        </TableCard>
      )}
      {!error && !data && <TableSkeleton label="Loading orders" cols={6} />}
      {data && data.items.length === 0 && (
        <TableCard>
          <EmptyState icon={<PackageSearch />} title="No orders match." description="Check the number or email, or clear the status filter." />
        </TableCard>
      )}
      {data && data.items.length > 0 && (
        <TableCard>
          <Table>
            <thead>
              <tr>
                <Th>Order</Th>
                <Th>Email</Th>
                <Th>Status</Th>
                <Th numeric>Items</Th>
                <Th numeric>Total</Th>
                <Th numeric>Placed</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((o) => (
                <tr key={o.id} className={cn(rowClass, 'cursor-pointer')} onClick={() => open(o.number)}>
                  <Td>
                    <a className={cn('rounded-sm font-medium tabular-nums text-ink underline decoration-line-strong/50 underline-offset-4 hover:text-primary hover:decoration-primary', focusRing)} href={`#/orders/${encodeURIComponent(o.number)}`}>
                      {o.number}
                    </a>
                  </Td>
                  <Td className="text-ink-muted">{o.email}</Td>
                  <Td>
                    <Badge casing="text" tone={orderTone(o.status)}>
                      {statusText(o.status)}
                    </Badge>
                  </Td>
                  <Td numeric>{o.itemCount}</Td>
                  <Td numeric className="font-medium">
                    {formatCents(o.totalCents)}
                  </Td>
                  <Td numeric className="whitespace-nowrap text-ink-muted">
                    {shortDateTime(o.createdAt)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <TableFooter>
            <span>
              <span className="tabular-nums text-ink">{data.total}</span> orders
            </span>
          </TableFooter>
        </TableCard>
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
  const [confirmRefund, setConfirmRefund] = useState<number | null>(null);
  const load = useCallback(() => {
    setError(null);
    fetchOrder(number).then(setD, (e) => setError(e instanceof ApiError ? e.message : 'The order did not load.'));
  }, [number]);
  useEffect(load, [load]);

  const run = async (action: 'notes' | 'hold' | 'release' | 'refund' | 'reprint', body: unknown, done: string) => {
    try {
      await orderAction(number, action, body);
      toast.show({ title: `${done}. Logged.`, tone: 'success' });
      setReason('');
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Action failed', tone: 'error' });
    }
  };

  if (error)
    return (
      <TableCard>
        <EmptyState tone="error" icon={<AlertTriangle />} title={error} action={<Button size="sm" onClick={load}>Try again</Button>} secondaryAction={<Button size="sm" variant="secondary" onClick={back}>All orders</Button>} />
      </TableCard>
    );
  if (!d) return <PageSkeleton label="Loading the order" />;
  const o = d.order;
  const reasonOk = reason.trim().length >= 3;
  const refundCents = refund ? inputToCents(refund) : null;
  const lines = o.items.filter((i) => i.lineType !== 'group_pack' && i.lineType !== 'bundle');
  return (
    <section className="space-y-6">
      <button className={cn('inline-flex items-center gap-1.5 rounded-sm text-small text-ink-muted transition-colors hover:text-ink', focusRing)} onClick={back}>
        <ArrowLeft aria-hidden className="h-4 w-4" /> All orders
      </button>
      <PageHeader
        title={
          <>
            Order <span className="tabular-nums">{o.number}</span>
            <Badge casing="text" tone={orderTone(o.status)} className="font-body">
              {statusText(o.status)}
            </Badge>
          </>
        }
        meta={
          <>
            <span>{o.email}</span>
            <span>Placed {shortDateTime(o.createdAt)}</span>
          </>
        }
      />

      <dl className="grid gap-4 sm:grid-cols-3">
        {[
          ['Total', o.totalCents],
          ['Refunded', d.refundedCents],
          ['Refundable', d.refundableCents],
        ].map(([label, cents]) => (
          <div key={label} className="rounded-card border border-line/80 bg-surface px-5 py-4 shadow-e1">
            <dt className="text-eyebrow uppercase text-ink-muted">{label}</dt>
            <dd className="mt-1 font-display text-[1.75rem] leading-tight tabular-nums text-ink">{formatCents(cents as number)}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-7">
          <TableCard>
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="font-display text-h3 font-normal">Items</h2>
              <span className="text-micro text-ink-muted">Tick lines to reprint</span>
            </div>
            <Table>
              <thead>
                <tr>
                  <Th stick={false} className="w-10">
                    <span className="sr-only">Reprint</span>
                  </Th>
                  <Th stick={false}>Design</Th>
                  <Th stick={false}>Size · kit</Th>
                  <Th stick={false} numeric>
                    Copies
                  </Th>
                  <Th stick={false} numeric>
                    Line total
                  </Th>
                </tr>
              </thead>
              <tbody>
                {lines.map((i) => (
                  <tr key={i.id} className={rowClass}>
                    <Td>
                      <input
                        type="checkbox"
                        className={checkboxClass}
                        aria-label={`Select ${i.designTitle} for reprint`}
                        checked={pick.has(i.id)}
                        onChange={(e) =>
                          setPick((p) => {
                            const n = new Set(p);
                            if (e.target.checked) n.add(i.id);
                            else n.delete(i.id);
                            return n;
                          })
                        }
                      />
                    </Td>
                    <Td className="font-medium">{i.designTitle}</Td>
                    <Td className="text-ink-muted">
                      {i.sizeLabel} · {i.kitType.replace('_', ' ')}
                    </Td>
                    <Td numeric>{i.copies}</Td>
                    <Td numeric className="font-medium">
                      {formatCents(i.lineTotalCents)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableCard>

          <PrintPackagePanel number={o.number} />

          <div className="rounded-card border border-line/80 bg-surface p-5 shadow-e1">
            <h2 className="font-display text-h3 font-normal">Timeline</h2>
            <ol className="relative mt-4 space-y-4 border-l border-line pl-5">
              {d.events.map((e, i) => (
                <li key={i} className="relative">
                  <CircleDot aria-hidden className={cn('absolute -left-[27px] top-0.5 h-3.5 w-3.5 bg-surface', i === d.events.length - 1 ? 'text-primary' : 'text-ink-muted')} />
                  <p className="text-small text-ink">
                    {statusText(e.from ?? 'new')} <span className="text-ink-muted">→</span> <span className="font-medium">{statusText(e.to)}</span>
                    {e.reason ? <span className="text-ink-muted"> ({e.reason})</span> : ''}
                  </p>
                  <p className="text-micro text-ink-muted">{shortDateTime(e.at)}</p>
                </li>
              ))}
            </ol>
            {d.problems.length > 0 && (
              <>
                <h2 className="mt-6 font-display text-h3 font-normal">Problems reported</h2>
                <ul className="mt-3 space-y-2">
                  {d.problems.map((p) => (
                    <li key={p.id} className="rounded-field bg-surface-2 px-3 py-2 text-small">
                      <span className="flex items-center gap-2">
                        <span className="font-medium">{statusText(p.kind)}</span>
                        <Badge casing="text" tone={p.status === 'open' ? 'warning' : 'neutral'}>
                          {statusText(p.status)}
                        </Badge>
                      </span>
                      <span className="mt-1 block text-ink-muted">{p.description}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>

        <aside className="space-y-6 xl:sticky xl:top-20 xl:col-span-5">
          <div className="rounded-card border border-line/80 bg-surface shadow-e1">
            <div className="border-b border-line px-5 py-4">
              <h2 className="font-display text-h3 font-normal">Actions</h2>
              <p className="mt-0.5 text-micro text-ink-muted">Every action is written to the audit log.</p>
            </div>
            <div className="space-y-5 px-5 py-5">
              <TextField label="Reason (logged)" hint="Needed for hold, release, refund and reprint. At least 3 characters." value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                {['paid', 'in_production'].includes(o.status) && (
                  <Button size="sm" variant="secondary" leadingIcon={<PauseCircle />} disabled={!reasonOk} onClick={() => void run('hold', { reason }, 'Order on hold')}>
                    Hold
                  </Button>
                )}
                {o.status === 'on_hold' && (
                  <Button size="sm" variant="secondary" leadingIcon={<PlayCircle />} disabled={!reasonOk} onClick={() => void run('release', { reason }, 'Order released')}>
                    Release
                  </Button>
                )}
                <Button size="sm" variant="secondary" leadingIcon={<Printer />} disabled={!reasonOk || pick.size === 0} onClick={() => void run('reprint', { itemIds: [...pick], reason }, `Reprint of ${pick.size} item(s) queued`)}>
                  Reprint selected ({pick.size})
                </Button>
              </div>
              <div className="border-t border-line pt-5">
                <div className="flex items-end gap-2">
                  <TextField label="Refund amount" prefix="$" className="flex-1" inputClassName="tabular-nums" hint={`Leave empty to refund all ${formatCents(d.refundableCents)}.`} value={refund} onChange={(e) => setRefund(e.target.value)} />
                  <Button
                    size="sm"
                    variant="danger"
                    leadingIcon={<Undo2 />}
                    className="mb-[22px]"
                    disabled={!reasonOk || d.refundableCents === 0 || (refund !== '' && refundCents === null)}
                    onClick={() => setConfirmRefund(refundCents ?? d.refundableCents)}
                  >
                    Refund
                  </Button>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-card border border-line/80 bg-surface p-5 shadow-e1">
            <h2 className="font-display text-h3 font-normal">Internal notes</h2>
            <ul className="mt-3 space-y-3">
              {d.notes.length === 0 && <li className="text-small text-ink-muted">No notes yet.</li>}
              {d.notes.map((n) => (
                <li key={n.id} className="rounded-field bg-surface-2 px-3 py-2">
                  <p className="text-small text-ink">{n.body}</p>
                  <p className="mt-0.5 text-micro text-ink-muted">
                    {n.authorEmail ?? 'staff'} · {shortDateTime(n.at)}
                  </p>
                </li>
              ))}
            </ul>
            <TextArea label="New note" hideLabel className="mt-4" placeholder="Add a note for the team (staff only)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="mt-2 flex justify-end">
              <Button size="sm" disabled={!note.trim()} onClick={() => void run('notes', { body: note }, 'Note added').then(() => setNote(''))}>
                Add note
              </Button>
            </div>
          </div>
        </aside>
      </div>

      <Dialog
        open={confirmRefund !== null}
        size="sm"
        role="alertdialog"
        title={`Refund ${formatCents(confirmRefund ?? 0)} to the customer?`}
        description="The refund goes back to the original payment method. This is logged and can't be undone here."
        onClose={() => setConfirmRefund(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRefund(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const amount = confirmRefund ?? d.refundableCents;
                setConfirmRefund(null);
                void run('refund', { amountCents: refundCents ?? undefined, reason }, `Refunded ${formatCents(amount)}`);
              }}
            >
              Refund {formatCents(confirmRefund ?? 0)}
            </Button>
          </>
        }
      />
    </section>
  );
}
