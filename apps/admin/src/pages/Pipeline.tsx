import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, formatCents } from '@bb/ui';
import { seedRuns, type SeedRunRow } from '../api';
import { shortDateTime } from '../lib/format';

/** SEED-4 / SEED-5: seeding runs with cost and counts. Runs start from the CLI (`npm run pipeline -- run ...`). */
export function PipelinePage() {
  const [rows, setRows] = useState<SeedRunRow[] | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    setError(false);
    seedRuns().then(setRows, () => setError(true));
  }, []);
  useEffect(load, [load]);
  if (error) return <EmptyState tone="error" title="Runs didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />;
  if (!rows) return <p className="text-ink-muted">Loading…</p>;
  return (
    <section>
      <h1 className="font-display text-2xl mb-1">Pipeline runs</h1>
      <p className="text-sm text-ink-muted mb-3">
        Start or resume a run with <code>npm run pipeline -- run --collection couples --category at-the-beach</code> or <code>resume &lt;runId&gt;</code>. Seeded designs land in the review queue.
      </p>
      {rows.length === 0 && <EmptyState title="No runs yet." />}
      {rows.length > 0 && (
        <table className="w-full text-sm bg-surface rounded-xl border border-line">
          <thead className="text-left text-ink-muted">
            <tr>
              <th className="p-2">Run</th>
              <th>Status</th>
              <th>Loaded</th>
              <th>Passed / generated</th>
              <th>Skipped</th>
              <th>Failed</th>
              <th>Cost / cap</th>
              <th>Started</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const t = r.report?.totals;
              return (
                <tr key={r.id} className="border-t border-line">
                  <td className="p-2">
                    <span className="font-mono text-xs">{r.id}</span>
                    <br />
                    <span className="text-xs text-ink-muted">{r.scope}</span>
                  </td>
                  <td>
                    <Badge tone={r.status === 'completed' ? 'success' : r.status === 'failed' ? 'danger' : r.status === 'stopped' ? 'warning' : 'info'}>{r.status}</Badge>
                  </td>
                  <td>{t?.loaded ?? '-'}</td>
                  <td>{t ? `${t.candidatesPassed} / ${t.candidatesGenerated}` : '-'}</td>
                  <td>{t?.skipped ?? '-'}</td>
                  <td>{t?.failed ?? '-'}</td>
                  <td>
                    {formatCents(r.costCents)} / {r.costCapCents ? formatCents(r.costCapCents) : 'no cap'}
                  </td>
                  <td>{shortDateTime(r.startedAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
