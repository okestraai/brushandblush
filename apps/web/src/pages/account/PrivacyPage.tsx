import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { Button, Card, Container, EmptyState, Sheet, buttonClasses } from '@bb/ui';
import { AccountShell } from '../../layout/PageHeader';
import { commerceApi, usePageTitle } from '../../lib/commerce';
import { HttpError } from '../../lib/http';

/** ACC-4: delete my account (`POST /api/account/delete {confirm:true}`); 409 `open_orders` explains what is pending. */
export function PrivacyPage() {
  usePageTitle('Privacy');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'deleted' | 'open_orders' | 'staff_account' | 'error' | 'signed_out' | null>(null);
  const del = async () => {
    setBusy(true);
    try {
      await commerceApi.deleteAccount();
      setResult('deleted');
    } catch (e) {
      setResult(e instanceof HttpError ? (e.code === 'open_orders' ? 'open_orders' : e.code === 'staff_account' ? 'staff_account' : e.status === 401 ? 'signed_out' : 'error') : 'error');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };
  if (result === 'deleted') {
    return (
      <Container size="reading" className="py-section">
        <h1 className="sr-only">Account deleted</h1>
        <EmptyState
          icon={<ShieldCheck aria-hidden />}
          headingLevel={2}
          title="Your account is deleted"
          description="We've removed your account and signed you out. Order records we must keep for tax are kept without your profile."
          action={
            <Link to="/" className={buttonClasses({ variant: 'secondary' })}>
              Back to the shop
            </Link>
          }
        />
      </Container>
    );
  }
  return (
    <AccountShell title={<>Privacy &amp; <em>data</em></>} description="Your photos and details are yours. Here’s how to remove them.">
      <Card padding="lg" as="section" className="max-w-reading space-y-4">
        <h2 className="font-display text-h3 font-normal">Delete my account</h2>
        <p className="text-body text-ink-muted">This removes your account, saved addresses, wishlist and custom designs. It can't be undone.</p>
        {result === 'open_orders' && (
          <p role="alert" className="text-small text-warning">
            You have an order that's still on its way. You can delete your account once it has been delivered. <Link to="/account/orders" className="font-medium underline underline-offset-4">See your orders</Link>
          </p>
        )}
        {result === 'staff_account' && <p role="alert" className="text-small text-danger">Staff accounts are removed by the store owner, not from here.</p>}
        {result === 'signed_out' && <p role="alert" className="text-small text-danger">Sign in again to delete your account.</p>}
        {result === 'error' && <p role="alert" className="text-small text-danger">Something went wrong. Please try again.</p>}
        <Button variant="danger" onClick={() => setConfirming(true)}>
          Delete my account
        </Button>
      </Card>
      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Delete your account?"
        description="Your account, addresses, wishlist and custom designs will be removed. This can't be undone."
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" fullWidth onClick={() => setConfirming(false)}>
              Keep my account
            </Button>
            <Button variant="danger" fullWidth loading={busy} onClick={() => void del()}>
              Delete it
            </Button>
          </div>
        }
      >
        <span />
      </Sheet>
    </AccountShell>
  );
}
