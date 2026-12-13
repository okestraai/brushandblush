import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { OrderDto } from '@bb/contracts';
import { Badge, Button, Card, EmptyState, formatCents } from '@bb/ui';
import { commerceApi, usePageTitle } from '../../../lib/commerce';
import { HttpError } from '../../../lib/http';
import { OrderView } from './OrderView';

function SignInPrompt() {
  return <EmptyState title="Sign in to see your orders" description="Guest orders open from the link in your confirmation email." action={<Link to="/sign-in"><Button>Sign in</Button></Link>} />;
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
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="font-display text-h1">Your orders</h1>
      {signedOut && <SignInPrompt />}
      {orders?.length === 0 && <EmptyState title="No orders yet" action={<Link to="/couples"><Button>Browse designs</Button></Link>} />}
      <ul className="space-y-3">
        {orders?.map((o) => (
          <li key={o.number}>
            <Link to={`/account/orders/${o.number}`}>
              <Card padding="md" className="flex items-center justify-between hover:bg-surface-2">
                <span>
                  <strong>{o.number}</strong> · {new Date(o.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                </span>
                <span className="flex items-center gap-3">
                  <Badge>{o.status.replace('_', ' ')}</Badge>
                  {formatCents(o.totalCents)}
                </span>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </div>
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
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="font-display text-h1">Order {number}</h1>
      {missing && <EmptyState tone="error" title="We can't find that order" description="Check the link in your email, or sign in with the email you ordered with." />}
      {order && <OrderView order={order} viewToken={t} />}
    </div>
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
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="font-display text-h1">Your downloads</h1>
      {signedOut && <SignInPrompt />}
      {orders?.length === 0 && <EmptyState title="No downloads yet" />}
      {orders?.map((o) => <OrderView key={o.number} order={o} />)}
    </div>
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
    <div className="mx-auto max-w-2xl p-6">
      <EmptyState title={copy.title} description={copy.description} action={<Link to="/account/downloads"><Button>Your downloads</Button></Link>} />
    </div>
  );
}
