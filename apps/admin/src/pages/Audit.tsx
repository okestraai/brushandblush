import { Fragment, useCallback, useEffect, useState } from 'react';
import type { AuditRow } from '@bb/contracts';
import { AlertTriangle, ChevronRight, Search } from 'lucide-react';
import { Button, EmptyState, cn } from '@bb/ui';
import { audit } from '../api';
import { shortDateTime } from '../lib/format';
import { PageHeader, Table, TableCard, TableFooter, Td, TextField, Th, rowClass } from '../ui/kit';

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
    <section className="space-y-6">
      <PageHeader title="Audit log" description="Append-only record of every staff action, newest first. Select a row to see what changed." />
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Action starts with" prefix={<Search />} className="w-64" placeholder="design.review" inputClassName="font-mono" value={action} onChange={(e) => setAction(e.target.value)} />
        <TextField label="Subject id" className="w-64" inputClassName="font-mono" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} />
      </div>
      {error && (
        <TableCard>
          <EmptyState tone="error" icon={<AlertTriangle />} title="The audit log didn't load." action={<Button size="sm" onClick={() => load()}>Try again</Button>} />
        </TableCard>
      )}
      <TableCard>
        <Table>
          <thead>
            <tr>
              <Th className="w-8">
                <span className="sr-only">Expand</span>
              </Th>
              <Th>When</Th>
              <Th>Who</Th>
              <Th>Action</Th>
              <Th>Subject</Th>
              <Th numeric>IP</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !error && (
              <tr>
                <Td colSpan={6} className="border-t-0 py-10 text-center text-ink-muted">
                  No entries match.
                </Td>
              </tr>
            )}
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr className={cn(rowClass, 'cursor-pointer', open === r.id && 'bg-rose-50/50')} onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                  <Td className="pr-0">
                    <ChevronRight aria-hidden className={cn('h-4 w-4 text-ink-muted transition-transform duration-base', open === r.id && 'rotate-90')} />
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums text-ink-muted">{shortDateTime(r.at)}</Td>
                  <Td>{r.actorEmail ?? (r.actorId ? r.actorId : 'system')}</Td>
                  <Td>
                    <code className="rounded-[6px] bg-surface-2 px-1.5 py-0.5 font-mono text-micro text-ink">{r.action}</code>
                  </Td>
                  <Td className="text-ink-muted">
                    <span className="text-ink">{r.subjectType}</span>
                    {r.subjectId ? <span className="font-mono text-micro"> · {r.subjectId}</span> : ''}
                  </Td>
                  <Td numeric className="font-mono text-micro text-ink-muted">
                    {r.ip ?? '-'}
                  </Td>
                </tr>
                {open === r.id && (
                  <tr>
                    <td colSpan={6} className="border-t border-line bg-surface-2/60 px-4 py-3">
                      <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-field bg-surface px-4 py-3 font-mono text-micro text-ink shadow-hairline">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </Table>
        {next && (
          <TableFooter className="justify-center">
            <Button size="sm" variant="secondary" onClick={() => load(next)}>
              Older entries
            </Button>
          </TableFooter>
        )}
      </TableCard>
    </section>
  );
}
