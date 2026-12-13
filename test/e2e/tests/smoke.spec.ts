import { AUTH_COOKIE_NAMES } from './_contract';
import { test, expect, E2E } from '../fixtures';
import { runEmail } from '../fixtures/run';

/** @smoke: the stack is up and wired together. Runs on every PR (test-strategy §4 stage 8). */
test.describe('@smoke stack', () => {
  test('@smoke @mobile storefront loads and reaches the API through the web proxy', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(/Brush/);
    // The M1 skeleton shows a health line; real screens replace it (update this when the home page lands).
    const health = page.getByTestId('health');
    if (await health.count()) await expect(health).toContainText('API ok');
    expect(consoleErrors).toEqual([]);
  });

  test('@smoke API health matches the contract and is not cacheable', async ({ request }) => {
    const res = await request.get(`${E2E.apiUrl}/api/health`);
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe('no-store');
    expect(await res.json()).toMatchObject({ status: 'ok', service: 'api', checks: { database: 'up', redis: 'up' } });
  });

  test('@smoke API sends baseline security headers and no framework banner', async ({ request }) => {
    const h = (await request.get(`${E2E.apiUrl}/api/health`)).headers();
    expect(h['x-powered-by']).toBeUndefined();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['strict-transport-security']).toContain('max-age=');
    expect(h['referrer-policy']).toBeDefined();
  });

  test('@smoke ACC-1 sign-up through the storefront sets HttpOnly, Secure, SameSite=Lax cookies and /me works', async ({ request }) => {
    const email = runEmail('smoke');
    const res = await request.post('/api/auth/signup', { data: { email, password: 'smoke test password' } });
    expect(res.status()).toBe(201);
    const body = await res.text();
    expect(body).not.toMatch(/eyJ/); // no JWT in the body
    const cookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
    for (const name of AUTH_COOKIE_NAMES) {
      const c = cookies.find((v) => v.startsWith(`${name}=`));
      expect(c, name).toBeDefined();
      expect(c).toMatch(/HttpOnly/i);
      expect(c).toMatch(/Secure/i);
      expect(c).toMatch(/SameSite=Lax/i);
    }
    expect(cookies.find((v) => v.startsWith('bb_rt='))).toMatch(/Path=\/api\/auth/);
    const me = await request.get('/api/auth/me');
    expect(me.status()).toBe(200);
    expect((await me.json()).email).toBe(email);
    expect((await request.post('/api/auth/signout')).status()).toBe(204);
    expect((await request.get('/api/auth/me')).status()).toBe(401);
  });

  test('@smoke unknown API route is a JSON 404 in the ApiError shape, no stack', async ({ request }) => {
    const res = await request.get(`${E2E.apiUrl}/api/definitely-not-a-route`);
    expect(res.status()).toBe(404);
    const body = await res.json();
    expect(body).toMatchObject({ statusCode: 404, code: 'not_found' });
    expect(JSON.stringify(body)).not.toMatch(/at \w+ \(|node_modules|prisma/i);
  });
});

test.describe('@smoke fixtures', () => {
  test('@smoke fixtures: customers, staff with TOTP, canaries and the leak scanner all work', async ({ page, customerA, staff, canaries, scanner, request }) => {
    expect(customerA.cookie).toContain('bb_at=');
    const owner = await staff('owner');
    const who = await request.get(`${E2E.apiUrl}/api/admin/whoami`, { headers: { cookie: owner.cookie } });
    expect(who.status()).toBe(200);
    expect(await who.json()).toMatchObject({ role: 'owner', mfa: true });
    expect(canaries.draft.token).toMatch(/^QACANARY-draft-/);
    scanner.forbid(canaries.draft.token, canaries.customA.token);
    await page.goto('/');
  });
});
