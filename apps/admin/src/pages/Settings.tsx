import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Search } from 'lucide-react';
import { Badge, Button, EmptyState, cn, useToast } from '@bb/ui';
import { ApiError, putSetting, settings, type SettingView } from '../api';
import { Notice, PageHeader, PageSkeleton, Switch, TableCard, TextField, fieldBase } from '../ui/kit';

/** Owner settings and feature switches, rendered from the registry definitions (validated and logged by the API). */
export function SettingsPage() {
  const toast = useToast();
  const [rows, setRows] = useState<SettingView[] | null>(null);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState('');
  const load = useCallback(() => {
    setError(false);
    settings().then(setRows, () => setError(true));
  }, []);
  useEffect(load, [load]);
  const groups = useMemo(() => {
    const m = new Map<string, SettingView[]>();
    for (const r of rows ?? []) {
      if (filter && !`${r.key} ${r.definition.label}`.toLowerCase().includes(filter.toLowerCase())) continue;
      m.set(r.definition.group, [...(m.get(r.definition.group) ?? []), r]);
    }
    return [...m.entries()];
  }, [rows, filter]);

  const save = async (r: SettingView, value: unknown) => {
    try {
      await putSetting(r.key, value);
      toast.show({ title: `Saved ${r.definition.label}. Logged.`, tone: 'success' });
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not save', tone: 'error' });
    }
  };

  if (error)
    return (
      <TableCard>
        <EmptyState tone="error" icon={<AlertTriangle />} title="Settings didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />
      </TableCard>
    );
  if (!rows) return <PageSkeleton label="Loading settings" />;
  const slug = (g: string) => `set-${g.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section className="space-y-8">
      <PageHeader
        title="Settings"
        description="Values are validated by the server and every change is logged. Text and number fields save when you leave them."
        actions={<TextField label="Filter settings" hideLabel prefix={<Search />} placeholder="Filter settings" className="w-72" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      />
      <Notice tone="info" title="Secrets are not stored here">
        API keys live in the server environment, never in these settings.
      </Notice>

      <div className="grid gap-8 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Setting groups" className="hidden lg:block">
          <ul className="sticky top-20 space-y-0.5 text-small">
            {groups.map(([g, list]) => (
              <li key={g}>
                <a href={`#/settings`} onClick={(e) => (e.preventDefault(), document.getElementById(slug(g))?.scrollIntoView({ behavior: 'smooth', block: 'start' }))} className="flex items-center justify-between rounded-[10px] px-3 py-2 text-ink-muted transition-colors hover:bg-surface hover:text-ink">
                  <span className="truncate">{g}</span>
                  <span className="text-micro tabular-nums">{list.length}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-8">
          {groups.length === 0 && (
            <TableCard>
              <EmptyState title="No settings match." description="Try another word, or clear the filter." />
            </TableCard>
          )}
          {groups.map(([group, list]) => (
            <section key={group} id={slug(group)} aria-labelledby={`${slug(group)}-h`} className="scroll-mt-20 rounded-card border border-line/80 bg-surface shadow-e1">
              <header className="border-b border-line px-5 py-4">
                <h2 id={`${slug(group)}-h`} className="font-display text-h3 font-normal">
                  {group}
                </h2>
              </header>
              <ul className="divide-y divide-line">
                {list.map((r) => (
                  <li key={r.key} className="grid items-center gap-4 px-5 py-4 md:grid-cols-[minmax(0,1fr)_18rem]">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-small font-medium text-ink">
                        {r.definition.label}
                        {r.isDefault && (
                          <Badge casing="text" tone="neutral">
                            Default
                          </Badge>
                        )}
                      </p>
                      <p className="mt-0.5 text-small text-ink-muted">{r.definition.description}</p>
                      <p className="mt-1 font-mono text-micro text-ink-muted/90">{r.key}</p>
                    </div>
                    <div className="md:justify-self-end">
                      {r.definition.type === 'boolean' ? (
                        <Switch label={r.value ? 'On' : 'Off'} checked={Boolean(r.value)} onChange={(v) => void save(r, v)} />
                      ) : (
                        <input
                          aria-label={r.definition.label}
                          defaultValue={String(r.value)}
                          inputMode={r.definition.type === 'integer' ? 'numeric' : undefined}
                          className={cn(fieldBase, 'min-h-[40px] w-72 text-small', r.definition.type === 'integer' && 'text-right tabular-nums')}
                          onBlur={(e) => {
                            const v = r.definition.type === 'integer' ? Number(e.target.value) : e.target.value;
                            if (v !== r.value) void save(r, v);
                          }}
                        />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
