import { defineConfig, devices } from '@playwright/test';
import { E2E } from './fixtures/env';

/**
 * Brush & Blush e2e (qa-safety-reviewer). Runs against the already-running compose stack:
 * web http://localhost:5180 (proxies /api), api http://localhost:4100. Nothing here starts or stops Docker.
 *
 *   cd test/e2e && npx playwright test            # everything
 *   cd test/e2e && npx playwright test --grep @smoke
 *
 * Chromium only for now: the API sets `Secure` cookies (COOKIE_SECURE=true) and Chromium accepts Secure
 * cookies on http://localhost, WebKit does not. Mobile profiles (STO-2) use Chromium device emulation.
 */
export default defineConfig({
  testDir: './tests',
  // Under node_modules so the repo-wide ESLint run (root config, default node_modules ignore) skips artefacts.
  outputDir: './node_modules/.cache/pw-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['list'], ['html', { outputFolder: './node_modules/.cache/pw-report', open: 'never' }]],
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  use: {
    baseURL: E2E.webUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
  ],
});
