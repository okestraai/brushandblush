import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Palette } from 'lucide-react';
import type { HealthResponse } from '@bb/contracts';
import { Button } from '@bb/ui';
import { fetchHealth } from './api';
import { catalogRoutes } from './pages/catalog/routes';
import { Layout } from './layout/Layout';
import { commerceRoutes } from './pages/commerce-routes';
import { customRoutes } from './pages/custom/routes';

/**
 * Routes. Layout / nav belong to commerce-engineer (wrap these in a layout route); other lanes append routes only.
 * catalog-gate (2026-12-13): added the router with the catalog routes; the M1 health check moved to /status.
 */
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* commerce-engineer: storefront layout (header, menu, cart badge, footer, ToastProvider) wraps every route. */}
        <Route element={<Layout />}>
          {catalogRoutes()}
          {commerceRoutes()}
          {customRoutes()}
          <Route path="status" element={<HealthCheck />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

/** M1 skeleton: proves the SPA builds, styles with Tailwind and reaches the API. UX owns the real screens. */
export function HealthCheck() {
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
