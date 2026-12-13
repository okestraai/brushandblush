import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { HealthResponse } from '@bb/contracts';
import { Button } from '@bb/ui';
import { fetchHealth } from './api';

/** M1 skeleton for the admin console (M6 builds it out). Staff sign-in always requires TOTP (ADM-11). */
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
    <main className="min-h-screen bg-slate-900 text-slate-100 flex items-center justify-center p-6">
      <section className="max-w-md w-full rounded-2xl bg-slate-800 p-8 space-y-4">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <ShieldCheck aria-hidden className="h-6 w-6 text-emerald-400" /> Brush &amp; Blush Admin
        </h1>
        <p className="text-slate-300">Staff console skeleton. Sign-in with two-factor arrives with Milestone 6.</p>
        <div role="status" aria-live="polite" className="rounded-lg bg-slate-700 p-3 text-sm">
          {error && <span className="text-red-300">API unreachable: {error}</span>}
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
