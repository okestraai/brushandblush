import { useCallback, useEffect, useState } from 'react';
import { CUSTOM_ROUTES, type CustomRefusalCode, type UploadCaseDto, type UploadImageUrlDto, type UploadQueueDto } from '@bb/contracts';
import { Badge, Button, Card, EmptyState, Select } from '@bb/ui';

/**
 * ADM-8 upload moderation queue (MOD-13, MOD-14), built by custom-outline-engineer for admin-pipeline to mount
 * (e.g. at /moderation/uploads). Moderators only: the API refuses every other role, the store owner included (G-36).
 *  - The queue never carries image links. A photo is opened on demand for 60 seconds, and each open is audit-logged
 *    with the moderator and IP; the image is dropped from memory when the case closes.
 *  - Legal-hold (MOD-10) cases show metadata only. There is no image button and no decision for them.
 *  - Overdue cases (past the one-business-day promise, EC-OPS-06) are flagged and counted.
 */

const REASONS: Array<{ value: CustomRefusalCode; label: string }> = [
  { value: 'policy', label: 'Photo rules (nudity / sexual)' },
  { value: 'public_figure', label: 'Famous person' },
  { value: 'logo_or_character', label: 'Logo or character' },
  { value: 'artwork', label: "Someone else's artwork" },
  { value: 'screenshot', label: 'Screenshot' },
  { value: 'no_subject', label: 'No clear subject' },
  { value: 'blurry', label: 'Blurry' },
  { value: 'too_dark', label: 'Too dark' },
];

async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(path, {
    credentials: 'include',
    ...rest,
    headers: { Accept: 'application/json', ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: json !== undefined ? JSON.stringify(json) : undefined,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message ?? res.statusText);
  return body as T;
}

export function UploadModerationPage() {
  const [queue, setQueue] = useState<UploadQueueDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<UploadCaseDto | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<UploadQueueDto>(CUSTOM_ROUTES.adminQueue).then(setQueue, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (error) return <EmptyState tone="error" title="Couldn't load the queue" description={error} action={<Button onClick={load}>Try again</Button>} />;
  if (!queue) return <p role="status">Loading…</p>;
  if (open) return <CaseView kase={open} onClose={() => (setOpen(null), load())} />;

  return (
    <section className="space-y-4" aria-labelledby="uq">
      <header className="flex items-baseline justify-between">
        <h1 id="uq" className="text-2xl font-semibold">
          Photo uploads to review
        </h1>
        <p className="text-sm">
          {queue.openCount} open · {queue.overdueCount} overdue
          {queue.oldestOpenHours !== null && ` · oldest ${queue.oldestOpenHours} h`}
        </p>
      </header>
      {queue.overdueCount > 0 && (
        <Card tone="highlight" padding="sm" role="alert">
          {queue.overdueCount} case(s) are past the one-business-day promise. Customers are being told to expect a longer wait.
        </Card>
      )}
      {queue.cases.length === 0 ? (
        <EmptyState title="Nothing to review" />
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th>Case</th>
              <th>Reason</th>
              <th>Age</th>
              <th>Reply by</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {queue.cases.map((c) => (
              <tr key={c.id} className="border-t">
                <td className="py-2 font-mono">{c.id.slice(-8)}</td>
                <td>
                  {c.legalHold ? <Badge tone="danger">Legal hold</Badge> : c.reason}
                  {c.overdue && (
                    <Badge tone="warning" className="ml-2">
                      Overdue
                    </Badge>
                  )}
                </td>
                <td>{c.ageHours} h</td>
                <td>{c.replyBy ? new Date(c.replyBy).toLocaleString() : '—'}</td>
                <td>
                  <Button size="sm" variant="secondary" onClick={() => api<UploadCaseDto>(CUSTOM_ROUTES.adminCase(c.id)).then(setOpen, (e: Error) => setError(e.message))}>
                    Open
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function CaseView({ kase, onClose }: { kase: UploadCaseDto; onClose: () => void }) {
  const [image, setImage] = useState<UploadImageUrlDto | null>(null);
  const [reason, setReason] = useState<CustomRefusalCode>('policy');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!image) return;
    const ms = new Date(image.expiresAt).getTime() - Date.now();
    const t = setTimeout(() => setImage(null), Math.max(ms, 0));
    return () => clearTimeout(t);
  }, [image]);

  const decide = async (decision: 'approve' | 'reject' | 'escalate') => {
    if (decision === 'escalate' && !window.confirm('Escalate as suspected child sexual abuse material? The upload is frozen, the account disabled and a report filed. This cannot be undone here.')) return;
    setBusy(true);
    setError(null);
    try {
      await api(CUSTOM_ROUTES.adminDecision(kase.id), { method: 'POST', json: { decision, refusalCode: decision === 'reject' ? reason : undefined, note: note || undefined } });
      setImage(null);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <button type="button" className="underline" onClick={onClose}>
        ← Back to queue
      </button>
      <h1 className="text-xl font-semibold">Case {kase.id.slice(-8)}</h1>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt>Reason</dt>
        <dd>{kase.reason}</dd>
        <dt>Opened</dt>
        <dd>{new Date(kase.createdAt).toLocaleString()}</dd>
        <dt>Reply by</dt>
        <dd>{kase.replyBy ? new Date(kase.replyBy).toLocaleString() : '—'}</dd>
        {kase.signals && (
          <>
            <dt>Signals</dt>
            <dd className="font-mono text-xs">{JSON.stringify(kase.signals)}</dd>
          </>
        )}
      </dl>
      {kase.legalHold ? (
        <Card tone="sunken">Legal hold (MOD-10). The image is preserved as evidence and cannot be viewed, changed or deleted here. Follow the reporting procedure.</Card>
      ) : (
        <>
          {image ? (
            <figure>
              <img src={image.url} alt="Customer upload under review" className="max-h-[60vh] rounded border" referrerPolicy="no-referrer" />
              <figcaption className="text-xs">This view is logged. The link expires at {new Date(image.expiresAt).toLocaleTimeString()}.</figcaption>
            </figure>
          ) : (
            <Button variant="secondary" onClick={() => api<UploadImageUrlDto>(CUSTOM_ROUTES.adminImage(kase.id), { method: 'POST' }).then(setImage, (e: Error) => setError(e.message))}>
              View photo (logged, 60 seconds)
            </Button>
          )}
          <label className="block text-sm">
            Note (optional, staff only)
            <textarea className="mt-1 w-full rounded border p-2 text-ink" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="flex flex-wrap items-end gap-3">
            <Button loading={busy} onClick={() => void decide('approve')}>
              Approve
            </Button>
            <Select label="Reason the customer sees" value={reason} onChange={(e) => setReason(e.target.value as CustomRefusalCode)} options={REASONS} />
            <Button variant="secondary" loading={busy} onClick={() => void decide('reject')}>
              Refuse
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void decide('escalate')}>
              Escalate (suspected CSAM)
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
