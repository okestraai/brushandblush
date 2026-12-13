# test/e2e (qa-safety-reviewer)

Two suites live here. Neither is part of the root `npm test`.

| Suite | What | Run |
|-------|------|-----|
| Playwright (`tests/`, `fixtures/`) | Flows against the running compose stack (web :5180, api :4100) | `cd test/e2e && npm install && npx playwright test` (`--grep @smoke` for the smoke set) |
| QA findings (`api/*.qa.test.ts`) | vitest + Nest test app on `brushblush_test`; each test encodes a review finding and **fails until fixed** | `node scripts/bin.cjs vitest run --config test/e2e/vitest.qa.config.ts` (repo root) |

This folder has its own `package.json` / `node_modules` (Playwright 1.66, Chromium) so the root lockfile is untouched.
Fixtures reuse the root workspace's Prisma client, `bcryptjs` and `otplib`.

## Fixtures for your flows (`fixtures/index.ts`)

```ts
import { test, expect, E2E } from '../fixtures';

test('CHK-7 guest checkout', async ({ page, customerA, signedInAs, staff, canaries, scanner }) => {
  await signedInAs(customerA);            // real session cookies from the sign-up API
  const owner = await staff('owner');     // TOTP enrolled through the API; owner.cookie for API calls
  scanner.forbid(canaries.customA.token); // fails the test if it appears in any response or request
  await page.goto('/');
});
```

- Every row a run creates carries the run ID (`.run.json`): emails `qa-e2e.<run>.*@example.test`, canary slugs
  `qacanary-<kind>-<run>-*`. Global teardown deletes exactly those. Seeded rows are never touched.
- Staff users can't be deleted yet (review-M1 M1-F03b); teardown reports how many were left.
- The compose `web` and `api` containers run built output: rebuild them to test code that isn't in the image yet.
  Tests that need a route skip with a note when the route isn't deployed, rather than passing vacuously.
- Name tests with requirement / edge-case IDs (`EC-CHK-02 PAY-1 ...`). Tag `@smoke` for the PR smoke set and
  `@mobile` to also run on the Pixel 7 profile.
