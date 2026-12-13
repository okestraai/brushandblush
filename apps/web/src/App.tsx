import { useEffect, useState } from 'react';
import { Palette } from 'lucide-react';
import type { HealthResponse } from '@bb/contracts';
import { Button } from '@bb/ui';
import { fetchHealth } from './api';

/** M1 skeleton: proves the SPA builds, styles with Tailwind and reaches the API. UX owns the real screens. */
export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const check = () => {
    setError(null);
    setHealth(null);
    fetchHealth().then(setHealth, (e: Error) => setError(e.message));
  };
  useEffect(check, []);

  return (
    <main className="min-h-screen bg-rose-50 text-stone-800 flex items-center justify-center p-6">
      <section className="max-w-md w-full rounded-2xl bg-white shadow p-8 space-y-4">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Palette aria-hidden className="h-6 w-6 text-rose-500" /> Brush &amp; Blush
        </h1>
        <p className="text-stone-600">At-home colouring kits. Storefront skeleton (Milestone 1).</p>
        <div role="status" aria-live="polite" className="rounded-lg bg-stone-100 p-3 text-sm">
          {error && <span className="text-red-700">API unreachable: {error}</span>}
          {!error && !health && <span>Checking API…</span>}
          {health && (
            <span data-testid="health">
              API {health.status} · db {health.checks.database} · redis {health.checks.redis}
            </span>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={check}>
          Check again
        </Button>
      </section>
    </main>
  );
}
