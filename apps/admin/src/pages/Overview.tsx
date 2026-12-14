import { useEffect, useState } from 'react';
import type { AdminArea, AuthUser } from '@bb/contracts';
import { ArrowRight, ClipboardCheck, Hourglass, MessageSquareQuote, ShieldAlert } from 'lucide-react';
import { Badge, StatCard, cn, focusRing, formatCents } from '@bb/ui';
import { orders as fetchOrders, seedRuns, type AdminOrderRow, type SeedRunRow } from '../api';
import { AREA_PATH, navItems } from '../lib/nav';
import { shortDateTime } from '../lib/format';
import { AREA_META } from '../ui/nav-meta';
import { PageHeader, SectionTitle, Table, TableCard, Td, Th, rowClass } from '../ui/kit';
import { orderTone, runTone, statusText } from '../ui/status';

export type QueueCounts = Partial<Record<'review' | 'needsSecond' | 'uploads' | 'reviews', number>>;

/**
 * Landing page: queue counts from `GET /api/admin/counts` (already polled by the shell), shortcuts into each area,
 * and the latest orders / pipeline runs for roles that can open those areas (same endpoints as those pages).
 * The owner sees upload counts only (G-36), never the photos.
 */
export function OverviewPage({ user, allowed, counts, go }: { user: AuthUser; allowed: AdminArea[]; counts: QueueCounts; go: (p: string) => void }) {
  const can = (a: AdminArea) => allowed.includes(a);
  const [recentOrders, setRecentOrders] = useState<AdminOrderRow[] | null>(null);
  const [runs, setRuns] = useState<SeedRunRow[] | null>(null);
  useEffect(() => {
    if (can('orders')) fetchOrders({}).then((p) => setRecentOrders(p.items.slice(0, 6)), () => setRecentOrders([]));
    if (can('pipeline')) seedRuns().then((r) => setRuns(r.slice(0, 4)), () => setRuns([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed.join(',')]);

  const stats: Array<{ key: string; label: string; value: number | undefined; delta: string; icon: React.ReactNode; tone?: 'neutral' | 'warning'; href?: string }> = [];
  if (can('review')) {
    stats.push({ key: 'review', label: 'Review queue', value: counts.review, delta: 'designs waiting for a decision', icon: <ClipboardCheck />, href: AREA_PATH.review });
    stats.push({ key: 'second', label: 'Needs second review', value: counts.needsSecond, delta: 'kids designs with one approval', icon: <Hourglass />, href: AREA_PATH.review });
  }
  if (can('uploads') || user.role === 'owner')
    stats.push({ key: 'uploads', label: 'Upload moderation', value: counts.uploads, delta: can('uploads') ? 'photos waiting for a moderator' : 'count only; moderators review photos', icon: <ShieldAlert />, tone: counts.uploads ? 'warning' : 'neutral', href: can('uploads') ? AREA_PATH.uploads : undefined });
  if (can('reviews')) stats.push({ key: 'reviews', label: 'Customer reviews', value: counts.reviews, delta: 'pending moderation', icon: <MessageSquareQuote />, href: AREA_PATH.reviews });

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const first = (user.name ?? '').split(' ')[0];

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow={new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        title={
          <span>
            {greeting}
            {first ? `, ${first}` : ''}
          </span>
        }
        description="What needs attention across the studio today."
      />

      {stats.length > 0 && (
        <section aria-label="Queue counts" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map((s) => {
            const card = (
              <StatCard
                label={s.label}
                value={s.value === undefined ? '–' : s.value.toLocaleString('en-US')}
                delta={s.delta}
                deltaTone={s.tone === 'warning' ? 'warning' : 'neutral'}
                icon={s.icon}
                className="h-full [&>span:nth-child(2)]:text-[2.25rem] [&>span:nth-child(2)]:leading-none"
              />
            );
            return s.href ? (
              <a key={s.key} href={`#${s.href}`} className={cn('block rounded-card transition-[box-shadow,transform] duration-slow ease-emphasized hover:-translate-y-0.5 hover:shadow-e3 motion-reduce:hover:translate-y-0', focusRing)}>
                {card}
              </a>
            ) : (
              <div key={s.key}>{card}</div>
            );
          })}
        </section>
      )}

      <div className="grid gap-8 xl:grid-cols-12">
        <section aria-labelledby="ov-areas" className="xl:col-span-5">
          <SectionTitle id="ov-areas" title="Your areas" description="Everything your role can open." />
          <ul className="mt-4 divide-y divide-line overflow-clip rounded-card border border-line/80 bg-surface shadow-e1">
            {navItems(allowed).map((n) => {
              const m = AREA_META[n.area];
              const Icon = m.icon;
              return (
                <li key={n.area}>
                  <button type="button" onClick={() => go(n.path)} className={cn('group flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-rose-50/50', focusRing, 'focus-visible:ring-inset focus-visible:ring-offset-0')}>
                    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-2 text-ink-muted transition-colors group-hover:bg-primary-soft group-hover:text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-small font-medium text-ink">{n.label}</span>
                      <span className="block truncate text-micro text-ink-muted">{m.description}</span>
                    </span>
                    {m.chord && <span className="hidden text-micro text-ink-muted sm:inline">{m.chord}</span>}
                    <ArrowRight aria-hidden className="h-4 w-4 text-ink-muted transition-transform duration-base group-hover:translate-x-0.5 group-hover:text-primary" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="space-y-8 xl:col-span-7">
          {can('orders') && (
            <section aria-labelledby="ov-orders">
              <SectionTitle
                id="ov-orders"
                title="Latest orders"
                action={
                  <a href={`#${AREA_PATH.orders}`} className={cn('rounded-sm text-small font-medium text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary', focusRing)}>
                    All orders
                  </a>
                }
              />
              <TableCard className="mt-4">
                <Table>
                  <thead>
                    <tr>
                      <Th stick={false}>Order</Th>
                      <Th stick={false}>Status</Th>
                      <Th stick={false} numeric>
                        Total
                      </Th>
                      <Th stick={false} numeric>
                        Placed
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentOrders === null &&
                      Array.from({ length: 4 }, (_, i) => (
                        <tr key={i}>
                          <Td colSpan={4} className={i === 0 ? 'border-t-0' : undefined}>
                            <span className="block h-3 w-full animate-pulse rounded-full bg-surface-2" />
                          </Td>
                        </tr>
                      ))}
                    {recentOrders?.length === 0 && (
                      <tr>
                        <Td colSpan={4} className="border-t-0 py-8 text-center text-ink-muted">
                          No orders yet.
                        </Td>
                      </tr>
                    )}
                    {recentOrders?.map((o) => (
                      <tr key={o.id} className={cn(rowClass, 'cursor-pointer')} onClick={() => go(`/orders/${encodeURIComponent(o.number)}`)}>
                        <Td>
                          <a className={cn('rounded-sm font-medium tabular-nums text-ink hover:text-primary', focusRing)} href={`#/orders/${encodeURIComponent(o.number)}`}>
                            {o.number}
                          </a>
                          <span className="block truncate text-micro text-ink-muted">{o.email}</span>
                        </Td>
                        <Td>
                          <Badge casing="text" tone={orderTone(o.status)}>
                            {statusText(o.status)}
                          </Badge>
                        </Td>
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
              </TableCard>
            </section>
          )}

          {can('pipeline') && runs && runs.length > 0 && (
            <section aria-labelledby="ov-runs">
              <SectionTitle id="ov-runs" title="Recent pipeline runs" />
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {runs.map((r) => (
                  <li key={r.id} className="rounded-card border border-line/80 bg-surface p-4 shadow-e1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-small font-medium">{r.scope}</span>
                      <Badge casing="text" tone={runTone(r.status)}>
                        {statusText(r.status)}
                      </Badge>
                    </div>
                    <p className="mt-2 text-micro text-ink-muted">
                      {r.report?.totals ? `${r.report.totals.loaded} loaded · ${r.report.totals.candidatesPassed}/${r.report.totals.candidatesGenerated} passed · ` : ''}
                      {formatCents(r.costCents)} spent · {shortDateTime(r.startedAt)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
