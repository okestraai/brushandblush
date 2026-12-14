import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarHeart } from 'lucide-react';
import { Button, Card, Container, EmptyState, cn, focusRing } from '@bb/ui';
import { PageHeader } from '../../layout/PageHeader';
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
      <Container size="reading" className="py-section">
        <h1 className="sr-only">Enquiry sent</h1>
        <EmptyState icon={<CalendarHeart aria-hidden />} title="Thanks, we've got it" description="We'll reply within one business day with options and bulk pricing." />
      </Container>
    );
  }
  const input = cn('mt-2 block min-h-[48px] w-full rounded-field border border-line-strong bg-surface px-4 text-body font-normal shadow-e1', focusRing);
  return (
    <>
    <PageHeader eyebrow="Events & large groups" title={<>Tell us about your <em>event</em></>} description="For more than 30 people we put together an events order with bulk pricing." size="reading" />
    <Container size="reading" className="pb-section pt-10">
      <Card tone="elevated" padding="xl">
      <form onSubmit={submit} className="space-y-5">
        <label className="block text-small font-medium">Your name<input required className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></label>
        <label className="block text-small font-medium">Email<input required type="email" className={input} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></label>
        <label className="block text-small font-medium">How many people?<input required type="number" min={1} inputMode="numeric" className={input} value={form.headCount} onChange={(e) => setForm({ ...form, headCount: Number(e.target.value) })} /></label>
        <label className="block text-small font-medium">Date (optional)<input type="date" className={input} value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} /></label>
        <label className="block text-small font-medium">Anything else?<textarea className={cn("mt-2 block w-full rounded-field border border-line-strong bg-surface p-4 text-body font-normal shadow-e1", focusRing)} rows={4} maxLength={2000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></label>
        <Button type="submit" size="lg" loading={busy}>Send</Button>
        {error && <p role="alert" className="text-small text-danger">{error}</p>}
      </form>
      </Card>
    </Container>
    </>
  );
}
