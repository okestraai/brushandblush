import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { OrderByPaymentResponse } from '@bb/contracts';
import { CircleAlert } from 'lucide-react';
import { Card, Container, Divider, EmptyState, Eyebrow, ImageFrame, ProgressBar, Reveal, Section, SectionHeader, buttonClasses, cn } from '@bb/ui';
import { lifestyle } from '../../lib/lifestyle';
import { commerceApi, useCart, usePageTitle } from '../../lib/commerce';
import { OrderView } from '../account/orders/OrderView';

const POLL_MS = 2_000;
const POLL_FOR_MS = 30_000;

/**
 * Confirmation (CHK-7, DIG-4): the order only exists once the verified webhook arrives, so this page polls the
 * order-by-payment endpoint every 2 s for up to 30 s, then shows a calm "still confirming" state.
 */
export function ConfirmationPage() {
  usePageTitle('Thank you');
  const [params] = useSearchParams();
  const ref = params.get('ref') ?? params.get('session_id') ?? '';
  const load = useCart((s) => s.load);
  const [res, setRes] = useState<OrderByPaymentResponse | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const started = Date.now();
    let handle: number | undefined;
    const poll = async () => {
      try {
        const r = await commerceApi.byPayment(ref);
        if (!live) return;
        setRes(r);
        if (r.status === 'ready') void load();
        if (r.status !== 'pending') return;
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : 'Something went wrong');
        return;
      }
      if (Date.now() - started >= POLL_FOR_MS) setTimedOut(true);
      else handle = window.setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      live = false;
      window.clearTimeout(handle);
    };
  }, [ref, load]);

  if (error) {
    return (
      <Container size="reading" className="py-section">
        <EmptyState tone="error" icon={<CircleAlert aria-hidden />} title="We can't find that payment" description="If you were charged, your confirmation email has the details." />
      </Container>
    );
  }
  if (res?.status === 'failed') {
    return (
      <Container size="reading" className="py-section">
        <EmptyState
          tone="error"
          icon={<CircleAlert aria-hidden />}
          title="The payment didn't go through"
          description="You haven't been charged. Your cart is just as you left it."
          action={
            <Link to="/checkout" className={buttonClasses({})}>
              Try again
            </Link>
          }
        />
      </Container>
    );
  }
  if (res?.status === 'ready' && res.order) {
    return (
      <>
        <Section tone="blush" spacing="compact">
          <Container size="reading" className="text-center">
            <Reveal trigger="mount" className="flex flex-col items-center">
              <Eyebrow>Order {res.order.number}</Eyebrow>
              <h1 className="mt-5 text-balance font-display text-display font-normal text-ink">
                Thank you. Your order is <em className="font-light italic text-primary">in</em>.
              </h1>
              <p className="mt-5 max-w-xl text-lead text-ink-muted">
                Order {res.order.number}. We've emailed a receipt to {res.order.email}.
              </p>
              <Divider variant="ornament" className="mt-10" />
            </Reveal>
          </Container>
        </Section>
        <Container size="reading" className="py-12 lg:py-16">
          <OrderView order={res.order} viewToken={res.viewToken} />
        </Container>
        <Section tone="sunken" aria-labelledby="next-evening">
          <Container className="grid items-center gap-10 md:grid-cols-2 lg:gap-16">
            <ImageFrame {...lifestyle('custom-photo', '(min-width: 768px) 45vw, 100vw')} aspect="square" elevated />
            <div>
              <SectionHeader
                id="next-evening"
                eyebrow="For your next evening"
                rule
                title={<>Your favourite photo, ready to <em>colour</em></>}
                description="Turn a photo of the two of you, or your dog, into an outline."
              />
              <Link to="/custom" className={cn(buttonClasses({ variant: 'outline', size: 'lg' }), 'mt-8')}>
                See custom outlines
              </Link>
            </div>
          </Container>
        </Section>
      </>
    );
  }
  return (
    <Container size="reading" className="py-section">
      <Card tone="elevated" padding="xl" role="status" aria-live="polite" className="text-center">
        {!timedOut && <ProgressBar hideLabel label="Confirming your payment" className="mx-auto mb-8 max-w-xs" />}
        <h1 className="font-display text-h1 font-normal">{timedOut ? 'Still confirming your payment' : 'Confirming your payment…'}</h1>
        <p className="mx-auto mt-4 max-w-md text-body text-ink-muted">
          {timedOut ? "This is taking longer than usual. You'll get an email as soon as it's confirmed, and you don't need to pay again." : 'This usually takes a few seconds.'}
        </p>
      </Card>
    </Container>
  );
}
