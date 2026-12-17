import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers';

/**
 * PAY-1 pre-launch: PAYMENT_DRIVER=none runs the store with no payment account. Checkout stays closed whatever the
 * admin switch says, and no webhook route accepts events (DECISIONS 2026-12-16).
 */
describe('PAY-1 PAYMENT_DRIVER=none (store live, checkout closed)', () => {
  let t: TestApp;
  const before = process.env.PAYMENT_DRIVER;

  beforeAll(async () => {
    process.env.PAYMENT_DRIVER = 'none';
    t = await createTestApp();
  });
  afterAll(async () => {
    await t?.close();
    if (before === undefined) delete process.env.PAYMENT_DRIVER;
    else process.env.PAYMENT_DRIVER = before;
  });

  it('PAY-1 the checkout quote reports payments off even with the PAYMENTS_ENABLED switch on', async () => {
    const res = await t.http().post('/api/checkout/quote').send({ email: 'buyer@example.test', destinations: [] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.paymentsEnabled).toBe(false);
    expect(res.body.ready).toBe(false);
  });

  it('PAY-1 starting a checkout is refused with 503 payments_paused', async () => {
    const res = await t.http().post('/api/checkout/sessions').send({ email: 'buyer@example.test', destinations: [], expectedTotalCents: 0, acceptDownloadTerms: true });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('payments_paused');
  });

  it('PAY-1 CHK-7 no payment webhook is accepted', async () => {
    for (const p of ['none', 'stripe', 'mock']) {
      await t.http().post(`/api/webhooks/payments/${p}`).set('Content-Type', 'application/json').send('{}').expect(404);
    }
  });
});
