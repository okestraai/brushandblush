import { useCallback, useEffect, useState } from 'react';
import { CUSTOM_ROUTES, type CustomRefusalCode, type UploadCaseDto, type UploadImageUrlDto, type UploadQueueDto } from '@bb/contracts';
import { AlertTriangle, ArrowLeft, Clock, Eye, EyeOff, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, Dialog, EmptyState, RichSelect, cn, focusRing } from '@bb/ui';
import { Table, TableCard, TableSkeleton, Td, TextArea, Th, rowClass } from '../ui/kit';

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

  if (error)
    return (
      <TableCard>
        <EmptyState tone="error" icon={<AlertTriangle />} title="Couldn't load the queue" description={error} action={<Button size="sm" onClick={load}>Try again</Button>} />
      </TableCard>
    );
  if (!queue)
    return (
      <div role="status">
        <span className="sr-only">Loading…</span>
        <TableSkeleton label="Loading uploads" cols={5} />
      </div>
    );
  if (open) return <CaseView kase={open} onClose={() => (setOpen(null), load())} />;

  return (
    <section className="space-y-6" aria-labelledby="uq">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="uq" className="font-display text-h2 font-normal text-ink">
            Photo uploads to review
          </h1>
          <p className="mt-1.5 text-small text-ink-muted">Oldest first. No thumbnails in the list; opening a photo is logged.</p>
        </div>
        <dl className="flex gap-2 text-small">
          {[
            ['Open', queue.openCount, 'neutral'],
            ['Overdue', queue.overdueCount, queue.overdueCount ? 'warning' : 'neutral'],
            ...(queue.oldestOpenHours !== null ? [['Oldest', `${queue.oldestOpenHours} h`, 'neutral']] : []),
          ].map(([k, v, tone]) => (
            <div key={k as string} className="rounded-field border border-line/80 bg-surface px-3 py-1.5 shadow-e1">
              <dt className="text-micro text-ink-muted">{k}</dt>
              <dd className={cn('font-display text-[1.25rem] leading-tight tabular-nums', tone === 'warning' ? 'text-warning' : 'text-ink')}>{v}</dd>
            </div>
          ))}
        </dl>
      </header>
      {queue.overdueCount > 0 && (
        <Card tone="highlight" padding="sm" role="alert" className="flex items-start gap-3 text-small">
          <Clock aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          {queue.overdueCount} case(s) are past the one-business-day promise. Customers are being told to expect a longer wait.
        </Card>
      )}
      {queue.cases.length === 0 ? (
        <TableCard>
          <EmptyState icon={<ShieldCheck />} title="Nothing to review" description="Uncertain uploads land here." />
        </TableCard>
      ) : (
        <TableCard>
          <Table>
            <thead>
              <tr>
                <Th>Case</Th>
                <Th>Reason</Th>
                <Th numeric>Age</Th>
                <Th numeric>Reply by</Th>
                <Th className="w-24">
                  <span className="sr-only">Open</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {queue.cases.map((c) => (
                <tr key={c.id} className={rowClass}>
                  <Td className="font-mono text-micro">{c.id.slice(-8)}</Td>
                  <Td>
                    <span className="flex flex-wrap items-center gap-2">
                      {c.legalHold ? (
                        <Badge casing="text" tone="danger">
                          Legal hold
                        </Badge>
                      ) : (
                        c.reason
                      )}
                      {c.overdue && (
                        <Badge casing="text" tone="warning">
                          Overdue
                        </Badge>
                      )}
                    </span>
                  </Td>
                  <Td numeric className={c.overdue ? 'font-medium text-warning' : undefined}>
                    {c.ageHours} h
                  </Td>
                  <Td numeric className="whitespace-nowrap text-ink-muted">
                    {c.replyBy ? new Date(c.replyBy).toLocaleString() : '—'}
                  </Td>
                  <Td className="text-right">
                    <Button size="sm" variant="secondary" onClick={() => api<UploadCaseDto>(CUSTOM_ROUTES.adminCase(c.id)).then(setOpen, (e: Error) => setError(e.message))}>
                      Open
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableCard>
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
  const [confirmEscalate, setConfirmEscalate] = useState(false);

  useEffect(() => {
    if (!image) return;
    const ms = new Date(image.expiresAt).getTime() - Date.now();
    const t = setTimeout(() => setImage(null), Math.max(ms, 0));
    return () => clearTimeout(t);
  }, [image]);

  const decide = async (decision: 'approve' | 'reject' | 'escalate') => {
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
    <section className="space-y-6">
      <button type="button" className={cn('inline-flex items-center gap-1.5 rounded-sm text-small text-ink-muted transition-colors hover:text-ink', focusRing)} onClick={onClose}>
        <ArrowLeft aria-hidden className="h-4 w-4" /> Back to queue
      </button>
      <h1 className="font-display text-h2 font-normal text-ink">
        Case <span className="font-mono text-[0.8em]">{kase.id.slice(-8)}</span>
      </h1>
      <div className="grid items-start gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-7">
          {kase.legalHold ? (
            <Card tone="sunken" className="flex items-start gap-3 text-small">
              <Lock aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              Legal hold (MOD-10). The image is preserved as evidence and cannot be viewed, changed or deleted here. Follow the reporting procedure.
            </Card>
          ) : image ? (
            <figure className="rounded-card border border-line/80 bg-surface p-4 shadow-e1">
              <img src={image.url} alt="Customer upload under review" draggable={false} className="mx-auto max-h-[60vh] rounded-image" referrerPolicy="no-referrer" />
              <figcaption className="mt-3 flex items-center gap-2 text-micro text-ink-muted">
                <Eye aria-hidden className="h-3.5 w-3.5" />
                This view is logged. The link expires at {new Date(image.expiresAt).toLocaleTimeString()}.
              </figcaption>
            </figure>
          ) : (
            <div className="flex min-h-[18rem] flex-col items-center justify-center gap-4 rounded-card border border-dashed border-line-strong/50 bg-surface-2 p-8 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface text-ink-muted shadow-e1">
                <EyeOff aria-hidden className="h-5 w-5" />
              </span>
              <p className="max-w-sm text-small text-ink-muted">The photo is hidden. Viewing it is logged with your name and IP (MOD-14).</p>
              <Button variant="secondary" size="sm" leadingIcon={<Eye />} onClick={() => api<UploadImageUrlDto>(CUSTOM_ROUTES.adminImage(kase.id), { method: 'POST' }).then(setImage, (e: Error) => setError(e.message))}>
                View photo (logged, 60 seconds)
              </Button>
            </div>
          )}
        </div>

        <aside className="space-y-6 xl:col-span-5">
          <div className="rounded-card border border-line/80 bg-surface p-5 shadow-e1">
            <h2 className="font-display text-h3 font-normal">Case details</h2>
            <dl className="mt-4 grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2.5 text-small">
              <dt className="text-ink-muted">Reason</dt>
              <dd>{kase.reason}</dd>
              <dt className="text-ink-muted">Opened</dt>
              <dd>{new Date(kase.createdAt).toLocaleString()}</dd>
              <dt className="text-ink-muted">Reply by</dt>
              <dd>{kase.replyBy ? new Date(kase.replyBy).toLocaleString() : '—'}</dd>
              {kase.signals && (
                <>
                  <dt className="text-ink-muted">Signals</dt>
                  <dd className="break-all rounded-[6px] bg-surface-2 px-2 py-1 font-mono text-micro">{JSON.stringify(kase.signals)}</dd>
                </>
              )}
            </dl>
          </div>

          {!kase.legalHold && (
            <div className="rounded-card border border-line/80 bg-surface shadow-e1">
              <div className="border-b border-line px-5 py-4">
                <h2 className="font-display text-h3 font-normal">Decision</h2>
              </div>
              <div className="space-y-4 px-5 py-5">
                <TextArea label="Note (optional, staff only)" maxLength={1000} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
                <Button fullWidth size="sm" loading={busy} onClick={() => void decide('approve')}>
                  Approve
                </Button>
                <div className="flex items-end gap-2 border-t border-line pt-4">
                  <RichSelect size="sm" className="flex-1" label="Reason the customer sees" value={reason} onValueChange={(v) => setReason(v as CustomRefusalCode)} options={REASONS} />
                  <Button variant="secondary" size="sm" loading={busy} onClick={() => void decide('reject')}>
                    Refuse
                  </Button>
                </div>
                <div className="border-t border-line pt-4">
                  <Button variant="danger" size="sm" fullWidth loading={busy} leadingIcon={<ShieldAlert />} onClick={() => setConfirmEscalate(true)}>
                    Escalate (suspected CSAM)
                  </Button>
                </div>
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-small font-medium text-danger">
              {error}
            </p>
          )}
        </aside>
      </div>

      <Dialog
        open={confirmEscalate}
        size="sm"
        role="alertdialog"
        title="Escalate as suspected child sexual abuse material?"
        description="The upload is frozen, the account disabled and a report filed. This cannot be undone here."
        onClose={() => setConfirmEscalate(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmEscalate(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmEscalate(false);
                void decide('escalate');
              }}
            >
              Escalate and freeze
            </Button>
          </>
        }
      />
    </section>
  );
}
