import Stripe from 'stripe';
import { loadEnv, parseEnv } from '@bb/config';
import { RenderFileParams, type CartDto, type CheckoutQuoteResponse, type CreateCheckoutResponse, type OrderByPaymentResponse, type OrderDto, type QuoteResponse } from '@bb/contracts';
import { ENV } from '../src/config/env.module';
import { runSeed } from '../../../prisma/seed';
import { STORAGE_SERVICE, type StorageService } from '../src/providers/storage/storage-service';
import { FULFILMENT_PROVIDER, type MockFulfilmentProvider } from '../src/providers/fulfilment/fulfilment-provider';
import { PAYMENT_PROVIDER, MockPaymentProvider } from '../src/providers/payment/payment-provider';
import { JobsService } from '../src/orders/jobs.service';
import { JobRunner, isCommerceQueue } from '../src/fulfilment/job-runner.service';
import { FulfilmentService, partnerSignature } from '../src/fulfilment/fulfilment.service';
import { OrderStateService } from '../src/orders/order-state.service';
import { StripePaymentProvider, mapStripeEvent } from '../src/checkout/stripe-payment-provider';
import { allocateCents } from '../src/checkout/money';
import { PrintFilesService } from '../src/fulfilment/print-files.service';
import { createTestApp, parseSetCookies, uniqueEmail, uniqueIp, type TestApp } from './helpers';

/**
 * Commerce end to end against the real HTTP stack (M3, M4, M8): quote, cart, checkout, verified webhooks,
 * orders, downloads, fulfilment. Payments use the mock provider; Stripe mapping uses Stripe's own signature helper.
 */
const TOKEN = `cm${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const ADDRESS = { name: 'Ada Buyer', line1: '12 Main St', city: 'Austin', region: 'TX', postalCode: '78701', country: 'US' };
const ADDRESS_2 = { name: 'Gift Recipient', line1: '9 Oak Ave', city: 'Portland', region: 'OR', postalCode: '97201', country: 'US' };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000"><path d="M10 10 L790 10 L790 990 Z"/><circle cx="400" cy="500" r="120"/></svg>';

describe('Commerce (CFG-1..8, CHK-1..10, ORD-1..5, DIG-1..9, FUL-1..11, PAY-3, NFR-10)', () => {
  let t: TestApp;
  let jobs: JobsService;
  let runner: JobRunner;
  let partner: MockFulfilmentProvider;
  const size: Record<string, string> = {};
  const medium: Record<string, string> = {};
  let couplesId = '';
  let couples2Id = '';
  let kidsId = '';

  /** A guest browser: carries bb_cart and bb_checkout by hand (supertest drops Secure cookies). */
  class Browser {
    cookies: Record<string, string> = {};
    readonly ip = uniqueIp();
    header() {
      return Object.entries(this.cookies)
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
        .join('; ');
    }
    keep<R extends { headers: Record<string, unknown> }>(res: R): R {
      for (const c of Object.values(parseSetCookies(res.headers['set-cookie'] as string[] | undefined))) this.cookies[c.name] = c.value;
      return res;
    }
    get(path: string) {
      return t.http().get(path).set('Cookie', this.header()).set('X-Forwarded-For', this.ip);
    }
    post(path: string, body: object = {}) {
      return t.http().post(path).set('Cookie', this.header()).set('X-Forwarded-For', this.ip).send(body);
    }
  }

  const line = (p: Record<string, unknown> = {}) => ({ designId: couplesId, sizeId: size['11x14'], mediumId: medium.coloured_pencils, kitType: 'full_kit', supplySet: 12, copies: 2, addOnIds: [], ...p });

  async function add(b: Browser, p: Record<string, unknown> = {}, status = 201): Promise<CartDto> {
    const res = b.keep(await b.post('/api/cart/items', line(p)));
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as CartDto;
  }

  async function quote(b: Browser, destinations: object[] = [{ address: ADDRESS }]): Promise<CheckoutQuoteResponse> {
    const res = await b.post('/api/checkout/quote', { email: 'buyer@example.test', destinations }).expect(200);
    return res.body as CheckoutQuoteResponse;
  }

  async function checkout(b: Browser, destinations: object[] = [{ address: ADDRESS }], extra: object = {}): Promise<CreateCheckoutResponse> {
    const q = await quote(b, destinations);
    const res = b.keep(await b.post('/api/checkout/sessions', { email: uniqueEmail('buyer'), destinations, expectedTotalCents: q.totalCents, acceptDownloadTerms: true, ...extra }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as CreateCheckoutResponse;
  }

  async function pay(b: Browser, sessionId: string): Promise<OrderDto> {
    await b.post(`/api/checkout/mock/${sessionId}`, { outcome: 'succeed' }).expect(200);
    const res = await b.get(`/api/orders/by-payment/${sessionId}`).expect(200);
    const body = res.body as OrderByPaymentResponse;
    expect(body.status).toBe('ready');
    return body.order!;
  }

  /** Runs every recorded commerce job until the queue is quiet (the worker relay, deterministically). */
  async function drain(maxRounds = 10): Promise<void> {
    for (let i = 0; i < maxRounds; i++) {
      const batch = jobs.take();
      if (batch.length === 0) return;
      for (const j of batch) if (isCommerceQueue(j.queue)) await runner.run(j.queue, j.payload);
    }
  }

  const orderOf = (number: string) => t.prisma.order.findUniqueOrThrow({ where: { number }, include: { shipments: { include: { items: true } }, items: true, events: true, payments: true } });

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, loadEnv(), { writeAssets: false });
    jobs = t.app.get(JobsService);
    runner = t.app.get(JobRunner);
    partner = t.app.get<MockFulfilmentProvider>(FULFILMENT_PROVIDER);
    const storage = t.app.get<StorageService>(STORAGE_SERVICE);
    for (const s of await t.prisma.sizeOption.findMany()) size[s.code] = s.id;
    for (const m of await t.prisma.medium.findMany()) medium[m.code] = m.id;
    const couples = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    const kids = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'kids' } });
    const couplesCat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: couples.id } });
    const kidsCat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: kids.id } });
    const make = async (key: string, isKids: boolean) => {
      const d = await t.prisma.design.create({
        data: {
          storefront: 'main',
          slug: `t-cm-${key}-${TOKEN}`,
          title: `Commerce ${key} ${TOKEN}`,
          description: 'Commerce fixture',
          collectionId: isKids ? kids.id : couples.id,
          categoryId: isKids ? kidsCat.id : couplesCat.id,
          audience: isKids ? 'kids' : 'couples',
          rating: isKids ? 'kids' : 'general',
          ageBand: isKids ? 'age_6_8' : null,
          detailLevel: 'simple',
          orientation: 'portrait',
          pairing: isKids ? 'not_applicable' : 'woman_man',
          status: 'published',
          publishedAt: new Date(),
        },
      });
      await t.prisma.designSize.createMany({ data: ['5x7', '8x10', '11x14', '16x20'].map((c) => ({ designId: d.id, sizeId: size[c] })) });
      const masterKey = `designs/${d.slug}/master.svg`;
      await storage.put({ container: 'masters', key: masterKey, body: Buffer.from(SVG), contentType: 'image/svg+xml' });
      await t.prisma.designAsset.create({ data: { designId: d.id, kind: 'master', container: 'masters', storageKey: masterKey, contentType: 'image/svg+xml' } });
      return d.id;
    };
    couplesId = await make('couples', false);
    couples2Id = await make('couples2', false);
    kidsId = await make('kids', true);
  });

  afterEach(() => {
    jobs.take();
  });

  afterAll(async () => {
    // Remove this suite's fixtures (cart lines restrict design deletes; order snapshots keep their copy).
    const mine = { design: { slug: { startsWith: 't-cm-' } } };
    // Group-pack children cascade from their parent.
    await t.prisma.cartItem.deleteMany({ where: { OR: [mine, { children: { some: mine } }] } });
    await t.prisma.design.deleteMany({ where: { slug: { startsWith: 't-cm-' } } });
    await t?.close();
  });

  // ── M3 quote ────────────────────────────────────────────────────────────────

  it('CFG-3 / CFG-1: the quote endpoint prices from the database (11 x 14: 2600 + 1500, watercolour set 1400 + 2 x 400 surcharge = 6300)', async () => {
    const res = await t.http().post(`/api/designs/${couplesId}/quote`).send({ sizeId: size['11x14'], mediumId: medium.watercolour, kitType: 'full_kit', copies: 2, touched: 'medium' }).expect(200);
    const q = res.body as QuoteResponse;
    expect(q.totalCents).toBe(6300);
    expect(q.surface.label).toMatch(/Cold-press/);
    expect(q.options.size.every((o) => typeof o.allowed === 'boolean')).toBe(true);
  });

  it('SIZE-2: a design on its own sells at 11 x 14 and 16 x 20 only; 8 x 10 is kits-only (a single add snaps to 11 x 14, a builder group pack is refused)', async () => {
    const q = (await t.http().post(`/api/designs/${couplesId}/quote`).send({ sizeId: size['11x14'] }).expect(200)).body as QuoteResponse;
    expect(q.options.size.map((o) => o.value)).toEqual([size['11x14'], size['16x20']]);
    const moved = (await t.http().post(`/api/designs/${couplesId}/quote`).send({ sizeId: size['8x10'], touched: 'size' }).expect(200)).body as QuoteResponse;
    expect(moved.selection.sizeId).not.toBe(size['8x10']);
    const b = new Browser();
    // A size not offered snaps to the default, as for any size a design doesn't offer (resolveSelection).
    const cart = await add(b, { sizeId: size['8x10'] });
    expect(cart.lines.map((l) => l.sizeId)).toEqual([size['11x14']]);
    const cart2 = await add(b, { sizeId: size['5x7'] });
    expect(cart2.lines.every((l) => l.sizeId === size['11x14'])).toBe(true);
    // A single line saved at 8 x 10 before the change is unavailable, never priced at 8 x 10.
    const row = await t.prisma.cartItem.findFirstOrThrow({ where: { id: cart.lines[0].id } });
    await t.prisma.cartItem.update({ where: { id: row.id }, data: { sizeId: size['8x10'] } });
    const stale = (await b.get('/api/cart').expect(200)).body as CartDto;
    expect(stale.lines.find((l) => l.id === row.id)!.status).toBe('unavailable');
    expect(stale.checkoutBlocked).toBe(true);
    const pack = await b.post('/api/cart/group-packs', { headCount: 2, sizeId: size['8x10'], mediumId: medium.markers, kitType: 'outline_only', supplySet: null, designs: [{ designId: couplesId, copies: 2 }] });
    expect(pack.status).toBe(400);
    expect(pack.body.code).toBe('validation_failed');
  });

  it('CFG-6: a kids design never offers acrylic and an add of it is refused', async () => {
    const res = await t.http().post(`/api/designs/${kidsId}/quote`).send({ mediumId: medium.acrylic, touched: 'medium' }).expect(200);
    const q = res.body as QuoteResponse;
    expect(q.selection.mediumId).not.toBe(medium.acrylic);
    expect(q.options.medium.find((o) => o.value === medium.acrylic)).toMatchObject({ allowed: false, reasonCode: 'kids_washable_only' });
    await add(new Browser(), { designId: kidsId, mediumId: medium.acrylic }, 422);
  });

  // ── M4 cart ─────────────────────────────────────────────────────────────────

  it('CHK-1: a guest cart persists through its cookie; identical lines merge by adding copies', async () => {
    const b = new Browser();
    await add(b);
    expect(b.cookies.bb_cart).toBeTruthy();
    const cart = await add(b);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0].copies).toBe(4);
    const again = (await b.get('/api/cart').expect(200)).body as CartDto;
    expect(again.lines[0].copies).toBe(4);
    expect(new Browser().cookies.bb_cart).toBeUndefined();
  });

  it('CFG-7: more than 30 copies is refused with the events form code; the events enquiry is stored and acknowledged', async () => {
    const b = new Browser();
    const res = b.keep(await b.post('/api/cart/items', line({ copies: 31 })));
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('events_form_required');
    const email = uniqueEmail('events');
    await t.http().post('/api/events/enquiries').set('X-Forwarded-For', uniqueIp()).send({ name: 'Eve', email, headCount: 45, message: 'Hen party' }).expect(201);
    expect(await t.prisma.eventEnquiry.count({ where: { email } })).toBe(1);
  });

  it('CHK-5: promo codes apply, unknown codes get one neutral message, single-use is keyed on the normalised email', async () => {
    const code = `T${TOKEN}`.toUpperCase().slice(0, 20);
    await t.prisma.promoCode.create({ data: { code, type: 'percent', value: 10, singleUsePerCustomer: true } });
    const b = new Browser();
    await add(b);
    const bad = (await b.post('/api/cart/promo', { code: 'NOPE-NOT-REAL' }).expect(200)).body as CartDto;
    expect(bad.promo).toMatchObject({ status: 'invalid', discountCents: 0 });
    const other = (await b.post('/api/cart/promo', { code: 'ANOTHER-FAKE' }).expect(200)).body as CartDto;
    expect(other.promo!.message).toBe(bad.promo!.message);
    const ok = (await b.post('/api/cart/promo', { code: code.toLowerCase() }).expect(200)).body as CartDto;
    expect(ok.totals.discountCents).toBe(500);
    const email = uniqueEmail('Promo').replace('promo', 'PrOmO');
    const s = await checkout(b, [{ address: ADDRESS }], { email });
    await pay(b, s.sessionId);
    const b2 = new Browser();
    await add(b2);
    await b2.post('/api/cart/promo', { code }).expect(200);
    const q = await b2.post('/api/checkout/quote', { email: `  ${email.toLowerCase()} `, destinations: [{ address: ADDRESS }] }).expect(200);
    expect((q.body as CheckoutQuoteResponse).discountCents).toBe(0);
  });

  // ── M4 checkout ─────────────────────────────────────────────────────────────

  it('CHK-4: shipping and tax are shown before payment; standard ships free from $60', async () => {
    const b = new Browser();
    await add(b);
    const q = await quote(b);
    expect(q.ready).toBe(true);
    expect(q.shippingCents).toBe(695);
    expect(q.taxCents).toBeGreaterThan(0);
    expect(q.totalCents).toBe(q.subtotalCents - q.discountCents + q.shippingCents + q.taxCents);
    await add(b, { copies: 4 });
    expect((await quote(b)).shippingCents).toBe(0);
  });

  it('FUL-6: expedited is hidden when paints are in the cart', async () => {
    const b = new Browser();
    await add(b, { mediumId: medium.watercolour });
    const q = await quote(b);
    expect(q.destinations[0].methods.map((m) => m.code)).toEqual(['standard']);
  });

  it('CHK-8: a changed total returns 409 price_changed with the new total', async () => {
    const b = new Browser();
    await add(b);
    const q = await quote(b);
    const res = await b.post('/api/checkout/sessions', { email: uniqueEmail('p'), destinations: [{ address: ADDRESS }], expectedTotalCents: q.totalCents - 100 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('price_changed');
    expect(res.body.details.totalCents).toBe(q.totalCents);
  });

  it('EC-CHK-02: a double click reuses the same checkout session', async () => {
    const b = new Browser();
    await add(b);
    const q = await quote(b);
    const body = { email: uniqueEmail('dbl'), destinations: [{ address: ADDRESS }], expectedTotalCents: q.totalCents };
    const [a, c] = await Promise.all([b.post('/api/checkout/sessions', body), b.post('/api/checkout/sessions', body)]);
    expect(a.status).toBe(201);
    expect(c.status).toBe(201);
    expect(a.body.sessionId).toBe(c.body.sessionId);
  });

  // ── CHK-7 webhooks, ORD-2 emails, FUL-1..3 fulfilment ───────────────────────

  it('CHK-7 / ORD-2 / FUL-1 / FUL-3: verified webhook creates the order; files render; partner status walks the state machine', async () => {
    const b = new Browser();
    await add(b);
    const s = await checkout(b);
    // Before payment: pending, and no order exists.
    expect(((await b.get(`/api/orders/by-payment/${s.sessionId}`).expect(200)).body as OrderByPaymentResponse).status).toBe('pending');
    const order = await pay(b, s.sessionId);
    expect(order.status).toBe('paid');
    await drain();
    expect(t.email.sent.some((m) => m.to === order.email && /order/i.test(m.subject))).toBe(true);
    // The cart line was bought.
    expect(((await b.get('/api/cart').expect(200)).body as CartDto).lines).toHaveLength(0);

    await drain();
    const db = await orderOf(order.number);
    expect(db.items[0].fileStatus).toBe('ready');
    expect(db.items[0].printFileKey).toMatch(new RegExp(`orders/${order.number}/.+/print\\.pdf$`));
    const pdf = await t.app.get<StorageService>(STORAGE_SERVICE).get('print-files', db.items[0].printFileKey!);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const shipment = db.shipments[0];
    expect(shipment.status).toBe('submitted');
    expect(partner.orders.get(shipment.partnerRef!)?.order.lines[0].printFileKey).toBe(db.items[0].printFileKey);

    const send = (body: object, sig?: string) => {
      const raw = JSON.stringify(body);
      return t.http().post('/api/webhooks/fulfilment').set('content-type', 'application/json').set('x-partner-signature', sig ?? partnerSignature(loadEnv().FULFILMENT_WEBHOOK_SECRET, raw)).send(raw);
    };
    await send({ eventId: `e1-${TOKEN}`, partnerRef: shipment.partnerRef, status: 'in_production' }).expect(200);
    expect((await orderOf(order.number)).status).toBe('in_production');
    await send({ eventId: `e2-${TOKEN}`, partnerRef: shipment.partnerRef, status: 'shipped', carrier: 'USPS', trackingNumber: '9400111' }).expect(200);
    expect((await orderOf(order.number)).status).toBe('shipped');
    await drain();
    expect(t.email.sent.some((m) => m.to === order.email && /shipped/i.test(m.subject))).toBe(true);
    // NFR-10: duplicates are ignored, bad signatures refused.
    expect((await send({ eventId: `e2-${TOKEN}`, partnerRef: shipment.partnerRef, status: 'shipped' }).expect(200)).body.duplicate).toBe(true);
    await send({ eventId: `e3-${TOKEN}`, partnerRef: shipment.partnerRef, status: 'delivered' }, 'deadbeef').expect(400);
    await send({ eventId: `e3-${TOKEN}`, partnerRef: shipment.partnerRef, status: 'delivered' }).expect(200);
    const done = await orderOf(order.number);
    expect(done.status).toBe('delivered');
    expect(done.events.map((e) => e.toStatus)).toEqual(['paid', 'in_production', 'shipped', 'delivered']);
  });

  it('NFR-10 / CHK-7: payment webhooks need a valid signature and replays create one order', async () => {
    const b = new Browser();
    await add(b);
    const s = await checkout(b);
    const session = await t.prisma.checkoutSession.findUniqueOrThrow({ where: { id: s.sessionId } });
    const event = { type: 'payment.succeeded' as const, eventId: `evt_${TOKEN}_r`, sessionId: session.providerSessionId!, reference: session.id, paymentRef: `pi_${TOKEN}`, amountCents: session.totalCents };
    const { body, signature } = MockPaymentProvider.signedEvent(event);
    await t.http().post('/api/webhooks/payments/mock').set('content-type', 'application/json').set('x-mock-signature', '00'.repeat(32)).send(body.toString()).expect(400);
    expect(await t.prisma.order.count({ where: { checkoutSessionId: session.id } })).toBe(0);
    await t.http().post('/api/webhooks/payments/mock').set('content-type', 'application/json').set('x-mock-signature', signature).send(body.toString()).expect(200);
    await t.http().post('/api/webhooks/payments/mock').set('content-type', 'application/json').set('x-mock-signature', signature).send(body.toString()).expect(200);
    const second = MockPaymentProvider.signedEvent({ ...event, eventId: `evt_${TOKEN}_r2` });
    await t.http().post('/api/webhooks/payments/mock').set('content-type', 'application/json').set('x-mock-signature', second.signature).send(second.body.toString()).expect(200);
    expect(await t.prisma.order.count({ where: { checkoutSessionId: session.id } })).toBe(1);
  });

  it('CHK-7: an amount mismatch puts the order on hold and alerts support', async () => {
    const b = new Browser();
    await add(b);
    const s = await checkout(b);
    const session = await t.prisma.checkoutSession.findUniqueOrThrow({ where: { id: s.sessionId } });
    const { body, signature } = MockPaymentProvider.signedEvent({ type: 'payment.succeeded', eventId: `evt_${TOKEN}_mm`, sessionId: session.providerSessionId!, reference: session.id, paymentRef: `pi_mm_${TOKEN}`, amountCents: session.totalCents - 1 });
    await t.http().post('/api/webhooks/payments/mock').set('content-type', 'application/json').set('x-mock-signature', signature).send(body.toString()).expect(200);
    const order = await t.prisma.order.findFirstOrThrow({ where: { checkoutSessionId: session.id } });
    expect(order.status).toBe('on_hold');
  });

  it('CHK-7: a failed payment creates no order and the confirmation page says so', async () => {
    const b = new Browser();
    await add(b);
    const s = await checkout(b);
    await b.post(`/api/checkout/mock/${s.sessionId}`, { outcome: 'decline' }).expect(200);
    expect(((await b.get(`/api/orders/by-payment/${s.sessionId}`).expect(200)).body as OrderByPaymentResponse).status).toBe('failed');
    expect(((await b.get('/api/cart').expect(200)).body as CartDto).lines).toHaveLength(1);
    // Another browser can't poll this payment.
    await new Browser().get(`/api/orders/by-payment/${s.sessionId}`).expect(404);
  });

  it('PAY-3: an adult-rated line can never reach a charge (mock and Stripe providers both refuse before any network call)', async () => {
    const input = { reference: 'r', lines: [{ name: 'x', rating: 'adult' as never, unitAmountCents: 1000, quantity: 1 }], successUrl: 'http://x/s', cancelUrl: 'http://x/c', idempotencyKey: 'k', customerEmail: 'a@b.test' };
    await expect(t.app.get<MockPaymentProvider>(PAYMENT_PROVIDER).createCheckout(input as never)).rejects.toThrow();
    await expect(StripePaymentProvider.fromKeys('sk_test_fake', 'whsec_fake').createCheckout(input as never)).rejects.toThrow();
  });

  it('NFR-10: Stripe webhooks are verified with the Stripe signature and mapped to payment events', () => {
    const secret = 'whsec_test_secret';
    const provider = StripePaymentProvider.fromKeys('sk_test_fake', secret);
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'checkout.session.completed', data: { object: { id: 'cs_1', object: 'checkout.session', payment_status: 'paid', client_reference_id: 'sess_1', payment_intent: 'pi_1', amount_total: 3700, metadata: {} } } });
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    expect(provider.parseWebhook(Buffer.from(payload), header)).toMatchObject({ type: 'payment.succeeded', sessionId: 'cs_1', reference: 'sess_1', paymentRef: 'pi_1', amountCents: 3700 });
    expect(() => provider.parseWebhook(Buffer.from(payload), Stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_other' }))).toThrow();
    expect(() => mapStripeEvent({ id: 'evt_2', type: 'customer.created', data: { object: {} } } as never)).toThrow();
  });

  it('G-31: money allocation by largest remainder always sums exactly', () => {
    expect(allocateCents(100, [100, 100, 100])).toEqual([34, 33, 33]);
    expect(allocateCents(100, [1, 1, 1])).toEqual([1, 1, 1]); // never more than the base it is spread over
    expect(allocateCents(1001, [3700, 600, 5000]).reduce((a, n) => a + n, 0)).toBe(1001);
    expect(allocateCents(0, [1, 2])).toEqual([0, 0]);
  });

  // ── DIG downloads ─────────────────────────────────────────────────────────

  it('DIG-1..6: a download-only order renders, is emailed, delivered, and links are signed, counted and limited', async () => {
    const b = new Browser();
    await add(b, { kitType: 'download', supplySet: null, copies: 1 });
    const q = await quote(b, []);
    expect(q.requiresDownloadAck).toBe(true);
    const refused = await b.post('/api/checkout/sessions', { email: uniqueEmail('dl'), destinations: [], expectedTotalCents: q.totalCents });
    expect(refused.body.code).toBe('download_terms_required');
    const s = await checkout(b, []);
    const order = await pay(b, s.sessionId);
    await drain();
    const db = await orderOf(order.number);
    expect(db.status).toBe('delivered');
    expect(db.shipments).toHaveLength(0);
    expect(t.email.sent.some((m) => m.to === order.email && /download/i.test(m.subject + m.text))).toBe(true);
    const view = (await b.get(`/api/orders/${order.number}?t=${((await b.get(`/api/orders/by-payment/${s.sessionId}`)).body as OrderByPaymentResponse).viewToken}`).expect(200)).body as OrderDto;
    const file = view.downloads[0];
    expect(file.fileStatus).toBe('ready');
    const path = new URL(file.pdfUrl!).pathname;
    const first = await t.http().get(path).expect(200);
    expect(first.headers['content-type']).toMatch(/pdf/);
    const item = await t.prisma.orderItem.findUniqueOrThrow({ where: { id: file.orderItemId } });
    expect(item.downloadCount).toBe(1);
    expect(item.firstDownloadedAt).not.toBeNull();
    expect(await t.prisma.downloadEvent.count({ where: { orderItemId: item.id } })).toBe(1);
    // Tampered token
    await t.http().get(path.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))).set('Accept', 'application/json').expect(404);
    // Limit
    await t.prisma.orderItem.update({ where: { id: item.id }, data: { downloadCount: file.limit } });
    const limited = await t.http().get(path).set('Accept', 'application/json');
    expect(limited.status).toBe(403);
    expect(limited.body.code).toBe('download_limit_reached');
  });

  // ── Phase 2: two addresses (CFG-8, FUL-11), gifting (CHK-10), group packs (CFG-7) ──

  it('CFG-8 / FUL-11 / CHK-10: two addresses make two shipments; the gift slip has the message and no prices', async () => {
    const b = new Browser();
    await add(b, { destination: 0 });
    await add(b, { destination: 1, mediumId: medium.crayons });
    const destinations = [{ address: ADDRESS }, { address: ADDRESS_2, gift: { message: 'Happy anniversary, love A', hidePrices: true } }];
    const q = await quote(b, destinations);
    expect(q.destinations).toHaveLength(2);
    const s = await checkout(b, destinations);
    const order = await pay(b, s.sessionId);
    expect(order.shipments).toHaveLength(2);
    await drain();
    const db = await orderOf(order.number);
    const [first, gift] = db.shipments.sort((x, y) => x.destination - y.destination);
    expect(first.partnerRef && gift.partnerRef).toBeTruthy();
    const slip = await t.app.get(FulfilmentService).buildPartnerOrder(gift.id);
    expect(slip.address.name).toBe('Gift Recipient');
    expect(slip.packingSlip).toMatchObject({ gift: true, giftMessage: 'Happy anniversary, love A', showPrices: false });
    expect(slip.packingSlip!.lines.every((l) => l.lineTotalCents === undefined)).toBe(true);
    expect((await t.app.get(FulfilmentService).buildPartnerOrder(first.id)).packingSlip!.showPrices).toBe(true);
  });

  it('CHK-10: a gift message with a link is refused', async () => {
    const b = new Browser();
    await add(b);
    const res = await b.post('/api/checkout/quote', { email: 'a@b.test', destinations: [{ address: ADDRESS, gift: { message: 'visit https://spam.example now', hidePrices: true } }] });
    expect(JSON.stringify(res.body)).toMatch(/gift_message_refused|link/i);
  });

  it('CFG-7 / CFG-6: a group pack mixes designs, sizes supplies to the head count and forces kids-safe media', async () => {
    const b = new Browser();
    const bad = await b.post('/api/cart/group-packs', { headCount: 6, sizeId: size['11x14'], mediumId: medium.acrylic, kitType: 'full_kit', supplySet: 12, designs: [{ designId: kidsId, copies: 3 }, { designId: couplesId, copies: 3 }] });
    expect(bad.status).toBe(422);
    const res = b.keep(await b.post('/api/cart/group-packs', { headCount: 6, sizeId: size['11x14'], mediumId: medium.markers, kitType: 'full_kit', supplySet: 12, designs: [{ designId: kidsId, copies: 3 }, { designId: couplesId, copies: 3 }] }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const cart = res.body as CartDto;
    const pack = cart.lines.find((l) => l.lineType === 'group_pack')!;
    expect(pack.headCount).toBe(6);
    expect(pack.children).toHaveLength(2);
    // 11 x 14: 2 designs x (2600 + 2x1500 + 3x200) = 6200 each, 10% off -> 5580; 3 washable marker sets x 1100
    expect(cart.totals.subtotalCents).toBe(5580 * 2 + 3300);
  });

  // ── ORD-1 state machine, ORD-3 cancel ──────────────────────────────────────

  it('ORD-1: illegal transitions are refused with 409 and only legal ones are logged', async () => {
    const b = new Browser();
    await add(b);
    const order = await pay(b, (await checkout(b)).sessionId);
    const state = t.app.get(OrderStateService);
    const id = (await orderOf(order.number)).id;
    await expect(state.transition(id, 'delivered', {})).rejects.toMatchObject({ status: 409 });
    await expect(state.transition(id, 'shipped', {})).rejects.toMatchObject({ status: 409 });
    await state.transition(id, 'cancelled', {});
    for (const to of ['paid', 'in_production', 'shipped', 'delivered', 'on_hold', 'refunded'] as const) await expect(state.transition(id, to, {})).rejects.toMatchObject({ status: 409 });
    expect((await orderOf(order.number)).events.map((e) => e.toStatus)).toEqual(['paid', 'cancelled']);
  });

  it('ORD-3 / EC-FUL-07: a paid order can be cancelled before production and is refunded in full; after production it cannot', async () => {
    const b = new Browser();
    await add(b);
    const s = await checkout(b);
    const order = await pay(b, s.sessionId);
    const viewToken = ((await b.get(`/api/orders/by-payment/${s.sessionId}`)).body as OrderByPaymentResponse).viewToken;
    const mock = t.app.get<MockPaymentProvider>(PAYMENT_PROVIDER);
    const before = mock.refunds.length;
    const res = await b.post(`/api/orders/${order.number}/cancel?t=${viewToken}`).expect(200);
    expect((res.body as OrderDto).status).toBe('cancelled');
    await drain();
    expect(mock.refunds.slice(before)).toEqual([expect.objectContaining({ amountCents: order.totalCents })]);
    expect(t.email.sent.some((m) => m.to === order.email && /cancelled/i.test(m.subject))).toBe(true);

    const b2 = new Browser();
    await add(b2);
    const s2 = await checkout(b2);
    const o2 = await pay(b2, s2.sessionId);
    await t.app.get(OrderStateService).transition((await orderOf(o2.number)).id, 'in_production', {});
    const vt2 = ((await b2.get(`/api/orders/by-payment/${s2.sessionId}`)).body as OrderByPaymentResponse).viewToken;
    const refused = await b2.post(`/api/orders/${o2.number}/cancel?t=${vt2}`);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('cancel_not_allowed');
  });

  // ── FUL-2 retries and DLQ, EC-FUL-01/02/06 ─────────────────────────────────

  it('FUL-2: failed submissions retry, then dead-letter, hold the order and alert support', async () => {
    const b = new Browser();
    await add(b);
    const order = await pay(b, (await checkout(b)).sessionId);
    const original = partner.submitOrder.bind(partner);
    partner.submitOrder = async () => {
      throw new Error('partner down');
    };
    try {
      const shipment = (await orderOf(order.number)).shipments[0];
      const svc = t.app.get(FulfilmentService);
      // Render first so the print file exists.
      for (const j of jobs.take()) if (j.queue === 'print-files') await runner.run('print-files', j.payload);
      jobs.take();
      await t.prisma.shipment.update({ where: { id: shipment.id }, data: { submitAttempts: 0 } });
      const outcomes = [];
      for (let i = 0; i < 5; i++) outcomes.push(await svc.submit(shipment.id));
      expect(outcomes.slice(0, 4).every((o) => o.retry)).toBe(true);
      expect(outcomes[4].retry).toBe(false);
      const db = await orderOf(order.number);
      expect(db.status).toBe('on_hold');
      expect(db.shipments[0].deadLetteredAt).not.toBeNull();
      expect(await t.prisma.deadLetterJob.count({ where: { queue: 'fulfilment', payload: { path: ['shipmentId'], equals: shipment.id } } })).toBe(1);
      for (const j of jobs.take()) if (j.queue === 'email') await runner.run('email', j.payload);
      expect(t.email.sent.some((m) => /Fulfilment submission failed/.test(m.subject + m.text))).toBe(true);
    } finally {
      partner.submitOrder = original;
    }
  });

  it('EC-FUL-01 / EC-FUL-06 / EC-FUL-02: partner problems regenerate files once, ask for an address, or refund and open a moderation case', async () => {
    const svc = t.app.get(FulfilmentService);
    const placed = async () => {
      const b = new Browser();
      await add(b);
      const order = await pay(b, (await checkout(b)).sessionId);
      await drain();
      return orderOf(order.number);
    };
    // EC-FUL-01
    let o = await placed();
    await svc.applyStatus({ eventId: `p1-${TOKEN}`, partnerRef: o.shipments[0].partnerRef!, status: 'problem', reason: 'print_file_rejected' });
    let db = await orderOf(o.number);
    expect(db.status).toBe('on_hold');
    expect(db.items[0].printRegenerations).toBe(1);
    expect(jobs.recorded.some((j) => j.queue === 'print-files')).toBe(true);
    jobs.take();
    // EC-FUL-06
    o = await placed();
    await svc.applyStatus({ eventId: `p2-${TOKEN}`, partnerRef: o.shipments[0].partnerRef!, status: 'problem', reason: 'address_undeliverable' });
    db = await orderOf(o.number);
    expect(db.shipments[0].status).toBe('problem');
    await drain();
    expect(t.email.sent.some((m) => m.to === o.email && /address/i.test(m.subject))).toBe(true);
    // EC-FUL-02
    o = await placed();
    await svc.applyStatus({ eventId: `p3-${TOKEN}`, partnerRef: o.shipments[0].partnerRef!, status: 'cancelled', reason: 'content_refused' });
    db = await orderOf(o.number);
    expect(db.status).toBe('refunded');
    expect(await t.prisma.moderationCase.count({ where: { subjectId: couplesId, reason: { contains: o.number } } })).toBe(1);
  });

  it('P-R6: a $0 order completes without the payment provider', async () => {
    const code = `F${TOKEN}`.toUpperCase().slice(0, 20);
    await t.prisma.promoCode.create({ data: { code, type: 'percent', value: 100 } });
    const b = new Browser();
    await add(b, { kitType: 'download', supplySet: null, copies: 1 });
    await b.post('/api/cart/promo', { code }).expect(200);
    const s = await checkout(b, []);
    expect(s.totalCents).toBe(0);
    const res = (await b.get(`/api/orders/by-payment/${s.sessionId}`).expect(200)).body as OrderByPaymentResponse;
    expect(res.status).toBe('ready');
    expect(res.order!.totalCents).toBe(0);
  });

  // ── Custom outlines: owner only, $15 surcharge, signed thumbnail, print from master, retention ──

  it('CUS-7 / CFG-3: a custom design is quoted and bought by its owner only, with the $15 surcharge and a signed thumbnail; print files render from its master and are purged after the claim window', async () => {
    const owner = new Browser();
    const email = uniqueEmail('cust');
    owner.keep(await owner.post('/api/auth/signup', { email, password: 'custom outline password', name: 'Cora Owner' }).expect(201));
    const ownerId = (await t.prisma.user.findUniqueOrThrow({ where: { email } })).id;
    const d = await t.prisma.design.create({
      data: { storefront: 'main', slug: `t-cm-custom-${TOKEN}`, title: 'Our beach day', description: '', audience: 'couples', rating: 'general', detailLevel: 'medium', orientation: 'portrait', pairing: 'not_applicable', status: 'approved', isCustom: true, ownerUserId: ownerId },
    });
    await t.prisma.designSize.createMany({ data: ['11x14', '16x20'].map((c) => ({ designId: d.id, sizeId: size[c] })) });
    const storage = t.app.get<StorageService>(STORAGE_SERVICE);
    await storage.put({ container: 'masters', key: `custom/${d.id}/master.svg`, body: Buffer.from(SVG), contentType: 'image/svg+xml' });
    await storage.put({ container: 'masters', key: `custom/${d.id}/preview.png`, body: Buffer.from('png'), contentType: 'image/png' });
    await t.prisma.designAsset.createMany({
      data: [
        { designId: d.id, kind: 'master', container: 'masters', storageKey: `custom/${d.id}/master.svg`, contentType: 'image/svg+xml' },
        { designId: d.id, kind: 'preview', container: 'masters', storageKey: `custom/${d.id}/preview.png`, contentType: 'image/png' },
      ],
    });
    const body = { sizeId: size['11x14'], mediumId: medium.watercolour, kitType: 'full_kit', copies: 2 };
    // Anyone but the owner gets the same 404 as a missing design.
    await new Browser().post(`/api/designs/${d.id}/quote`, body).expect(404);
    await add(new Browser(), { designId: d.id, mediumId: medium.watercolour }, 404);
    // Owner: 11 x 14, 2 copies, watercolour, Full kit = 6300 + the 1500 custom surcharge = 7800.
    const q = (await owner.post(`/api/designs/${d.id}/quote`, body).expect(200)).body as QuoteResponse;
    expect(q.totalCents).toBe(7800);
    expect(q.customSurchargeCents).toBe(1500);
    const cart = await add(owner, { designId: d.id, mediumId: medium.watercolour });
    const line = cart.lines.find((l) => l.designId === d.id)!;
    expect(line.isCustom).toBe(true);
    expect(line.lineTotalCents).toBe(7800);
    expect(line.thumbnailUrl).toBeTruthy();
    expect(line.thumbnailUrl).not.toContain('/api/catalog/');
    // Buy, render from the master, deliver.
    const order = await pay(owner, (await checkout(owner)).sessionId);
    await drain();
    const item = (await orderOf(order.number)).items.find((i) => i.designId === d.id)!;
    expect(item.printFileKey).toBeTruthy();
    expect((await storage.get('print-files', item.printFileKey!)).subarray(0, 5).toString()).toBe('%PDF-');
    const orderId = (await orderOf(order.number)).id;
    await t.app.get(OrderStateService).advanceTo(orderId, 'delivered', { reason: 'test' });
    const svc = t.app.get(PrintFilesService);
    await svc.purgeCustomPrintFiles();
    expect((await t.prisma.orderItem.findUniqueOrThrow({ where: { id: item.id } })).printFileKey).toBe(item.printFileKey); // inside the claim window
    await t.prisma.orderStatusEvent.updateMany({ where: { orderId, toStatus: 'delivered' }, data: { createdAt: new Date(Date.now() - 91 * 86_400_000) } });
    expect((await svc.purgeCustomPrintFiles()).purged).toBeGreaterThanOrEqual(1);
    expect((await t.prisma.orderItem.findUniqueOrThrow({ where: { id: item.id } })).printFileKey).toBeNull();
    expect(await storage.exists('print-files', item.printFileKey!)).toBe(false);
  });

  it('FUL-1 / DIG-2: with PRINT_RENDERER=imaging the job asks apps/imaging for render_print_file from the stored master and waits for both PDF and PNG', async () => {
    const env = t.app.get<{ PRINT_RENDERER: string }>(ENV);
    const before = env.PRINT_RENDERER;
    env.PRINT_RENDERER = 'imaging';
    try {
      const b = new Browser();
      await add(b, { kitType: 'download', supplySet: null, copies: 1, sizeId: size['16x20'] });
      const order = await pay(b, (await checkout(b, [])).sessionId);
      const item = (await orderOf(order.number)).items[0];
      const render = jobs.take().find((j) => j.queue === 'print-files')!;
      await runner.run('print-files', render.payload);
      const queued = jobs.take();
      const imaging = queued.find((j) => j.queue === 'imaging')!.payload as { task: string; sourceKey: string; container: string; params: Record<string, unknown> };
      expect(imaging.task).toBe('render_print_file');
      expect(imaging.sourceKey).toMatch(/master\.svg$/);
      expect(imaging.container).toBe('masters');
      expect(RenderFileParams.parse(imaging.params)).toMatchObject({ purpose: 'download', widthIn: 16, heightIn: 20, bleedIn: 0, dpi: 300, lineWeightPt: 2.5, includeGuides: true });
      expect((imaging.params.guideLines as string[]).join(' ')).toMatch(/actual size/);
      const collect = queued.find((j) => j.queue === 'print-files')!;
      expect(collect.payload).toMatchObject({ step: 'collect' });
      // Nothing written yet: ask the worker to retry.
      expect((await runner.run('print-files', collect.payload, 1)).retry).toBe(true);
      // apps/imaging writes both files: the item becomes ready with PDF + PNG and the order is delivered (DIG-6).
      const storage = t.app.get<StorageService>(STORAGE_SERVICE);
      await storage.put({ container: 'print-files', key: imaging.params.pdfKey as string, body: Buffer.from('%PDF-1.4'), contentType: 'application/pdf' });
      await storage.put({ container: 'print-files', key: imaging.params.pngKey as string, body: Buffer.from('png'), contentType: 'image/png' });
      expect((await runner.run('print-files', collect.payload, 2)).retry).toBe(false);
      const ready = await t.prisma.orderItem.findUniqueOrThrow({ where: { id: item.id } });
      expect(ready).toMatchObject({ fileStatus: 'ready', printFileKey: imaging.params.pdfKey, pngFileKey: imaging.params.pngKey });
      expect((await orderOf(order.number)).status).toBe('delivered');
    } finally {
      env.PRINT_RENDERER = before;
    }
  });

  // ── Order builder: supplies & extras, several scenes in one order ──────────

  const supplyId = async (sku: string) => (await t.prisma.supplyItem.findUniqueOrThrow({ where: { sku } })).id;
  const stockOf = async (sku: string) => (await t.prisma.supplyItem.findUniqueOrThrow({ where: { sku } })).stock;

  it('CFG-4 / CFG-3: the quote lists only the frame that fits the print size, kids-safe extras, and prices extras from the database', async () => {
    const frame16 = await supplyId('ADD-FRAME-16X20');
    const frame11 = await supplyId('ADD-FRAME-11X14');
    const apron = await supplyId('ADD-APRON');
    const q = (await t.http().post(`/api/designs/${couplesId}/quote`).send({ sizeId: size['16x20'], mediumId: medium.coloured_pencils, kitType: 'full_kit', copies: 2, addOns: [{ id: frame16, qty: 2 }, { id: apron, qty: 1 }] }).expect(200)).body as QuoteResponse;
    expect(q.extras.addOns.filter((a) => a.group === 'frame').map((a) => a.id)).toEqual([frame16]);
    // 16 x 20: 3800 + 2200 + pencil set 900, two 16 x 20 frames, one apron
    expect(q.totalCents).toBe(6900 + 2 * 3800 + 1200);
    expect(q.extras.extraSupplySet).toMatchObject({ unitPriceCents: 900, count: 0 });
    // The customer moves to 11 x 14: the frame follows and the quote says so.
    const moved = (await t.http().post(`/api/designs/${couplesId}/quote`).send({ ...q.selection, sizeId: size['11x14'], touched: 'size' }).expect(200)).body as QuoteResponse;
    expect(moved.selection.addOns).toEqual([{ id: frame11, qty: 2 }, { id: apron, qty: 1 }]);
    expect(moved.adjustments.some((a) => a.field === 'addOns')).toBe(true);
    // Downloads: no extras at all.
    const dl = (await t.http().post(`/api/designs/${couplesId}/quote`).send({ kitType: 'download', addOns: [{ id: apron, qty: 1 }], touched: 'kitType' }).expect(200)).body as QuoteResponse;
    expect(dl.extras.addOns).toEqual([]);
    expect(dl.selection.addOns).toEqual([]);
    // Kids designs only see kids-safe extras (all seeded extras are; none is lost).
    const kq = (await t.http().post(`/api/designs/${kidsId}/quote`).send({ mediumId: medium.crayons }).expect(200)).body as QuoteResponse;
    const kidsSafe = new Set((await t.prisma.supplyItem.findMany({ where: { kind: 'add_on', kidsSafe: true } })).map((x) => x.id));
    expect(kq.extras.addOns.every((a) => kidsSafe.has(a.id))).toBe(true);
  });

  it('CHK-1 / CFG-2: cart lines carry extras with quantities, refuse a frame that does not fit, and the cart can edit them', async () => {
    const frame11 = await supplyId('ADD-FRAME-11X14');
    const frame16 = await supplyId('ADD-FRAME-16X20');
    const apron = await supplyId('ADD-APRON');
    const b = new Browser();
    const cart = await add(b, { addOns: [{ id: frame11, qty: 2 }, { id: apron, qty: 1 }] });
    const l = cart.lines[0];
    expect(l.lineTotalCents).toBe(5000 + 2 * 2600 + 1200);
    expect(l.addOns.map((a) => [a.name, a.qty, a.totalCents])).toEqual([
      ['Frame, 11 x 14', 2, 5200],
      ['Apron', 1, 1200],
    ]);
    expect(l.breakdown).toContainEqual({ label: 'Frame, 11 x 14 x 2', cents: 5200 });
    const bad = b.keep(await b.post('/api/cart/items', line({ designId: couples2Id, addOns: [{ id: frame16, qty: 1 }] })));
    expect(bad.status).toBe(422);
    expect(bad.body.details.reasonCode).toBe('frame_size_mismatch');
    // More frames than copies is refused; a kit with extras is a different line from one without.
    expect(b.keep(await b.post('/api/cart/items', line({ designId: couples2Id, copies: 1, addOns: [{ id: frame11, qty: 2 }] }))).status).toBe(422);
    const two = await add(b);
    expect(two.lines).toHaveLength(2);
    // Edit extras on the cart page: replace them, add an extra supply set.
    const patch = async (body: object) => (await b.get('/api/cart').then(() => t.http().patch(`/api/cart/items/${l.id}`).set('Cookie', b.header()).set('X-Forwarded-For', b.ip).send(body))).body as CartDto;
    let after = await patch({ addOns: [{ id: apron, qty: 2 }], extraSupplySets: 1 });
    let edited = after.lines.find((x) => x.id === l.id)!;
    expect(edited.addOns.map((a) => [a.id, a.qty])).toEqual([[apron, 2]]);
    expect(edited.extraSupplySets).toBe(1);
    expect(edited.lineTotalCents).toBe(5000 + 2 * 1200 + 900);
    after = await patch({ kitType: 'outline_only' });
    edited = after.lines.find((x) => x.id === l.id)!;
    expect(edited.extraSupplySets).toBe(0);
    expect(edited.addOns).toHaveLength(1);
  });

  it('CHK-8 / FUL-5: extras are checked against stock across the whole cart and block checkout when they no longer fit', async () => {
    const frame16 = await supplyId('ADD-FRAME-16X20');
    const before = await stockOf('ADD-FRAME-16X20');
    await t.prisma.supplyItem.update({ where: { sku: 'ADD-FRAME-16X20' }, data: { stock: 1 } });
    try {
      const b = new Browser();
      await add(b, { sizeId: size['16x20'], mediumId: medium.coloured_pencils, addOns: [{ id: frame16, qty: 1 }] });
      const cart = await add(b, { designId: couples2Id, sizeId: size['16x20'], mediumId: medium.coloured_pencils, addOns: [{ id: frame16, qty: 1 }] });
      expect(cart.checkoutBlocked).toBe(true);
      expect(cart.lines.every((x) => x.status === 'unavailable' && /only 1 left across your cart/.test(x.statusMessage ?? ''))).toBe(true);
      const res = await b.post('/api/checkout/sessions', { email: uniqueEmail('stock'), destinations: [{ address: ADDRESS }], expectedTotalCents: 1 });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('cart_blocked');
    } finally {
      await t.prisma.supplyItem.update({ where: { sku: 'ADD-FRAME-16X20' }, data: { stock: before } });
    }
  });

  it('CFG-6 / CHK-1: a bulk add is all or nothing (one refused scene adds nothing)', async () => {
    const b = new Browser();
    const res = b.keep(await b.post('/api/cart/items/bulk', { lines: [line(), line({ designId: kidsId, mediumId: medium.acrylic })] }));
    expect(res.status).toBe(422);
    expect(((await b.get('/api/cart').expect(200)).body as CartDto).lines).toHaveLength(0);
  });

  it('CFG-5 / CHK-7 / FUL-1: several scenes in one order — preview prices them, shared supplies are not double-charged, extras reach the order items, the packing slip and the partner payload', async () => {
    const frame11 = await supplyId('ADD-FRAME-11X14');
    const brush = await supplyId('ADD-BRUSH');
    const lines = [
      line({ copies: 2, addOns: [{ id: frame11, qty: 2 }], extraSupplySets: 1 }),
      line({ designId: couples2Id, copies: 2, addOns: [{ id: brush, qty: 1 }] }),
    ];
    const b = new Browser();
    // Review step: server-priced preview, nothing saved, no cookie.
    const prev = b.keep(await b.post('/api/cart/preview', { lines }));
    expect(prev.status, JSON.stringify(prev.body)).toBe(200);
    const preview = prev.body as CartDto;
    expect(b.cookies.bb_cart).toBeUndefined();
    expect(preview.lines.map((l) => [l.draft, l.lineTotalCents])).toEqual([
      [true, 5000 + 5200 + 900],
      [true, 5000 + 600],
    ]);
    expect(preview.supplyPrompts).toEqual([expect.objectContaining({ mediumId: medium.coloured_pencils, kitCount: 2, savingCents: 900, choice: null })]);
    expect(preview.totals.subtotalCents).toBe(11100 + 5600);

    // Add to cart with "share one set" answered on the review step.
    const res = b.keep(await b.post('/api/cart/items/bulk', { lines, supplyChoices: [{ mediumId: medium.coloured_pencils, choice: 'share' }] }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const cart = res.body as CartDto;
    expect(cart.lines).toHaveLength(2);
    expect(cart.lines.every((l) => l.sharesSupplySet && !l.draft)).toBe(true);
    expect(cart.totals.supplySavingCents).toBe(900);
    expect(cart.totals.totalBeforeShippingCents).toBe(11100 + 5600 - 900);

    const frameStock = await stockOf('ADD-FRAME-11X14');
    const penStock = await stockOf('PEN-12');
    const s = await checkout(b);
    const order = await pay(b, s.sessionId);
    const first = order.items.find((i) => i.designId === couplesId)!;
    expect(first.addOns).toEqual([{ name: 'Frame, 11 x 14', qty: 2 }]);
    expect(first.extraSupplySets).toBe(1);
    expect(order.items.find((i) => i.designId === couples2Id)!.addOns).toEqual([{ name: 'Extra brush set', qty: 1 }]);
    // FUL-5 inventory: two frames, and pencil sets = one shared included set + one extra set.
    expect(await stockOf('ADD-FRAME-11X14')).toBe(frameStock - 2);
    expect(await stockOf('PEN-12')).toBe(penStock - 2);

    await drain();
    const db = await orderOf(order.number);
    const opts = db.items.find((i) => i.designId === couplesId)!.options as { addOns: Array<{ sku: string; qty: number }>; supplySkus: string[]; extraSupplySets: number };
    expect(opts.addOns).toEqual([expect.objectContaining({ sku: 'ADD-FRAME-11X14', qty: 2 })]);
    expect(opts.supplySkus).toEqual(['PEN-12', 'PEN-12']);
    const shipment = db.shipments[0];
    expect(shipment.status).toBe('submitted');
    const sent = partner.orders.get(shipment.partnerRef!)!.order;
    const skus = sent.lines.flatMap((l) => l.supplySkus).sort();
    expect(skus).toEqual(['ADD-BRUSH', 'ADD-FRAME-11X14', 'ADD-FRAME-11X14', 'PEN-12', 'PEN-12'].sort());
    expect(sent.packingSlip!.lines.map((l) => l.detail)).toEqual(expect.arrayContaining([expect.stringContaining('Frame, 11 x 14 x 2'), expect.stringContaining('Extra brush set')]));
    expect(sent.packingSlip!.lines.find((l) => l.detail.includes('Frame'))!.detail).toContain('1 extra supply set');
  });

  it('FUL-5 / ORD-1: stock that runs out between checkout and payment never goes negative; the paid order is held and support alerted', async () => {
    const apron = await supplyId('ADD-APRON');
    const before = await stockOf('ADD-APRON');
    try {
      const b = new Browser();
      await add(b, { addOns: [{ id: apron, qty: 2 }] });
      const s = await checkout(b);
      // Another order takes the last aprons before this payment lands.
      await t.prisma.supplyItem.update({ where: { sku: 'ADD-APRON' }, data: { stock: 1 } });
      const order = await pay(b, s.sessionId);
      const db = await orderOf(order.number);
      expect(db.status).toBe('on_hold');
      expect(db.events.some((e) => e.reason === 'stock_short: ADD-APRON')).toBe(true);
      expect(await stockOf('ADD-APRON')).toBe(1);
      await drain();
      expect(t.email.sent.some((m) => /supplies short/.test(m.subject) || /supplies short/.test(JSON.stringify(m)))).toBe(true);
    } finally {
      await t.prisma.supplyItem.update({ where: { sku: 'ADD-APRON' }, data: { stock: before } });
    }
  });

  it('FUL-1: print files default to apps/imaging outside tests, and production refuses the in-process stub', () => {
    const base = { DATABASE_URL: 'postgresql://x:y@localhost:5432/db', REDIS_URL: 'redis://localhost:6379/0' };
    expect(parseEnv({ ...base, NODE_ENV: 'development' }).PRINT_RENDERER).toBe('imaging');
    expect(parseEnv({ ...base, NODE_ENV: 'test' }).PRINT_RENDERER).toBe('stub');
    expect(() => parseEnv({ ...base, NODE_ENV: 'production', PRINT_RENDERER: 'stub' })).toThrow(/PRINT_RENDERER/);
  });

  it('internal job endpoint requires the shared secret; 503 asks the worker to retry', async () => {
    await t.http().post('/api/internal/jobs/email').send({ payload: {} }).expect(404);
    await t.http().post('/api/internal/jobs/email').set('x-bb-internal', loadEnv().INTERNAL_JOB_SECRET).send({ payload: { template: 'support.alert', to: 'ops@example.test', data: { title: 'x', detail: 'y' } } }).expect(200);
    const dl = await t.http().post('/api/internal/jobs/dead-letter').set('x-bb-internal', loadEnv().INTERNAL_JOB_SECRET).send({ queue: 'email', payload: {}, error: 'boom', attempts: 5 }).expect(200);
    expect(dl.body.id).toBeTruthy();
  });
});
