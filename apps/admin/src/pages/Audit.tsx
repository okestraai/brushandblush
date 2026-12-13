import { Fragment, useCallback, useEffect, useState } from 'react';
import type { AuditRow } from '@bb/contracts';
import { Button, EmptyState } from '@bb/ui';
import { audit } from '../api';
import { shortDateTime } from '../lib/format';

/** ADM-10 audit log viewer (owner): who did what and when, newest first, append-only. */
export function AuditPage() {
  const [action, setAction] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(
    (before?: string) => {
      setError(false);
      audit({ action: action || undefined, subjectId: subjectId || undefined, before }).then(
        (r) => {
          setRows((prev) => (before ? [...prev, ...r.items] : r.items));
          setNext(r.nextBefore);
        },
        () => setError(true),
      );
    },
    [action, subjectId],
  );
  useEffect(() => load(), [load]);

  return (
    <section>
      <h1 className="font-display text-2xl mb-3">Audit log</h1>
      <div className="flex gap-2 items-end text-sm mb-3">
        <label className="font-medium">
          Action starts with
          <input className="block mt-1 h-10 w-56 rounded-lg border border-line-strong px-3" placeholder="design.review" value={action} onChange={(e) => setAction(e.target.value)} />
        </label>
        <label className="font-medium">
          Subject id
          <input className="block mt-1 h-10 w-56 rounded-lg border border-line-strong px-3" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} />
        </label>
      </div>
      {error && <EmptyState tone="error" title="The audit log didn't load." action={<Button size="sm" onClick={() => load()}>Try again</Button>} />}
      <table className="w-full text-sm bg-surface rounded-xl border border-line">
        <thead className="text-left text-ink-muted">
          <tr>
            <th className="p-2">When</th>
            <th>Who</th>
            <th>Action</th>
            <th>Subject</th>
            <th>IP</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.id}>
              <tr className="border-t border-line cursor-pointer hover:bg-surface-2" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <td className="p-2 whitespace-nowrap">{shortDateTime(r.at)}</td>
                <td>{r.actorEmail ?? (r.actorId ? r.actorId : 'system')}</td>
                <td className="font-mono">{r.action}</td>
                <td>
                  {r.subjectType}
                  {r.subjectId ? ` · ${r.subjectId}` : ''}
                </td>
                <td>{r.ip ?? '-'}</td>
              </tr>
              {open === r.id && (
                <tr className="bg-surface-2">
                  <td colSpan={5} className="p-2">
                    <pre className="text-xs whitespace-pre-wrap">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {next && (
        <Button className="mt-2" size="sm" variant="secondary" onClick={() => load(next)}>
          Older entries
        </Button>
      )}
    </section>
  );
}
