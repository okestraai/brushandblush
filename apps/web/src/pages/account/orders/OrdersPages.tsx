import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Download, Package, ShoppingBag } from 'lucide-react';
import type { OrderDto } from '@bb/contracts';
import { Badge, Container, EmptyState, Skeleton, buttonClasses, cn, focusRing, formatCents } from '@bb/ui';
import { commerceApi, usePageTitle } from '../../../lib/commerce';
import { HttpError } from '../../../lib/http';
import { AccountShell, PageHeader } from '../../../layout/PageHeader';
import { OrderView } from './OrderView';

const STATUS_LABEL: Record<string, string> = {
  paid: 'Paid',
  in_production: 'Being made',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  on_hold: 'On hold',
};

function SignInPrompt() {
  return (
    <EmptyState
      icon={<ShoppingBag aria-hidden />}
      title="Sign in to see your orders"
      description="Guest orders open from the link in your confirmation email."
      action={
        <Link to="/sign-in" className={buttonClasses({})}>
          Sign in
        </Link>
      }
    />
  );
}

function ListSkeleton() {
  return (
    <div aria-hidden className="space-y-3">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-[84px] rounded-card" />
      ))}
    </div>
  );
}

/** ACC-2: order history. */
export function OrdersPage() {
  usePageTitle('Your orders');
  const [orders, setOrders] = useState<OrderDto[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    commerceApi.orders().then(setOrders, (e) => setSignedOut(e instanceof HttpError && e.status === 401));
  }, []);
  return (
    <AccountShell title={<>Your <em>orders</em></>}>
      {signedOut && <SignInPrompt />}
      {!signedOut && !orders && <ListSkeleton />}
      {orders?.length === 0 && (
        <EmptyState
          icon={<Package aria-hidden />}
          title="No orders yet"
          description="When you order a kit, you can follow it here."
          action={
            <Link to="/couples" className={buttonClasses({})}>
              Browse designs
            </Link>
          }
        />
      )}
      {orders && orders.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {orders.map((o) => (
            <li key={o.number}>
              <Link
                to={`/account/orders/${o.number}`}
                className={cn('group flex flex-wrap items-center justify-between gap-4 rounded-[4px] py-5 transition-colors hover:bg-surface/60 sm:px-3', focusRing)}
              >
                <span className="flex flex-col gap-1">
                  <span className="font-display text-h3 font-normal text-ink">{o.number}</span>
                  <span className="text-small text-ink-muted">
                    {new Date(o.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} · {o.items.filter((i) => i.lineType !== 'group_pack_child').length}{' '}
                    {o.items.filter((i) => i.lineType !== 'group_pack_child').length === 1 ? 'item' : 'items'}
                  </span>
                </span>
                <span className="flex items-center gap-4">
                  <Badge casing="text" tone={o.status === 'on_hold' ? 'warning' : o.status === 'cancelled' || o.status === 'refunded' ? 'neutral' : 'success'}>
                    {STATUS_LABEL[o.status] ?? o.status.replace('_', ' ')}
                  </Badge>
                  <span className="font-display text-lead tabular-nums">{formatCents(o.totalCents)}</span>
                  <ArrowRight aria-hidden strokeWidth={1.5} className="h-4 w-4 text-ink-muted transition-transform duration-base group-hover:translate-x-0.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AccountShell>
  );
}

/** `/account/orders/:number` (signed in) and `/order/:number?t=` (guest link, ACC-3). */
export function OrderDetailPage() {
  const { number = '' } = useParams();
  const [params] = useSearchParams();
  const t = params.get('t');
  usePageTitle(`Order ${number}`);
  const [order, setOrder] = useState<OrderDto | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    commerceApi.order(number, t).then(setOrder, () => setMissing(true));
  }, [number, t]);
  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/account/orders" className={cn('rounded-[4px] hover:text-ink', focusRing)}>
            Your orders
          </Link>
        }
        title={<>Order <em>{number}</em></>}
        description={order ? `Placed ${new Date(order.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.` : undefined}
      />
      <Container size="reading" className="pb-section pt-10">
        {missing && <EmptyState tone="error" title="We can't find that order" description="Check the link in your email, or sign in with the email you ordered with." />}
        {!missing && !order && <ListSkeleton />}
        {order && <OrderView order={order} viewToken={t} />}
      </Container>
    </>
  );
}

/** DIG-4 / DIG-5: every purchased file in one place. */
export function DownloadsPage() {
  usePageTitle('Your downloads');
  const [orders, setOrders] = useState<OrderDto[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    commerceApi.orders().then(
      async (list) => setOrders(await Promise.all(list.filter((o) => o.items.some((i) => i.kitType === 'download')).map((o) => commerceApi.order(o.number)))),
      (e) => setSignedOut(e instanceof HttpError && e.status === 401),
    );
  }, []);
  return (
    <AccountShell title={<>Your <em>downloads</em></>} description="Print-at-home files from your orders, at exact size.">
      {signedOut && <SignInPrompt />}
      {!signedOut && !orders && <ListSkeleton />}
      {orders?.length === 0 && (
        <EmptyState
          icon={<Download aria-hidden />}
          title="No downloads yet"
          description="Choose the download option on any design to print at home."
          action={
            <Link to="/couples" className={buttonClasses({ variant: 'secondary' })}>
              Browse designs
            </Link>
          }
        />
      )}
      <div className="space-y-12">
        {orders?.map((o) => (
          <OrderView key={o.number} order={o} />
        ))}
      </div>
    </AccountShell>
  );
}

/** Where expired or used-up download links land (DIG-5). */
export function DownloadExpiredPage() {
  usePageTitle('Download link');
  const [params] = useSearchParams();
  const reason = params.get('reason');
  const copy =
    reason === 'download_limit_reached'
      ? { title: "You've used all the downloads for this file", description: 'Contact us and we can reset it after a quick check.' }
      : reason === 'link_expired'
        ? { title: 'This download link has expired', description: 'Open your order to get a fresh link, or sign in and visit Your downloads.' }
        : { title: "This download link doesn't work", description: 'Open your order from the confirmation email to get a fresh link.' };
  return (
    <Container size="reading" className="py-section">
      <EmptyState
        icon={<Download aria-hidden />}
        title={copy.title}
        description={copy.description}
        action={
          <Link to="/account/downloads" className={buttonClasses({})}>
            Your downloads
          </Link>
        }
      />
    </Container>
  );
}
