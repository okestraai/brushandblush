import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Terminal, Workflow } from 'lucide-react';
import { Badge, Button, EmptyState, formatCents } from '@bb/ui';
import { seedRuns, type SeedRunRow } from '../api';
import { shortDateTime } from '../lib/format';
import { PageHeader, Table, TableCard, TableSkeleton, Td, Th, rowClass } from '../ui/kit';
import { runTone, statusText } from '../ui/status';

/** SEED-4 / SEED-5: seeding runs with cost and counts. Runs start from the CLI (`npm run pipeline -- run ...`). */
export function PipelinePage() {
  const [rows, setRows] = useState<SeedRunRow[] | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    setError(false);
    seedRuns().then(setRows, () => setError(true));
  }, []);
  useEffect(load, [load]);
  return (
    <section className="space-y-6">
      <PageHeader title="Pipeline runs" description="Seeded designs land in the review queue. Runs are started and resumed from the command line." />
      <div className="flex items-start gap-3 rounded-card bg-surface-2 px-4 py-3 text-small text-ink-muted">
        <Terminal aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-ink" />
        <p>
          Start or resume a run with <code className="rounded-[6px] bg-surface px-1.5 py-0.5 font-mono text-micro text-ink shadow-hairline">npm run pipeline -- run --collection couples --category at-the-beach</code> or{' '}
          <code className="rounded-[6px] bg-surface px-1.5 py-0.5 font-mono text-micro text-ink shadow-hairline">resume &lt;runId&gt;</code>.
        </p>
      </div>
      {error && (
        <TableCard>
          <EmptyState tone="error" icon={<AlertTriangle />} title="Runs didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />
        </TableCard>
      )}
      {!error && !rows && <TableSkeleton label="Loading runs" cols={8} />}
      {rows && rows.length === 0 && (
        <TableCard>
          <EmptyState icon={<Workflow />} title="No runs yet." description="Runs you start from the CLI show up here with their costs." />
        </TableCard>
      )}
      {rows && rows.length > 0 && (
        <TableCard>
          <Table>
            <thead>
              <tr>
                <Th>Run</Th>
                <Th>Status</Th>
                <Th numeric>Loaded</Th>
                <Th numeric>Passed / generated</Th>
                <Th numeric>Skipped</Th>
                <Th numeric>Failed</Th>
                <Th numeric>Cost / cap</Th>
                <Th numeric>Started</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const t = r.report?.totals;
                return (
                  <tr key={r.id} className={rowClass}>
                    <Td>
                      <span className="block font-medium">{r.scope}</span>
                      <span className="block font-mono text-micro text-ink-muted">{r.id}</span>
                    </Td>
                    <Td>
                      <Badge casing="text" tone={runTone(r.status)}>
                        {statusText(r.status)}
                      </Badge>
                    </Td>
                    <Td numeric>{t?.loaded ?? '-'}</Td>
                    <Td numeric>{t ? `${t.candidatesPassed} / ${t.candidatesGenerated}` : '-'}</Td>
                    <Td numeric>{t?.skipped ?? '-'}</Td>
                    <Td numeric className={t?.failed ? 'text-danger' : undefined}>
                      {t?.failed ?? '-'}
                    </Td>
                    <Td numeric className="whitespace-nowrap">
                      {formatCents(r.costCents)} <span className="text-ink-muted">/ {r.costCapCents ? formatCents(r.costCapCents) : 'no cap'}</span>
                    </Td>
                    <Td numeric className="whitespace-nowrap text-ink-muted">
                      {shortDateTime(r.startedAt)}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableCard>
      )}
    </section>
  );
}
