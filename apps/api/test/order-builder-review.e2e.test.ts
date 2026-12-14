import { loadEnv } from '@bb/config';
import type { CartDto } from '@bb/contracts';
import { runSeed } from '../../../prisma/seed';
import { cookieHeader, createTestApp, parseSetCookies, uniqueEmail, uniqueIp, type TestApp } from './helpers';

/**
 * QA adversarial review of the order builder (2026-12-13): supplies & extras, bulk add, guest -> account merge.
 * Each test here failed against the code as written by the commerce lane; see the review report for details.
 */
const TOKEN = `ob${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

describe('Order builder review (CHK-1, CHK-8, FUL-5, EC-SS-06)', () => {
  let t: TestApp;
  const size: Record<string, string> = {};
  const medium: Record<string, string> = {};
  let aId = '';
  let bId = '';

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

  const supplyId = async (sku: string) => (await t.prisma.supplyItem.findUniqueOrThrow({ where: { sku } })).id;
  const line = (p: Record<string, unknown> = {}) => ({ designId: aId, sizeId: size['8x10'], mediumId: medium.coloured_pencils, kitType: 'full_kit', supplySet: 12, copies: 2, addOnIds: [], ...p });

  async function withStock<T>(sku: string, stock: number, fn: () => Promise<T>): Promise<T> {
    const before = (await t.prisma.supplyItem.findUniqueOrThrow({ where: { sku } })).stock;
    await t.prisma.supplyItem.update({ where: { sku }, data: { stock } });
    try {
      return await fn();
    } finally {
      await t.prisma.supplyItem.update({ where: { sku }, data: { stock: before } });
    }
  }

  async function signedInBrowser(): Promise<Browser> {
    const b = new Browser();
    const res = await t.http().post('/api/auth/signup').set('X-Forwarded-For', b.ip).send({ email: uniqueEmail('ob'), password: 'order builder review pw', name: 'QA' }).expect(201);
    const cookies = parseSetCookies(res.headers['set-cookie']);
    b.cookies.bb_at = cookies.bb_at.value;
    expect(cookieHeader(cookies, 'bb_at')).toContain('bb_at=');
    return b;
  }

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, loadEnv(), { writeAssets: false });
    for (const s of await t.prisma.sizeOption.findMany()) size[s.code] = s.id;
    for (const m of await t.prisma.medium.findMany()) medium[m.code] = m.id;
    const couples = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    const cat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: couples.id } });
    const make = async (key: string) => {
      const d = await t.prisma.design.create({
        data: {
          storefront: 'main',
          slug: `t-ob-${key}-${TOKEN}`,
          title: `Order builder ${key} ${TOKEN}`,
          description: 'Order builder review fixture',
          collectionId: couples.id,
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
      await t.prisma.designSize.createMany({ data: ['5x7', '8x10', '11x14', '16x20'].map((c) => ({ designId: d.id, sizeId: size[c] })) });
      return d.id;
    };
    aId = await make('a');
    bId = await make('b');
  });

  afterAll(async () => {
    await t.prisma.cartItem.deleteMany({ where: { design: { slug: { startsWith: 't-ob-' } } } });
    await t.prisma.design.deleteMany({ where: { slug: { startsWith: 't-ob-' } } });
    await t?.close();
  });

  it('EC-SS-06 / CHK-1: signing in with a guest cart whose line matches the account line never 500s when extra supply sets add up past 10', async () => {
    const user = await signedInBrowser();
    expect(user.keep(await user.post('/api/cart/items', line({ extraSupplySets: 6 }))).status).toBe(201);
    const guest = new Browser();
    expect(guest.keep(await guest.post('/api/cart/items', line({ extraSupplySets: 6 }))).status).toBe(201);
    // Same browser signs in: it now carries the account cookie and the guest cart cookie.
    user.cookies.bb_cart = guest.cookies.bb_cart;
    const res = await user.get('/api/cart');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const cart = res.body as CartDto;
    // Nothing lost, nothing over the 0..10 extra-set limit.
    expect(cart.lines.reduce((n, l) => n + l.copies, 0)).toBe(4);
    expect(cart.lines.reduce((n, l) => n + l.extraSupplySets, 0)).toBe(12);
    expect(cart.lines.every((l) => l.extraSupplySets <= 10)).toBe(true);
  });

  it('EC-SS-06 / CHK-1: guest lines kept separate (merge would oversell an extra) are not lost when they merge into the account cart', async () => {
    const frame16 = await supplyId('ADD-FRAME-16X20');
    await withStock('ADD-FRAME-16X20', 1, async () => {
      const x = line({ sizeId: size['16x20'], kitType: 'outline_only', supplySet: null, copies: 1, addOns: [{ id: frame16, qty: 1 }] });
      const user = await signedInBrowser();
      expect(user.keep(await user.post('/api/cart/items', x)).status).toBe(201);
      const guest = new Browser();
      expect(guest.keep(await guest.post('/api/cart/items', x)).status).toBe(201);
      const second = guest.keep(await guest.post('/api/cart/items', x));
      expect(second.status).toBe(201);
      // The plan keeps the second identical line separate (one frame in stock), so the guest cart has two lines.
      expect((second.body as CartDto).lines).toHaveLength(2);
      user.cookies.bb_cart = guest.cookies.bb_cart;
      const res = await user.get('/api/cart');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const cart = res.body as CartDto;
      // Account 1 copy + guest 1 + guest 1 = 3 copies, whatever the line split.
      expect(cart.lines.reduce((n, l) => n + l.copies, 0)).toBe(3);
    });
  });

  it('FUL-5 / CHK-8: supply sets (included + extra) are checked against stock across the whole cart, not line by line', async () => {
    await withStock('PEN-12', 3, async () => {
      const b = new Browser();
      // Each line alone fits: 1 included set + 2 extra = 3 of 3 in stock.
      expect(b.keep(await b.post('/api/cart/items', line({ extraSupplySets: 2 }))).status).toBe(201);
      const res = b.keep(await b.post('/api/cart/items', line({ designId: bId, extraSupplySets: 2 })));
      // Either the second add is refused, or the cart is blocked: 6 sets can't come out of a stock of 3.
      if (res.status === 201) {
        const cart = res.body as CartDto;
        expect(cart.checkoutBlocked, 'two lines need 6 pencil sets, 3 in stock').toBe(true);
      } else {
        expect(res.status).toBe(422);
      }
    });
  });

  it('CHK-1 / FUL-5: a bulk add is all or nothing when its lines together need more of an extra than is in stock', async () => {
    const frame16 = await supplyId('ADD-FRAME-16X20');
    await withStock('ADD-FRAME-16X20', 1, async () => {
      const b = new Browser();
      const lines = [aId, bId].map((designId) => line({ designId, sizeId: size['16x20'], addOns: [{ id: frame16, qty: 1 }] }));
      const res = b.keep(await b.post('/api/cart/items/bulk', { lines }));
      expect(res.status, 'two frames asked for, one in stock: refuse the whole add').toBe(422);
      expect(((await b.get('/api/cart').expect(200)).body as CartDto).lines).toHaveLength(0);
    });
  });

  it('CHK-1: POST /api/cart/preview writes nothing (no cart row, no cookie) for a guest', async () => {
    const b = new Browser();
    const before = await t.prisma.cart.count();
    const res = b.keep(await b.post('/api/cart/preview', { lines: [line(), line({ designId: bId })] }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(b.cookies.bb_cart).toBeUndefined();
    expect(await t.prisma.cart.count()).toBe(before);
  });
});
