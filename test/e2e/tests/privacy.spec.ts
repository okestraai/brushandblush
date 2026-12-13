import type { APIRequestContext } from '@playwright/test';
import { test, expect, E2E } from '../fixtures';
import { db } from '../fixtures/db';
import { LeakScanner } from '../fixtures/leak-scanner';

/**
 * Privacy and separation suite (gate-integrity-plan §4, EC-MVP-01/02/04). Routes from
 * `CATALOG_ROUTES` (packages/contracts/src/catalog-gate.ts). If the running API doesn't serve the catalog
 * yet (the compose API runs the built dist), the tests skip with a note instead of passing vacuously.
 */
const R = {
  designs: '/api/catalog/designs',
  design: (s: string) => `/api/catalog/designs/${encodeURIComponent(s)}`,
  similar: (s: string) => `/api/catalog/designs/${encodeURIComponent(s)}/similar`,
  reviews: (s: string) => `/api/catalog/designs/${encodeURIComponent(s)}/reviews`,
  home: '/api/catalog/home',
  view: (s: string) => `/api/catalog/views/${encodeURIComponent(s)}`,
  assetUrl: (id: string, kind: string) => `/api/assets/designs/${encodeURIComponent(id)}/${kind}/url`,
  seoHead: '/api/seo/head',
  sitemap: '/api/seo/sitemap.xml',
};

async function publishedSlug(audience: 'couples' | 'kids' = 'couples'): Promise<string> {
  const d = await db().design.findFirstOrThrow({ where: { status: 'published', isCustom: false, audience, publishedAt: { lte: new Date() } }, orderBy: { slug: 'asc' } });
  return d.slug;
}

async function requireCatalog(request: APIRequestContext): Promise<void> {
  const res = await request.get(`${E2E.apiUrl}${R.design(await publishedSlug())}`);
  test.skip(res.status() === 404, 'catalog routes not deployed in the running API yet (rebuild the api image)');
}

/** Strip per-request noise before comparing a hidden-design 404 with a never-existed 404. */
const norm = (body: string) => body.replace(/"requestId":"[^"]*"/g, '');

test.describe('privacy: unpublished, retired and custom designs never leak (EC-MVP-01, EC-MVP-02)', () => {
  test('EC-MVP-01 CAT-1 hidden designs by slug give the same 404 as a slug that never existed', async ({ request, canaries }) => {
    await requireCatalog(request);
    const never = await request.get(`${E2E.apiUrl}${R.design('qa-never-existed-' + Date.now())}`);
    expect(never.status()).toBe(404);
    for (const c of [canaries.draft, canaries.inReview, canaries.approved, canaries.scheduled, canaries.retired, canaries.customA]) {
      for (const key of [c.slug, c.id, c.slug.toUpperCase()]) {
        const res = await request.get(`${E2E.apiUrl}${R.design(key)}`);
        expect(res.status(), `${c.token} via ${key}`).toBe(404);
        expect(norm(await res.text()), key).toBe(norm(await never.text()));
      }
    }
  });

  test('EC-MVP-02 §12 customer B cannot read customer A\'s custom design or get a signed URL for it', async ({ request, canaries, customerB, customerA }) => {
    await requireCatalog(request);
    const asB = { headers: { cookie: customerB.cookie } };
    expect((await request.get(`${E2E.apiUrl}${R.design(canaries.customA.slug)}`, asB)).status()).toBe(404);
    for (const kind of ['preview', 'master', 'print', 'coloured_example']) {
      const res = await request.get(`${E2E.apiUrl}${R.assetUrl(canaries.customA.id, kind)}`, asB);
      expect([403, 404], `${kind} as B`).toContain(res.status());
      expect(await res.text()).not.toMatch(/sig=|sv=|se=/);
      const anon = await request.get(`${E2E.apiUrl}${R.assetUrl(canaries.customA.id, kind)}`, { headers: { cookie: '' } });
      expect([401, 403, 404], `${kind} anon`).toContain(anon.status());
    }
    // A is the owner; the design page itself still isn't a catalog page (custom designs live in A's account).
    expect(customerA.id).toBe(canaries.customA.ownerId);
  });

  test('U-01 U-03 U-04 lists, search, home, Groups, similar, reviews, SEO head and sitemap carry no canary', async ({ request, canaries }) => {
    await requireCatalog(request);
    const tokens = [canaries.draft, canaries.inReview, canaries.approved, canaries.scheduled, canaries.retired, canaries.customA].flatMap((c) => [c.token, c.id]);
    const scanner = new LeakScanner([]).forbid(...tokens);
    const slug = await publishedSlug();
    const urls = [
      R.home,
      `${R.designs}?collection=couples&pageSize=96`,
      `${R.designs}?collection=couples&sort=newest&pageSize=96`,
      `${R.designs}?q=QACANARY`,
      `${R.designs}?q=${encodeURIComponent(canaries.draft.token)}`,
      `${R.designs}?audience=couples&q=title`,
      `${R.designs}?collection=couples&status=draft&includeRetired=1&isCustom=true`,
      R.view('groups'),
      R.similar(slug),
      R.reviews(slug),
      `${R.seoHead}?path=${encodeURIComponent('/designs/' + canaries.draft.slug)}`,
      `${R.seoHead}?path=${encodeURIComponent('/designs/' + canaries.customA.slug)}`,
      R.sitemap,
    ];
    for (const u of urls) {
      const res = await request.get(`${E2E.apiUrl}${u}`);
      expect(res.status(), u).toBeLessThan(500);
      await scanner.inspectText(u, res.headers(), await res.text());
    }
    expect(await scanner.settle()).toEqual([]);
  });

  test('U-01 totals exclude hidden rows', async ({ request, canaries }) => {
    await requireCatalog(request);
    const visible = await db().design.count({ where: { status: 'published', isCustom: false, audience: 'couples', publishedAt: { lte: new Date() }, retiredAt: null } });
    const res = await request.get(`${E2E.apiUrl}${R.designs}?collection=couples&pageSize=1`);
    const body = (await res.json()) as { total: number };
    expect(body.total).toBe(visible);
    expect(canaries.draft.id).toBeTruthy();
  });
});

test.describe('separation: kids and couples never mix (EC-MVP-04, CAT-7)', () => {
  test('EC-MVP-04 CAT-7 every list scope holds one audience; Groups holds couples only', async ({ request }) => {
    await requireCatalog(request);
    const audiences = async (u: string) => {
      const res = await request.get(`${E2E.apiUrl}${u}`);
      expect(res.status(), u).toBe(200);
      const body = (await res.json()) as { items: { slug: string }[] };
      const slugs = body.items.map((i) => i.slug);
      const rows = await db().design.findMany({ where: { slug: { in: slugs } }, select: { audience: true } });
      return new Set(rows.map((r) => r.audience));
    };
    expect([...(await audiences(`${R.designs}?collection=kids&pageSize=96`))]).toEqual(['kids']);
    expect([...(await audiences(`${R.designs}?collection=couples&pageSize=96`))]).toEqual(['couples']);
    expect([...(await audiences(R.view('groups')))]).toEqual(['couples']);
    expect([...(await audiences(`${R.designs}?audience=kids&q=a`))].filter((a) => a !== 'kids')).toEqual([]);
    expect([...(await audiences(R.similar(await publishedSlug('kids'))))].filter((a) => a !== 'kids')).toEqual([]);
  });

  test('K-06 ANA-4 kids pages make no third-party requests', async ({ page, scanner, request }) => {
    await requireCatalog(request);
    await page.goto('/kids');
    await page.waitForLoadState('networkidle');
    expect(scanner.thirdPartyRequests).toEqual([]);
  });
});
