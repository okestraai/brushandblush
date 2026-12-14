import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CreditCard } from 'lucide-react';
import { Badge, Button, Card, Container } from '@bb/ui';
import { commerceApi, usePageTitle } from '../../lib/commerce';

/** Dev/test only (PAYMENT_DRIVER=mock): stands in for Stripe's hosted page. The API refuses it in production. */
export function TestPaymentPage() {
  usePageTitle('Test payment');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const session = params.get('session') ?? '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (outcome: 'succeed' | 'decline') => {
    setBusy(true);
    try {
      await commerceApi.mockPay(session, outcome);
      navigate(outcome === 'succeed' ? `/order/confirmed?ref=${encodeURIComponent(session)}` : '/checkout');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
      setBusy(false);
    }
  };
  return (
    <Container size="narrow" className="py-section">
      <Card tone="elevated" padding="xl" className="space-y-5">
        <div className="flex items-center justify-between">
          <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
            <CreditCard strokeWidth={1.5} className="h-5 w-5" />
          </span>
          <Badge tone="gold">Test mode</Badge>
        </div>
        <h1 className="font-display text-h2 font-normal">Test payment</h1>
        <p className="text-small text-ink-muted">No real card is charged. This page only exists with the mock payment provider.</p>
        <div className="flex flex-col gap-3 pt-2 sm:flex-row">
          <Button onClick={() => void go('succeed')} loading={busy}>
            Pay (succeeds)
          </Button>
          <Button variant="secondary" onClick={() => void go('decline')} disabled={busy}>
            Decline
          </Button>
        </div>
        {error && <p role="alert" className="text-small text-danger">{error}</p>}
      </Card>
    </Container>
  );
}
