import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, EmptyState, useToast } from '@bb/ui';
import { ApiError, putSetting, settings, type SettingView } from '../api';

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
      toast.show({ title: `Saved ${r.definition.label}. Logged.` });
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not save', tone: 'error' });
    }
  };

  if (error) return <EmptyState tone="error" title="Settings didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />;
  if (!rows) return <p className="text-ink-muted">Loading…</p>;
  return (
    <section>
      <h1 className="font-display text-2xl mb-1">Settings</h1>
      <p className="text-sm text-ink-muted mb-3">Secrets (API keys) are never stored here; they live in the server environment.</p>
      <input aria-label="Filter settings" placeholder="Filter settings" className="h-10 w-80 rounded-lg border border-line-strong px-3 mb-4" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {groups.map(([group, list]) => (
        <div key={group} className="mb-6">
          <h2 className="font-display text-lg mb-2">{group}</h2>
          <ul className="bg-surface border border-line rounded-xl divide-y divide-line">
            {list.map((r) => (
              <li key={r.key} className="p-3 flex gap-4 items-center text-sm">
                <div className="flex-1">
                  <p className="font-medium">
                    {r.definition.label} {r.isDefault && <Badge>default</Badge>}
                  </p>
                  <p className="text-xs text-ink-muted">{r.definition.description}</p>
                  <p className="text-xs text-ink-muted font-mono">{r.key}</p>
                </div>
                {r.definition.type === 'boolean' ? (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={Boolean(r.value)} onChange={(e) => void save(r, e.target.checked)} /> {r.value ? 'On' : 'Off'}
                  </label>
                ) : (
                  <input
                    aria-label={r.definition.label}
                    defaultValue={String(r.value)}
                    inputMode={r.definition.type === 'integer' ? 'numeric' : undefined}
                    className="w-64 h-9 rounded border border-line-strong px-2"
                    onBlur={(e) => {
                      const v = r.definition.type === 'integer' ? Number(e.target.value) : e.target.value;
                      if (v !== r.value) void save(r, v);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
