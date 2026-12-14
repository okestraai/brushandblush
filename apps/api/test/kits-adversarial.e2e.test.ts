import { loadEnv } from '@bb/config';
import { type CartDto, type CheckoutQuoteResponse, type KitQuote, type KitSummary } from '@bb/contracts';
import { runSeed } from '../../../prisma/seed';
import { createTestApp, parseSetCookies, uniqueIp, type TestApp } from './helpers';

/**
 * QA adversarial review of kits and bundles (BUN-1..8, CAT-7). Each test names the finding it proves; a failing test
 * is an open finding (see the QA report for the branch `curated-kits`).
 */
const TOKEN = `kq${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

describe('Kits adversarial review (BUN-1..8, CAT-7)', () => {
  let t: TestApp;
  const env = loadEnv();
  const size: Record<string, string> = {};
  const medium: Record<string, string> = {};
  const couples: string[] = [];
  const slugs: Record<string, string> = {};
  let noSmall = '';
  let coll = { id: '' };
  let cat = { id: '' };
  let kidsColl = { id: '' };
  let kidsCat = { id: '' };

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

  let n = 0;
  const make = async (opts: { sizes?: string[] } = {}) => {
    const d = await t.prisma.design.create({
      data: {
        storefront: 'main',
        slug: `t-kq-d${++n}-${TOKEN}`,
        title: `KQ design ${n} ${TOKEN}`,
        collectionId: coll.id,
        categoryId: cat.id,
        audience: 'couples',
        rating: 'general',
        detailLevel: 'simple',
        orientation: 'portrait',
        pairing: 'woman_man',
        status: 'published',
        publishedAt: new Date(),
      },
    });
    await t.prisma.designSize.createMany({ data: (opts.sizes ?? ['5x7', '8x10', '11x14', '16x20']).map((c) => ({ designId: d.id, sizeId: size[c] })) });
    slugs[d.id] = d.slug;
    return d.id;
  };
  const makeKit = async (slug: string, designIds: string[]) =>
    t.prisma.bundle.create({
      data: { slug: `t-kq-${slug}-${TOKEN}`, name: `KQ ${slug}`, kind: 'couples', pairing: 'woman_man', status: 'published', designs: { create: designIds.map((designId, i) => ({ designId, sortOrder: i })) } },
    });

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, env, { writeAssets: false });
    for (const s of await t.prisma.sizeOption.findMany()) size[s.code] = s.id;
    for (const m of await t.prisma.medium.findMany()) medium[m.code] = m.id;
    coll = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    kidsColl = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'kids' } });
    cat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: coll.id } });
    kidsCat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: kidsColl.id } });
    for (let i = 0; i < 4; i++) couples.push(await make());
    noSmall = await make({ sizes: ['8x10', '11x14', '16x20'] });
  });

  afterAll(async () => {
    const mine = { design: { slug: { startsWith: 't-kq-' } } };
    await t.prisma.cartItem.deleteMany({ where: { OR: [mine, { children: { some: mine } }] } });
    await t.prisma.bundle.deleteMany({ where: { slug: { startsWith: 't-kq-' } } });
    await t.prisma.design.deleteMany({ where: { slug: { startsWith: 't-kq-' } } });
    await t?.close();
  });

  it('QA-KIT-1 CAT-7: a design moved to the kids collection after curation does not pull couples kits onto its page (for-design)', async () => {
    const moved = await make();
    await makeKit('moved', [couples[0], couples[1], couples[2], moved]);
    // What DesignAdminService.updatePlacement does when staff move a design to kids (the bundle_designs trigger does not fire).
    await t.prisma.design.update({ where: { id: moved }, data: { audience: 'kids', rating: 'kids', ageBand: 'age_6_8', pairing: 'not_applicable', collectionId: kidsColl.id, categoryId: kidsCat.id } });
    const res = await t.http().get(`/api/kits/for-design/${moved}`).expect(200);
    expect((res.body as KitSummary[]).map((k) => k.slug)).toEqual([]);
  });

  it('QA-KIT-2 BUN-5: the same design given by id and by slug is a 422, not a 500', async () => {
    const res = await t.http().post('/api/kits/quote').send({ designIds: [couples[0], slugs[couples[0]]], kitType: 'download' });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    const b = new Browser();
    const add = await b.post('/api/cart/bundles', { designIds: [couples[0], slugs[couples[0]]], kitType: 'download' });
    expect(add.status, JSON.stringify(add.body)).toBe(422);
  });

  it('QA-KIT-3 BUN-5 / docs/pricing.md: build-your-own is art only (prints or downloads); a Full kit is refused', async () => {
    const q = (await t.http().post('/api/kits/quote').send({ designIds: couples.slice(0, 4), kitType: 'full_kit', sizeId: size['8x10'], mediumId: medium.coloured_pencils, supplySet: 12 }).expect(200)).body as KitQuote;
    expect(q.options.kitType.map((o) => o.value)).not.toContain('full_kit');
    const b = new Browser();
    const add = await b.post('/api/cart/bundles', { designIds: couples.slice(0, 4), kitType: 'full_kit', sizeId: size['8x10'], mediumId: medium.coloured_pencils, supplySet: 12 });
    expect(add.status, JSON.stringify(add.body)).toBe(422);
  });

  it('QA-KIT-4 BUN-1: the advertised "from" price is a price the kit can actually be bought at', async () => {
    const kit = await makeKit('from', [couples[0], noSmall]);
    const summary = (await t.http().get(`/api/kits/${kit.slug}`).expect(200)).body as KitSummary;
    const cheapest = (await t.http().post('/api/kits/quote').send({ kitSlug: kit.slug, kitSize: 2, kitType: 'download' }).expect(200)).body as KitQuote;
    const minDownload = Math.min(...cheapest.options.size.filter((o) => o.allowed && o.priceCents !== null).map((o) => o.priceCents!));
    expect(summary.fromPriceCents).toBe(minDownload);
  });

  it('QA-KIT-5 BUN-1 SEO: a published kit with no buyable designs is 404 to crawlers and out of the sitemap (API says 404)', async () => {
    const a = await make();
    const b = await make();
    const kit = await makeKit('empty', [a, b]);
    await t.prisma.design.updateMany({ where: { id: { in: [a, b] } }, data: { status: 'retired', retiredAt: new Date() } });
    await t.http().get(`/api/kits/${kit.slug}`).expect(404);
    expect((await t.http().get(`/api/seo/tags?path=${encodeURIComponent(`/kits/${kit.slug}`)}`).expect(200)).body.status).toBe(404);
    expect((await t.http().get('/api/seo/sitemap.xml').expect(200)).text).not.toContain(`/kits/${kit.slug}`);
  });

  it('QA-KIT-6 BUN-1 stale cart: a kit design retired after add blocks checkout; the kit line is not priced from stale rows', async () => {
    const a = await make();
    const c = await make();
    const kit = await makeKit('stale', [a, c]);
    const b = new Browser();
    const res = b.keep(await b.post('/api/cart/bundles', { kitSlug: kit.slug, kitSize: 2, kitType: 'outline_only', sizeId: size['8x10'], mediumId: medium.coloured_pencils }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    await t.prisma.design.update({ where: { id: c }, data: { status: 'retired', retiredAt: new Date() } });
    const cart = (await b.get('/api/cart').expect(200)).body as CartDto;
    const line = cart.lines.find((l) => l.lineType === 'bundle')!;
    expect(line.status).toBe('unavailable');
    expect(cart.checkoutBlocked).toBe(true);
    const qr = (await b.post('/api/checkout/quote', { email: 'kq@example.test', destinations: [{ address: { name: 'A B', line1: '12 Main St', city: 'Austin', region: 'TX', postalCode: '78701', country: 'US' } }] }).expect(200)).body as CheckoutQuoteResponse;
    expect(qr.ready).toBe(false);
  });

  it('QA-KIT-7 CAT-7: a design moved to kids after it was added in a kit makes the cart kit line unavailable', async () => {
    const a = await make();
    const c = await make();
    const kit = await makeKit('moved-cart', [a, c]);
    const b = new Browser();
    b.keep(await b.post('/api/cart/bundles', { kitSlug: kit.slug, kitSize: 2, kitType: 'download', sizeId: size['8x10'] }).expect(201));
    await t.prisma.design.update({ where: { id: c }, data: { audience: 'kids', rating: 'kids', ageBand: 'age_6_8', pairing: 'not_applicable', collectionId: kidsColl.id, categoryId: kidsCat.id } });
    const cart = (await b.get('/api/cart').expect(200)).body as CartDto;
    expect(cart.lines.find((l) => l.lineType === 'bundle')!.status).toBe('unavailable');
    expect(cart.checkoutBlocked).toBe(true);
  });
});
