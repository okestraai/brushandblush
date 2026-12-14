import jwt from 'jsonwebtoken';
import { loadEnv } from '@bb/config';
import { AUTH_COOKIES, type AdminKit, type CartDto, type CheckoutQuoteResponse, type CreateCheckoutResponse, type KitQuote, type KitSummary, type OrderByPaymentResponse, type StaffRole } from '@bb/contracts';
import { runSeed } from '../../../prisma/seed';
import { STORAGE_SERVICE, type StorageService } from '../src/providers/storage/storage-service';
import { JobsService } from '../src/orders/jobs.service';
import { JobRunner, isCommerceQueue } from '../src/fulfilment/job-runner.service';
import { DownloadsService } from '../src/downloads/downloads.service';
import { createTestApp, parseSetCookies, uniqueEmail, uniqueIp, type TestApp } from './helpers';

/**
 * Kits and bundles end to end (BUN-1..8): listing, quotes, the art-only formats, build-your-own, group kits, the cart,
 * checkout and order snapshot, admin curation with audit and roles, and the couples-only guard (CAT-7).
 */
const TOKEN = `kt${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const ADDRESS = { name: 'Ada Buyer', line1: '12 Main St', city: 'Austin', region: 'TX', postalCode: '78701', country: 'US' };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000"><path d="M10 10 L790 10 L790 990 Z"/></svg>';

describe('Kits and bundles (BUN-1..8)', () => {
  let t: TestApp;
  let jobs: JobsService;
  let runner: JobRunner;
  const env = loadEnv();
  const size: Record<string, string> = {};
  const medium: Record<string, string> = {};
  const couples: string[] = [];
  let noSmall = '';
  let kidsId = '';
  let kitId = '';
  const kitSlug = `t-kit-${TOKEN}`;
  const staff: Partial<Record<StaffRole, string>> = {};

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
    delete(path: string) {
      return t.http().delete(path).set('Cookie', this.header()).set('X-Forwarded-For', this.ip);
    }
  }

  const quote = async (body: object, status = 200): Promise<KitQuote> => {
    const res = await t.http().post('/api/kits/quote').send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as KitQuote;
  };

  async function drain(maxRounds = 10): Promise<void> {
    for (let i = 0; i < maxRounds; i++) {
      const batch = jobs.take();
      if (batch.length === 0) return;
      for (const j of batch) if (isCommerceQueue(j.queue)) await runner.run(j.queue, j.payload);
    }
  }

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, env, { writeAssets: false });
    jobs = t.app.get(JobsService);
    runner = t.app.get(JobRunner);
    const storage = t.app.get<StorageService>(STORAGE_SERVICE);
    for (const s of await t.prisma.sizeOption.findMany()) size[s.code] = s.id;
    for (const m of await t.prisma.medium.findMany()) medium[m.code] = m.id;
    const coll = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    const kidsColl = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'kids' } });
    const cat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: coll.id } });
    const kidsCat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: kidsColl.id } });
    let n = 0;
    const make = async (opts: { kids?: boolean; sizes?: string[] } = {}) => {
      const kids = opts.kids ?? false;
      const d = await t.prisma.design.create({
        data: {
          storefront: 'main',
          slug: `t-kit-d${++n}-${TOKEN}`,
          title: `Kit design ${n} ${TOKEN}`,
          collectionId: kids ? kidsColl.id : coll.id,
          categoryId: kids ? kidsCat.id : cat.id,
          audience: kids ? 'kids' : 'couples',
          rating: kids ? 'kids' : 'general',
          ageBand: kids ? 'age_6_8' : null,
          detailLevel: 'simple',
          orientation: 'portrait',
          pairing: kids ? 'not_applicable' : 'woman_man',
          status: 'published',
          publishedAt: new Date(),
        },
      });
      await t.prisma.designSize.createMany({ data: (opts.sizes ?? ['5x7', '8x10', '11x14', '16x20']).map((c) => ({ designId: d.id, sizeId: size[c] })) });
      const key = `designs/${d.slug}/master.svg`;
      await storage.put({ container: 'masters', key, body: Buffer.from(SVG), contentType: 'image/svg+xml' });
      await t.prisma.designAsset.create({ data: { designId: d.id, kind: 'master', container: 'masters', storageKey: key, contentType: 'image/svg+xml' } });
      return d.id;
    };
    for (let i = 0; i < 6; i++) couples.push(await make());
    noSmall = await make({ sizes: ['8x10', '11x14', '16x20'] });
    kidsId = await make({ kids: true });
    const kit = await t.prisma.bundle.create({
      data: { slug: kitSlug, name: `Test kit ${TOKEN}`, kind: 'couples', pairing: 'woman_man', status: 'published', designs: { create: couples.map((designId, i) => ({ designId, sortOrder: i })) } },
    });
    kitId = kit.id;
    for (const role of ['content_manager', 'support', 'reviewer'] as const) {
      const u = await t.prisma.user.create({ data: { email: uniqueEmail(`kit-${role}`), role, emailVerifiedAt: new Date(), totpSecretEnc: 'v1:placeholder', totpEnabledAt: new Date() } });
      staff[role] = `${AUTH_COOKIES.access}=${jwt.sign({ sub: u.id, role, mfa: true, typ: 'access' }, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', expiresIn: 600 })}`;
    }
  });

  afterEach(() => {
    jobs.take();
  });

  afterAll(async () => {
    const mine = { design: { slug: { startsWith: 't-kit-' } } };
    await t.prisma.cartItem.deleteMany({ where: { OR: [mine, { children: { some: mine } }] } });
    await t.prisma.bundle.deleteMany({ where: { slug: { startsWith: 't-kit-' } } });
    await t.prisma.design.deleteMany({ where: { slug: { startsWith: 't-kit-' } } });
    await t?.close();
  });

  it('BUN-1: the seeded curation lists couples and group kits; couples kits come in even sizes (BUN-2)', async () => {
    const all = (await t.http().get('/api/kits').expect(200)).body as KitSummary[];
    expect(all.length).toBeGreaterThanOrEqual(21);
    const group = (await t.http().get('/api/kits?kind=group').expect(200)).body as KitSummary[];
    expect(group.map((k) => k.slug)).toEqual(expect.arrayContaining(['paint-night-party', 'celebration', 'team-social']));
    expect(group.every((k) => k.kind === 'group' && k.kitSizes.length === 0)).toBe(true);
    const couplesKits = all.filter((k) => k.kind === 'couples');
    expect(couplesKits.every((k) => k.kitSizes.length > 0 && k.kitSizes.every((n) => n % 2 === 0))).toBe(true);
    const twoMen = (await t.http().get('/api/kits?pairing=two_men').expect(200)).body as KitSummary[];
    expect(twoMen.map((k) => k.slug)).toContain('two-men-favourites');
    const detail = (await t.http().get(`/api/kits/${kitSlug}`).expect(200)).body as KitSummary;
    expect(detail).toMatchObject({ designCount: 6, kitSizes: [2, 4, 6], maxSavingPct: 20 });
    await t.http().get('/api/kits/no-such-kit').expect(404);
  });

  it('BUN-4 / BUN-6: prints only, 4 designs at 8 x 10 = $61.20 with 15% off; the kit size picks the first designs', async () => {
    const q = await quote({ kitSlug, kitSize: 4, kitType: 'outline_only', sizeId: size['8x10'], mediumId: medium.coloured_pencils });
    expect(q).toMatchObject({ totalCents: 6120, separateCents: 7200, savingCents: 1080, savingPct: 15, supplies: null, adjustments: [] });
    expect(q.designs.map((d) => d.design.id)).toEqual(couples.slice(0, 4));
    expect(q.options.kitSize.map((o) => o.value)).toEqual(['2', '4', '6']);
    // Full kit: one shared supply set for the couple (+ $9).
    const full = await quote({ kitSlug, kitSize: 4, kitType: 'full_kit', sizeId: size['8x10'], mediumId: medium.coloured_pencils, supplySet: 12 });
    expect(full).toMatchObject({ totalCents: 7020, supplies: { count: 1, unitCents: 900 } });
    // An odd kit size snaps down to an even one with a note.
    const odd = await quote({ kitSlug, kitSize: 5, kitType: 'download' });
    expect(odd.selection.kitSize).toBe(4);
    expect(odd.adjustments[0].field).toBe('kitSize');
  });

  it('BUN-5: build-your-own download bundle across designs: 3 designs = $16.20 and the next tier is shown', async () => {
    const q = await quote({ designIds: couples.slice(0, 3), kitType: 'download', sizeId: size['8x10'] });
    expect(q).toMatchObject({ kitSlug: null, totalCents: 1620, savingPct: 10, nextTier: { pct: 15, from: 4 }, surface: null });
    expect(q.options.medium).toEqual([]);
  });

  it('BUN-8 / CAT-7: a kids design is refused in a bundle quote and in the cart', async () => {
    const bad = await t.http().post('/api/kits/quote').send({ designIds: [couples[0], kidsId], kitType: 'download' });
    expect(bad.status).toBe(422);
    expect(bad.body.code ?? bad.body.error?.code ?? JSON.stringify(bad.body)).toMatch(/couples_only/);
    const b = new Browser();
    const add = await b.post('/api/cart/bundles', { designIds: [couples[0], kidsId], kitType: 'download' });
    expect(add.status).toBe(422);
  });

  it('SIZE-1: a size not offered by every design is disabled with a reason; adding it is refused', async () => {
    const q = await quote({ designIds: [couples[0], noSmall], kitType: 'outline_only', sizeId: size['5x7'], mediumId: medium.coloured_pencils });
    expect(q.selection.sizeId).not.toBe(size['5x7']);
    expect(q.options.size.find((o) => o.value === size['5x7'])).toMatchObject({ allowed: false });
    const b = new Browser();
    const res = await b.post('/api/cart/bundles', { designIds: [couples[0], noSmall], kitType: 'outline_only', sizeId: size['5x7'], mediumId: medium.coloured_pencils });
    expect(res.status).toBe(422);
  });

  it('BUN-1: a Full kit goes in the cart as one kit line with its designs; designs come out only with the kit', async () => {
    const b = new Browser();
    const res = b.keep(await b.post('/api/cart/bundles', { kitSlug, kitSize: 4, kitType: 'full_kit', sizeId: size['8x10'], mediumId: medium.coloured_pencils, supplySet: 12 }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const cart = res.body as CartDto;
    const kit = cart.lines.find((l) => l.lineType === 'bundle')!;
    expect(kit).toMatchObject({ lineTotalCents: 7020, kit: { slug: kitSlug }, status: 'ok', kitSavingCents: 3780 });
    expect(kit.children.map((c) => c.designId)).toEqual(couples.slice(0, 4));
    expect(cart.itemCount).toBe(4);
    expect(cart.totals.subtotalCents).toBe(7020);
    await b.delete(`/api/cart/items/${kit.children[0].id}`).expect(409);
    const after = (await b.delete(`/api/cart/items/${kit.id}`).expect(200)).body as CartDto;
    expect(after.lines).toHaveLength(0);
  });

  it('BUN-3: a group kit for 8 people is a group pack with the head count spread over its scenes', async () => {
    const q = await quote({ kitSlug: 'paint-night-party', headCount: 8, kitType: 'full_kit', sizeId: size['11x14'], mediumId: medium.acrylic });
    expect(q.kind).toBe('group');
    expect(q.designs.map((d) => d.copies)).toEqual([2, 2, 1, 1, 1, 1]);
    expect(q.supplies?.count).toBe(4);
    expect(q.options.kitType.map((o) => o.value)).toEqual(['full_kit', 'outline_only']);
    const b = new Browser();
    const res = b.keep(await b.post('/api/cart/bundles', { kitSlug: 'paint-night-party', headCount: 8, kitType: 'full_kit', sizeId: size['11x14'], mediumId: medium.acrylic, supplySet: 12 }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const pack = (res.body as CartDto).lines.find((l) => l.lineType === 'group_pack')!;
    expect(pack).toMatchObject({ headCount: 8, kit: { slug: 'paint-night-party' }, lineTotalCents: q.totalCents });
    await t.http().post('/api/kits/quote').send({ kitSlug: 'paint-night-party', headCount: 40 }).expect(422);
  });

  it('BUN-4: a download kit checks out with no shipping; the order keeps the kit name and every design gets files', async () => {
    const b = new Browser();
    b.keep(await b.post('/api/cart/bundles', { kitSlug, kitSize: 2, kitType: 'download', sizeId: size['8x10'] }).expect(201));
    const qr = (await b.post('/api/checkout/quote', { email: 'buyer@example.test', destinations: [] }).expect(200)).body as CheckoutQuoteResponse;
    expect(qr.totalCents - (qr.taxCents ?? 0)).toBe(1080);
    const session = b.keep(await b.post('/api/checkout/sessions', { email: uniqueEmail('kit'), destinations: [], expectedTotalCents: qr.totalCents, acceptDownloadTerms: true }));
    expect(session.status, JSON.stringify(session.body)).toBe(201);
    const { sessionId } = session.body as CreateCheckoutResponse;
    await b.post(`/api/checkout/mock/${sessionId}`, { outcome: 'succeed' }).expect(200);
    const order = ((await b.get(`/api/orders/by-payment/${sessionId}`).expect(200)).body as OrderByPaymentResponse).order!;
    const parent = order.items.find((i) => i.lineType === 'bundle')!;
    expect(parent).toMatchObject({ kitName: `Test kit ${TOKEN}`, kitType: 'download', lineTotalCents: 0 });
    expect(order.items.filter((i) => i.lineType === 'bundle_child')).toHaveLength(2);
    expect(order.shipments).toHaveLength(0);
    const rows = await t.prisma.orderItem.findMany({ where: { order: { number: order.number } } });
    expect(rows.every((r) => r.bundleId === kitId)).toBe(true);
    await drain();
    const children = await t.prisma.orderItem.findMany({ where: { order: { number: order.number }, lineType: 'bundle_child' } });
    expect(children.every((c) => c.fileStatus === 'ready')).toBe(true);
    expect((await t.prisma.orderItem.findFirstOrThrow({ where: { order: { number: order.number }, lineType: 'bundle' } })).printFileKey).toBeNull();
    // One file row per design: the kit's parent line is not a file.
    const files = await t.app.get(DownloadsService).filesFor(rows[0].orderId);
    expect(files).toHaveLength(2);
    expect(files.every((f) => f.fileStatus === 'ready' && f.limit > 0)).toBe(true);
  });

  it('BUN-7: content managers curate kits (audited); kids designs and odd couples kits cannot be published; support cannot edit', async () => {
    const cm = staff.content_manager!;
    const base = { slug: `t-kit-admin-${TOKEN}`, name: 'Admin kit', kind: 'couples', pairing: 'woman_man' };
    const kids = await t.http().post('/api/admin/kits').set('Cookie', cm).send({ ...base, designIds: [couples[0], kidsId] });
    expect(kids.status).toBe(422);
    const odd = await t.http().post('/api/admin/kits').set('Cookie', cm).send({ ...base, status: 'published', designIds: couples.slice(0, 3) });
    expect(odd.status).toBe(422);
    const draft = await t.http().post('/api/admin/kits').set('Cookie', cm).send({ ...base, designIds: couples.slice(0, 3) });
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);
    const k = draft.body as AdminKit;
    expect(k.status).toBe('draft');
    expect(k.warnings.join(' ')).toMatch(/even number/);
    const pub = await t.http().patch(`/api/admin/kits/${k.id}`).set('Cookie', cm).send({ status: 'published', designIds: couples.slice(0, 4) });
    expect(pub.status, JSON.stringify(pub.body)).toBe(200);
    expect((await t.http().get(`/api/kits/${base.slug}`).expect(200)).body.designCount).toBe(4);
    const audit = await t.prisma.auditLog.findMany({ where: { subjectType: 'bundle', subjectId: k.id }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['kit.create', 'kit.update']);
    await t.http().patch(`/api/admin/kits/${k.id}`).set('Cookie', staff.support!).send({ name: 'Nope' }).expect(403);
    await t.http().get('/api/admin/kits').set('Cookie', staff.reviewer!).expect(200);
    await t.http().patch(`/api/admin/kits/${k.id}`).set('Cookie', staff.reviewer!).send({ name: 'Nope' }).expect(403);
    await t.http().post('/api/admin/kits').set('Cookie', cm).send({ ...base, designIds: couples.slice(0, 2) }).expect(409);
    await t.http().delete(`/api/admin/kits/${k.id}`).set('Cookie', cm).expect(200);
    await t.http().get(`/api/kits/${base.slug}`).expect(404);
  });

  it('BUN-1: kit pages are real routes for crawlers; drafts and unknown kits are 404', async () => {
    for (const p of ['/kits', '/kits/build', `/kits/${kitSlug}`]) await t.http().get(`/api/seo/tags?path=${encodeURIComponent(p)}`).expect(200).expect((r) => expect(r.body.status, p).toBe(200));
    expect((await t.http().get('/api/seo/tags?path=/kits/no-such-kit').expect(200)).body.status).toBe(404);
    await t.prisma.bundle.update({ where: { id: kitId }, data: { status: 'draft' } });
    try {
      expect((await t.http().get(`/api/seo/tags?path=/kits/${kitSlug}`).expect(200)).body.status).toBe(404);
    } finally {
      await t.prisma.bundle.update({ where: { id: kitId }, data: { status: 'published' } });
    }
    const map = (await t.http().get('/api/seo/sitemap.xml').expect(200)).text;
    expect(map).toContain('/kits/build');
    expect(map).toContain(`/kits/${kitSlug}`);
  });

  it('BUN-8: the database refuses a kids design in a kit even past the API', async () => {
    await expect(t.prisma.bundleDesign.create({ data: { bundleId: kitId, designId: kidsId } })).rejects.toThrow(/BUN-8/);
  });
});
