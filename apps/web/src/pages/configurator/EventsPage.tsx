import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Card } from '@bb/ui';
import { commerceApi, usePageTitle } from '../../lib/commerce';

/** Events enquiry (CFG-7, EC-CART-06): more than 30 people. Stored and emailed to support and the customer. */
export function EventsPage() {
  usePageTitle('Plan an event');
  const [params] = useSearchParams();
  const [form, setForm] = useState({ name: '', email: '', headCount: Number(params.get('people')) || 31, eventDate: '', message: '' });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await commerceApi.enquiry({ name: form.name, email: form.email, headCount: form.headCount, eventDate: form.eventDate || undefined, designId: params.get('design') ?? undefined, message: form.message });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <Card padding="lg">
          <h1 className="font-display text-h2">Thanks, we've got it</h1>
          <p className="mt-2 text-body">We'll reply within one business day with options and bulk pricing.</p>
        </Card>
      </div>
    );
  }
  const input = 'min-h-tap w-full rounded-control border border-line-strong bg-surface px-4';
  return (
    <div className="mx-auto max-w-xl space-y-4 p-6">
      <h1 className="font-display text-h1">Tell us about your event</h1>
      <p className="text-body text-ink-muted">For more than 30 people we put together an events order with bulk pricing.</p>
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-small font-medium">Your name<input required className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></label>
        <label className="block text-small font-medium">Email<input required type="email" className={input} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></label>
        <label className="block text-small font-medium">How many people?<input required type="number" min={1} inputMode="numeric" className={input} value={form.headCount} onChange={(e) => setForm({ ...form, headCount: Number(e.target.value) })} /></label>
        <label className="block text-small font-medium">Date (optional)<input type="date" className={input} value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} /></label>
        <label className="block text-small font-medium">Anything else?<textarea className="w-full rounded-card border border-line-strong bg-surface p-3" rows={4} maxLength={2000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></label>
        <Button type="submit" loading={busy}>Send</Button>
        {error && <p role="alert" className="text-small text-danger">{error}</p>}
      </form>
    </div>
  );
}
