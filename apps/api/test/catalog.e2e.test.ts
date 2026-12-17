import type { DesignStatus, Prisma } from '@prisma/client';
import { HttpException } from '@nestjs/common';
import { loadEnv } from '@bb/config';
import type { DesignDetail, DesignListResponse, DesignSummary, HeadTags, HomeResponse } from '@bb/contracts';
import { runSeed } from '../../../prisma/seed';
import { DesignIntegrityService } from '../src/integrity/design-integrity.service';
import { STORAGE_SERVICE, type StorageService } from '../src/providers/storage/storage-service';
import { createTestApp, parseSetCookies, cookieHeader, uniqueEmail, uniqueIp, type TestApp } from './helpers';

/**
 * M2 catalog (CAT-1..8, STO-1, STO-3, CUS-7). Fixtures carry a per-run token word so search and filters can be
 * asserted exactly on a shared, reused test database. Hidden fixtures (draft, in_review, approved, retired, custom)
 * carry the same token and must never appear anywhere.
 */
const TOKEN = `zq${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const HIDDEN_STATUSES: DesignStatus[] = ['draft', 'in_review', 'approved', 'retired'];

describe('Catalog API (CAT-1, CAT-2, CAT-3, CAT-4, CAT-6, CAT-7, CAT-8, STO-1, STO-3, CUS-7)', () => {
  let t: TestApp;
  const ids: Record<string, string> = {};
  const slugs: Record<string, string> = {};
  let hiddenIds: string[] = [];
  let ownerCookie = '';
  let otherCookie = '';
  let categorySlug = '';
  let previewAssetId = '';
  let retiredPreviewId = '';
  let masterAssetId = '';

  const all = async (query: string): Promise<DesignSummary[]> => {
    const out: DesignSummary[] = [];
    for (let page = 1; page < 50; page++) {
      const res = await t.http().get(`/api/catalog/designs?${query}&pageSize=96&page=${page}`).expect(200);
      const body = res.body as DesignListResponse;
      out.push(...body.items);
      if (out.length >= body.total || body.items.length === 0) break;
    }
    return out;
  };
  const expectNoHidden = (items: Array<{ id: string }>) => {
    for (const h of hiddenIds) expect(items.map((i) => i.id)).not.toContain(h);
  };
  const expectOneAudience = (items: Array<{ audience: string }>) => {
    expect(new Set(items.map((i) => i.audience)).size).toBeLessThanOrEqual(1);
  };

  async function signUp(name: string): Promise<{ cookie: string; userId: string }> {
    const email = uniqueEmail('cat');
    const res = await t.http().post('/api/auth/signup').set('X-Forwarded-For', uniqueIp()).send({ email, password: 'catalog test password', name }).expect(201);
    const cookies = parseSetCookies(res.headers['set-cookie']);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email } });
    return { cookie: cookieHeader(cookies, 'bb_at'), userId: user.id };
  }

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, loadEnv(), { writeAssets: false });
    const storage = t.app.get<StorageService>(STORAGE_SERVICE);
    const couples = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    const kids = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'kids' } });
    const couplesCat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: couples.id, slug: 'at-the-beach' } });
    const kidsCat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: kids.id, slug: 'dinosaurs' } });
    categorySlug = couplesCat.slug;
    const size = Object.fromEntries((await t.prisma.sizeOption.findMany()).map((s) => [s.code, s.id]));
    const medium = Object.fromEntries((await t.prisma.medium.findMany()).map((m) => [m.code, m.id]));

    const owner = await signUp('Olive Owner');
    const other = await signUp('Oscar Other');
    ownerCookie = owner.cookie;
    otherCookie = other.cookie;

    const make = async (
      key: string,
      over: Partial<Prisma.DesignUncheckedCreateInput>,
      sizes: string[] = ['11x14'],
      mediums: string[] = ['coloured_pencils'],
    ) => {
      const slug = `t-cat-${key}-${TOKEN}`;
      const isKids = over.audience === 'kids';
      const d = await t.prisma.design.create({
        data: {
          storefront: 'main',
          slug,
          title: `${key} scene ${TOKEN}`,
          description: `Fixture ${key} for the catalog suite.`,
          collectionId: isKids ? kids.id : couples.id,
          categoryId: isKids ? kidsCat.id : couplesCat.id,
          audience: isKids ? 'kids' : 'couples',
          rating: isKids ? 'kids' : 'general',
          ageBand: isKids ? 'age_6_8' : null,
          detailLevel: 'simple',
          orientation: 'portrait',
          pairing: isKids ? 'not_applicable' : 'woman_man',
          tags: [TOKEN],
          status: 'published',
          publishedAt: new Date(),
          ...over,
        },
      });
      await t.prisma.designSize.createMany({ data: sizes.map((c) => ({ designId: d.id, sizeId: size[c] })) });
      await t.prisma.designMedium.createMany({ data: mediums.map((c) => ({ designId: d.id, mediumId: medium[c] })) });
      ids[key] = d.id;
      slugs[key] = slug;
      return d;
    };

    // Visible couples designs: P1 from $7 (11x14 download), P2 from $9 (16x20), P3 from $7 (11x14).
    // 5x7 and 8x10 are linked but inactive (not on sale): they never show and never set a from-price.
    await make('p1', { popularity: 900, publishedAt: new Date(Date.now() - 3 * 86400_000), pairing: 'two_women', detailLevel: 'medium', title: `Pier walk ${TOKEN}` }, ['8x10', '11x14', '16x20'], ['watercolour', 'coloured_pencils']);
    await make('p2', { popularity: 800, publishedAt: new Date(Date.now() - 1 * 86400_000), orientation: 'landscape', title: `Kitchen dance </title><script>x</script> ${TOKEN}` }, ['16x20'], ['acrylic']);
    await make('p3', { popularity: 700, publishedAt: new Date(Date.now() - 2 * 86400_000), pairing: 'two_men', detailLevel: 'intricate', description: `Lighthouse picnic marmalade.` }, ['5x7', '11x14'], ['markers']);
    await make('k1', { audience: 'kids', popularity: 950, title: `Dino friends ${TOKEN}` }, ['11x14'], ['crayons', 'acrylic']);
    for (const s of HIDDEN_STATUSES) await make(`h-${s}`, { status: s, popularity: 10_000 });
    await make('custom', {
      isCustom: true,
      ownerUserId: owner.userId,
      collectionId: null,
      categoryId: null,
      audience: 'couples',
      rating: 'general',
      popularity: 10_000,
    });
    hiddenIds = [...HIDDEN_STATUSES.map((s) => ids[`h-${s}`]), ids.custom];

    const svg = `<?xml version="1.0"?><!-- secret comment --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2400 3000" onload="alert(1)"><metadata>author</metadata><script>alert(2)</script><circle cx="10" cy="10" r="5"/></svg>`;
    const put = async (designKey: string, kind: 'preview' | 'master', container: 'previews' | 'masters' | 'uploads') => {
      const key = `t/${TOKEN}/${designKey}-${kind}.svg`;
      await storage.put({ container, key, body: Buffer.from(svg), contentType: 'image/svg+xml' });
      const a = await t.prisma.designAsset.create({ data: { designId: ids[designKey], kind, container, storageKey: key, contentType: 'image/svg+xml', widthPx: 2400, heightPx: 3000 } });
      return a.id;
    };
    previewAssetId = await put('p1', 'preview', 'previews');
    masterAssetId = await put('p1', 'master', 'masters');
    retiredPreviewId = await put('h-retired', 'preview', 'previews');
    await put('custom', 'preview', 'uploads');
    await put('custom', 'master', 'uploads');
  });

  afterAll(async () => {
    await t.prisma.design.deleteMany({ where: { slug: { contains: TOKEN } } });
    await t.close();
  });

  describe('search (CAT-2) and kids separation (CAT-7)', () => {
    it('CAT-2 finds visible couples designs by title, description and tags, never hidden ones', async () => {
      const res = await t.http().get(`/api/catalog/designs?q=${TOKEN}`).expect(200);
      const body = res.body as DesignListResponse;
      expect(body.items.map((i) => i.id).sort()).toEqual([ids.p1, ids.p2, ids.p3].sort());
      expect(body.scope.audience).toBe('couples');
      expect(body.otherAudienceTotal).toBe(1);
      expectNoHidden(body.items);
      const byDesc = (await t.http().get(`/api/catalog/designs?q=marmalade ${TOKEN}`).expect(200)).body as DesignListResponse;
      expect(byDesc.items.map((i) => i.id)).toEqual([ids.p3]);
    });

    it('CAT-7 kids search returns kids only; couples search never contains kids', async () => {
      const kidsRes = (await t.http().get(`/api/catalog/designs?q=${TOKEN}&audience=kids`).expect(200)).body as DesignListResponse;
      expect(kidsRes.items.map((i) => i.id)).toEqual([ids.k1]);
      expect(kidsRes.otherAudienceTotal).toBe(3);
      expectOneAudience(kidsRes.items);
    });

    it('CAT-2 ignores tsquery syntax abuse and over-long input safely', async () => {
      await t.http().get(`/api/catalog/designs?q=${encodeURIComponent("'):* & | !! <-> (")}`).expect(200);
      await t.http().get(`/api/catalog/designs?q=${'a'.repeat(101)}`).expect(400);
    });
  });

  describe('filters, sort, pagination (CAT-1, CAT-3, CAT-6, STO-3)', () => {
    const q = (extra: string) => t.http().get(`/api/catalog/designs?q=${TOKEN}&${extra}`).expect(200).then((r) => (r.body as DesignListResponse).items.map((i) => i.id));

    it('CAT-3 sorts by popular, newest and price', async () => {
      expect(await q('sort=popular')).toEqual([ids.p1, ids.p2, ids.p3]);
      expect(await q('sort=newest')).toEqual([ids.p2, ids.p3, ids.p1]);
      expect(await q('sort=price_asc')).toEqual([ids.p1, ids.p3, ids.p2]);
      expect(await q('sort=price_desc')).toEqual([ids.p2, ids.p1, ids.p3]);
    });

    it('CAT-1 / CAT-6 filters by size, orientation, detail, medium and pairing (multi-select)', async () => {
      expect(await q('size=16x20')).toEqual([ids.p1, ids.p2]);
      // Sizes not on sale never match (11 x 14 and 16 x 20 only).
      expect(await q('size=8x10')).toEqual([]);
      expect(await q('size=5x7')).toEqual([]);
      expect(await q('orientation=landscape')).toEqual([ids.p2]);
      expect(await q('detailLevel=intricate')).toEqual([ids.p3]);
      expect(await q('medium=watercolour')).toEqual([ids.p1]);
      expect(await q('pairing=two_women&pairing=two_men')).toEqual([ids.p1, ids.p3]);
      expect(await q('pairing=two_women,two_men&detailLevel=medium')).toEqual([ids.p1]);
      await t.http().get('/api/catalog/designs?orientation=diagonal').expect(400);
    });

    it('age band filters kids listings and is ignored for couples', async () => {
      const kids = (await t.http().get(`/api/catalog/designs?q=${TOKEN}&audience=kids&ageBand=age_6_8`).expect(200)).body as DesignListResponse;
      expect(kids.items.map((i) => i.id)).toEqual([ids.k1]);
      const none = (await t.http().get(`/api/catalog/designs?q=${TOKEN}&audience=kids&ageBand=age_3_5`).expect(200)).body as DesignListResponse;
      expect(none.items).toEqual([]);
      expect(await q('ageBand=age_3_5')).toHaveLength(3);
    });

    it('STO-3 paginates with a stable total', async () => {
      const p1 = (await t.http().get(`/api/catalog/designs?q=${TOKEN}&pageSize=2&page=1`).expect(200)).body as DesignListResponse;
      const p2 = (await t.http().get(`/api/catalog/designs?q=${TOKEN}&pageSize=2&page=2`).expect(200)).body as DesignListResponse;
      const p3 = (await t.http().get(`/api/catalog/designs?q=${TOKEN}&pageSize=2&page=3`).expect(200)).body as DesignListResponse;
      expect([p1.total, p2.total, p3.total]).toEqual([3, 3, 3]);
      expect([...p1.items, ...p2.items].map((i) => i.id)).toEqual([ids.p1, ids.p2, ids.p3]);
      expect(p3.items).toEqual([]);
    });

    it('fromPriceCents is the lowest (download) price across supported sizes', async () => {
      const res = (await t.http().get(`/api/catalog/designs?q=${TOKEN}`).expect(200)).body as DesignListResponse;
      const price = Object.fromEntries(res.items.map((i) => [i.id, i.fromPriceCents]));
      expect(price[ids.p1]).toBe(700);
      expect(price[ids.p2]).toBe(900);
      expect(price[ids.p3]).toBe(700);
    });
  });

  describe('every listing is one audience and never leaks hidden designs (CAT-7, gate integrity)', () => {
    it('collection and category listings', async () => {
      const couples = await all('collection=couples');
      expect(couples.length).toBeGreaterThan(3);
      expect(couples.every((d) => d.audience === 'couples' && d.rating === 'general')).toBe(true);
      expectNoHidden(couples);
      expect(couples.map((d) => d.id)).toEqual(expect.arrayContaining([ids.p1, ids.p2, ids.p3]));

      const kids = await all('collection=kids');
      expect(kids.every((d) => d.audience === 'kids' && d.rating === 'kids')).toBe(true);
      expect(kids.map((d) => d.id)).toContain(ids.k1);
      expectNoHidden(kids);

      const cat = await all(`collection=couples&category=${categorySlug}`);
      expect(cat.every((d) => d.categorySlug === categorySlug && d.audience === 'couples')).toBe(true);
      await t.http().get('/api/catalog/designs?collection=couples&category=dinosaurs').expect(404);
      await t.http().get('/api/catalog/designs?collection=intimate').expect(404);
    });

    it('Groups merchandising view stays couples-only even if a kids or hidden design is attached to it', async () => {
      const view = await t.prisma.merchView.findFirstOrThrow({ where: { slug: 'groups' } });
      await t.prisma.merchViewDesign.createMany({ data: [ids.k1, ids['h-draft'], ids.custom, ids.p1].map((designId) => ({ viewId: view.id, designId, sortOrder: 0 })), skipDuplicates: true });
      try {
        const res = (await t.http().get('/api/catalog/views/groups?pageSize=96').expect(200)).body as DesignListResponse;
        expect(res.scope.view?.slug).toBe('groups');
        expect(res.items.every((d) => d.audience === 'couples')).toBe(true);
        expect(res.items.map((d) => d.id)).toContain(ids.p1);
        expect(res.items.map((d) => d.id)).not.toContain(ids.k1);
        expectNoHidden(res.items);
      } finally {
        await t.prisma.merchViewDesign.deleteMany({ where: { viewId: view.id, designId: { in: [ids.k1, ids['h-draft'], ids.custom, ids.p1] } } });
      }
    });

    it('STO-1 home: fixed tile order, featured carousel couples-only', async () => {
      const home = (await t.http().get('/api/catalog/home').expect(200)).body as HomeResponse;
      expect(home.tiles.map((x) => x.key)).toEqual(['couples', 'groups', 'kids', 'custom']);
      expect(home.tiles.find((x) => x.key === 'custom')?.href).toBe('/custom');
      expect(home.featured.length).toBeGreaterThan(0);
      expect(home.featured.every((d) => d.audience === 'couples')).toBe(true);
      expectNoHidden(home.featured);
    });

    it('CAT-8 "more like this" keeps the audience and skips hidden designs', async () => {
      const couplesSimilar = (await t.http().get(`/api/catalog/designs/${slugs.p1}/similar`).expect(200)).body as DesignSummary[];
      expect(couplesSimilar.length).toBeGreaterThan(0);
      expect(couplesSimilar.every((d) => d.audience === 'couples')).toBe(true);
      expect(couplesSimilar.map((d) => d.id)).not.toContain(ids.p1);
      expectNoHidden(couplesSimilar);
      const kidsSimilar = (await t.http().get(`/api/catalog/designs/${slugs.k1}/similar`).expect(200)).body as DesignSummary[];
      expect(kidsSimilar.every((d) => d.audience === 'kids')).toBe(true);
      await t.http().get(`/api/catalog/designs/${slugs['h-draft']}/similar`).expect(404);
    });

    it('nav lists only Couples and Kids collections plus the Groups view', async () => {
      const nav = (await t.http().get('/api/catalog/nav').expect(200)).body as { collections: Array<{ slug: string }>; views: Array<{ slug: string; audience: string }> };
      expect(nav.collections.map((c) => c.slug)).toEqual(['couples', 'kids']);
      expect(nav.views.find((v) => v.slug === 'groups')?.audience).toBe('couples');
    });
  });

  describe('design detail (CAT-4) and the not-found rule', () => {
    it('CAT-4 returns sizes, recommended mediums, from-price and previews', async () => {
      const d = (await t.http().get(`/api/catalog/designs/${slugs.p1}`).expect(200)).body as DesignDetail;
      expect(d.id).toBe(ids.p1);
      expect(d.sizes.map((s) => s.code)).toEqual(['11x14', '16x20']);
      expect(d.recommendedMediums.map((m) => m.code).sort()).toEqual(['coloured_pencils', 'watercolour']);
      expect(d.fromPriceCents).toBe(700);
      expect(d.previewUrl).toBe(`/api/assets/previews/${previewAssetId}`);
      expect(d.collectionName).toBe('Couples');
    });

    it('CFG-6 kids designs never recommend non-kids-safe media', async () => {
      const d = (await t.http().get(`/api/catalog/designs/${slugs.k1}`).expect(200)).body as DesignDetail;
      expect(d.recommendedMediums.map((m) => m.code)).toEqual(['crayons']);
    });

    it('draft, in_review, approved, retired and custom designs are the same 404 as a slug that never existed', async () => {
      const missing = await t.http().get(`/api/catalog/designs/never-existed-${TOKEN}`).expect(404);
      for (const key of [...HIDDEN_STATUSES.map((s) => `h-${s}`), 'custom']) {
        const res = await t.http().get(`/api/catalog/designs/${slugs[key]}`).expect(404);
        expect(res.body).toEqual(missing.body);
      }
    });
  });

  describe('AssetModule (CAT-5, CUS-7)', () => {
    it('CAT-5 serves a watermarked, low-res PNG (never vector) for a published SVG design', async () => {
      const res = await t.http().get(`/api/assets/previews/${previewAssetId}`).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const png = res.body as Buffer;
      expect(res.headers['content-type']).toBe('image/png');
      expect(res.headers['content-security-policy']).toContain("default-src 'none'");
      expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
      // IHDR: width and height at bytes 16..24; 2400x3000 source -> 960x1200.
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([960, 1200]);
      expect(png.toString('latin1')).not.toMatch(/<svg|<script|secret comment/);
    });

    it('never serves a preview of a retired design, nor a master through the preview route', async () => {
      await t.http().get(`/api/assets/previews/${retiredPreviewId}`).expect(404);
      await t.http().get(`/api/assets/previews/${masterAssetId}`).expect(404);
      await t.http().get(`/api/assets/designs/${ids.p1}/master/url`).expect(404);
    });

    it('CUS-7 custom design assets: owner gets a signed preview URL; anonymous and other users get 404; masters stay private', async () => {
      await t.http().get(`/api/assets/designs/${ids.custom}/preview/url`).expect(404);
      await t.http().get(`/api/assets/designs/${ids.custom}/preview/url`).set('Cookie', otherCookie).expect(404);
      const ok = await t.http().get(`/api/assets/designs/${ids.custom}/preview/url`).set('Cookie', ownerCookie).expect(200);
      expect(ok.body.url).toMatch(/\/api\/storage\/local\/uploads\/.+sig=/);
      expect(ok.headers['cache-control']).toBe('private, no-store');
      await t.http().get(`/api/assets/designs/${ids.custom}/master/url`).set('Cookie', ownerCookie).expect(404);
    });
  });

  describe('SEO head injection and sitemap (DECISIONS D2)', () => {
    it('design head carries title, OG and Product JSON-LD; hidden designs are 404 + noindex', async () => {
      const head = (await t.http().get(`/api/seo/head?path=/designs/${slugs.p1}`).expect(200)).body as HeadTags;
      expect(head.status).toBe(200);
      expect(head.title).toContain('Pier walk');
      expect(head.og['og:image']).toContain(`/api/assets/previews/${previewAssetId}`);
      expect(head.jsonLd.find((j) => j['@type'] === 'Product')).toBeTruthy();
      for (const key of ['h-draft', 'h-retired', 'custom']) {
        const h = (await t.http().get(`/api/seo/head?path=/designs/${slugs[key]}`).expect(200)).body as HeadTags;
        expect(h.status).toBe(404);
        expect(h.robots).toContain('noindex');
        expect(JSON.stringify(h)).not.toContain(TOKEN);
      }
    });

    it('render escapes catalog text so a title cannot break out of the head', async () => {
      const res = await t.http().get(`/api/seo/render?path=/designs/${slugs.p2}`).expect(200);
      expect(res.text).toContain('Kitchen dance &lt;/title&gt;&lt;script&gt;');
      expect(res.text).not.toContain('<script>x</script>');
      const missing = await t.http().get('/api/seo/render?path=/couples/not-a-category').expect(404);
      expect(missing.text).toContain('noindex');
    });

    it('private routes are noindex', async () => {
      for (const p of ['/search?q=x', '/wishlist/shared/abc', '/account/orders', '/checkout']) {
        const h = (await t.http().get(`/api/seo/head?path=${encodeURIComponent(p)}`).expect(200)).body as HeadTags;
        expect(h.robots).toContain('noindex');
      }
    });

    it('sitemap lists published couples and kids designs only', async () => {
      const res = await t.http().get('/api/seo/sitemap.xml').expect(200);
      expect(res.text).toContain(`/designs/${slugs.p1}<`);
      expect(res.text).toContain(`/designs/${slugs.k1}<`);
      for (const key of [...HIDDEN_STATUSES.map((s) => `h-${s}`), 'custom']) expect(res.text).not.toContain(slugs[key]);
      const robots = await t.http().get('/api/seo/robots.txt').expect(200);
      expect(robots.text).toContain('Sitemap:');
    });
  });

  describe('rating guard (DECISIONS: Intimate out of the MVP)', () => {
    it('adult ratings are rejected on write by the service guard and by the database', async () => {
      const integrity = t.app.get(DesignIntegrityService);
      const couples = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
      const cat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: couples.id } });
      await expect(integrity.assertPlacement({ rating: 'adult_sensual', collectionId: couples.id, categoryId: cat.id })).rejects.toBeInstanceOf(HttpException);
      await expect(t.prisma.design.update({ where: { id: ids.p1 }, data: { rating: 'adult_explicit' } })).rejects.toThrow(/designs_no_adult_rating_mvp/);
    });
  });
});
