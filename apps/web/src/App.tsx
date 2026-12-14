import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import type { HealthResponse } from '@bb/contracts';
import { Button, Card, Container, Eyebrow, MotionProvider, Section, ToastProvider, TooltipProvider } from '@bb/ui';
import { fetchHealth } from './api';
import { catalogRoutes } from './pages/catalog/routes';
import { Layout } from './layout/Layout';
import { ScrollToTop } from './layout/ScrollToTop';
import { commerceRoutes } from './pages/commerce-routes';
import { customRoutes } from './pages/custom/routes';
import { kitsRoutes } from './pages/kits/routes';

/**
 * Routes. Layout / nav belong to commerce-engineer (wrap these in a layout route); other lanes append routes only.
 * catalog-gate (2026-12-13): added the router with the catalog routes; the M1 health check moved to /status.
 * frontend (2026-12-13, brand-v2 §0.2): MotionProvider (reduced motion) › TooltipProvider › ToastProvider wrap every route.
 */
export function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <MotionProvider>
        <TooltipProvider>
          <ToastProvider>
            <Routes>
              <Route element={<Layout />}>
                {catalogRoutes()}
                {commerceRoutes()}
                {customRoutes()}
                {kitsRoutes()}
                <Route path="status" element={<HealthCheck />} />
              </Route>
            </Routes>
          </ToastProvider>
        </TooltipProvider>
      </MotionProvider>
    </BrowserRouter>
  );
}

/** M1 skeleton: proves the SPA builds, styles with Tailwind and reaches the API. */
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
    <Section tone="blush">
      <Container size="narrow">
        <Card tone="elevated" padding="xl" className="space-y-5">
          <Eyebrow rule>System status</Eyebrow>
          <h1 className="font-display text-h2 font-normal">Brush &amp; Blush</h1>
          <p className="text-ink-muted">At-home colouring kits. Storefront health check.</p>
          <div role="status" aria-live="polite" className="rounded-field bg-surface-2 p-3 text-small">
            {error && <span className="text-danger">API unreachable: {error}</span>}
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
        </Card>
      </Container>
    </Section>
  );
}
