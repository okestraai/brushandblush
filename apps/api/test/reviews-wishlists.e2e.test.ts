import { loadEnv } from '@bb/config';
import type { ReviewListResponse, SharedWishlistDto, WishlistDto } from '@bb/contracts';
import { runSeed } from '../../../prisma/seed';
import { ReviewsService } from '../src/reviews/reviews.service';
import { SettingsService } from '../src/settings/settings.service';
import { createTestApp, parseSetCookies, cookieHeader, uniqueEmail, uniqueIp, type TestApp } from './helpers';

const TOKEN = `rw${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PNG = (marker = '') => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`IHDR fake png ${marker}`)]);

describe('Reviews (CAT-10) and wishlists (CAT-9)', () => {
  let t: TestApp;
  const ids: Record<string, string> = {};
  const slugs: Record<string, string> = {};
  let alice: { cookie: string; userId: string };
  let bob: { cookie: string; userId: string };

  async function signUp(name: string) {
    const email = uniqueEmail('rw');
    const res = await t.http().post('/api/auth/signup').set('X-Forwarded-For', uniqueIp()).send({ email, password: 'reviews test password', name }).expect(201);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email } });
    return { cookie: cookieHeader(parseSetCookies(res.headers['set-cookie']), 'bb_at'), userId: user.id, email };
  }

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, loadEnv(), { writeAssets: false });
    const couples = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    const kids = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'kids' } });
    const cc = await t.prisma.category.findFirstOrThrow({ where: { collectionId: couples.id } });
    const kc = await t.prisma.category.findFirstOrThrow({ where: { collectionId: kids.id } });
    alice = await signUp('Alice Anders');
    bob = await signUp('Bob Brown');
    const make = async (key: string, kidsDesign: boolean, extra: Record<string, unknown> = {}) => {
      const slug = `t-rw-${key}-${TOKEN}`;
      const d = await t.prisma.design.create({
        data: {
          slug,
          title: `${key} ${TOKEN}`,
          collectionId: kidsDesign ? kids.id : couples.id,
          categoryId: kidsDesign ? kc.id : cc.id,
          audience: kidsDesign ? 'kids' : 'couples',
          rating: kidsDesign ? 'kids' : 'general',
          ageBand: kidsDesign ? 'age_3_5' : null,
          detailLevel: 'simple',
          orientation: 'portrait',
          status: 'published',
          publishedAt: new Date(),
          ...extra,
        },
      });
      ids[key] = d.id;
      slugs[key] = slug;
    };
    await make('couple', false);
    await make('couple2', false);
    await make('kid', true);
    await make('draft', false, { status: 'draft' });
    await make('custom', false, { isCustom: true, ownerUserId: alice.userId, collectionId: null, categoryId: null });
  });

  afterAll(async () => {
    await t.prisma.design.deleteMany({ where: { slug: { contains: TOKEN } } });
    await t.close();
  });

  describe('CAT-10 reviews are moderated before display', () => {
    let reviewId = '';

    it('requires sign-in and a visible design', async () => {
      await t.http().post(`/api/catalog/designs/${slugs.couple}/reviews`).field('rating', '5').expect(401);
      await t.http().post(`/api/catalog/designs/${slugs.draft}/reviews`).set('Cookie', alice.cookie).field('rating', '5').expect(404);
      await t.http().post(`/api/catalog/designs/${slugs.custom}/reviews`).set('Cookie', alice.cookie).field('rating', '5').expect(404);
      await t.http().get(`/api/catalog/designs/${slugs.draft}/reviews`).expect(404);
    });

    it('validates rating, photo type (from bytes) and refuses photos the classifier rejects', async () => {
      await t.http().post(`/api/catalog/designs/${slugs.couple}/reviews`).set('Cookie', alice.cookie).field('rating', '6').expect(400);
      await t.http()
        .post(`/api/catalog/designs/${slugs.couple}/reviews`)
        .set('Cookie', alice.cookie)
        .field('rating', '5')
        .attach('photos', Buffer.from('GIF89a not allowed'), { filename: 'photo.png', contentType: 'image/png' })
        .expect(415);
      await t.http()
        .post(`/api/catalog/designs/${slugs.couple}/reviews`)
        .set('Cookie', alice.cookie)
        .field('rating', '5')
        .attach('photos', PNG('BB_TEST:nudity=0.95'), { filename: 'p.png', contentType: 'image/png' })
        .expect(422);
    });

    it('a submitted review is pending, opens a review moderation case and is not shown publicly', async () => {
      const res = await t.http()
        .post(`/api/catalog/designs/${slugs.couple}/reviews`)
        .set('Cookie', alice.cookie)
        .field('rating', '4')
        .field('title', 'Lovely evening')
        .field('body', 'We finished it in two nights.')
        .attach('photos', PNG(), { filename: 'finished.png', contentType: 'image/png' })
        .expect(201);
      expect(res.body.status).toBe('pending');
      reviewId = res.body.id;
      const kase = await t.prisma.moderationCase.findFirstOrThrow({ where: { subjectType: 'review', subjectId: reviewId } });
      expect(kase.queue).toBe('review');
      expect(kase.status).toBe('open');
      const list = (await t.http().get(`/api/catalog/designs/${slugs.couple}/reviews`).expect(200)).body as ReviewListResponse;
      expect(list.items).toEqual([]);
      expect(list.summary.count).toBe(0);
    });

    it('moderation routes are staff-only', async () => {
      await t.http().get('/api/reviews/moderation').expect(401);
      await t.http().get('/api/reviews/moderation').set('Cookie', alice.cookie).expect(403);
      await t.http().post(`/api/reviews/${reviewId}/decision`).set('Cookie', alice.cookie).send({ decision: 'approve' }).expect(403);
    });

    it('once approved it shows with a signed photo URL, first name + initial only, and the case is closed and audited', async () => {
      const staff = await t.prisma.user.create({ data: { email: uniqueEmail('mod'), role: 'moderator' } });
      await t.app.get(ReviewsService).decide(reviewId, { decision: 'approve' }, { userId: staff.id, role: 'moderator', mfa: true });
      const list = (await t.http().get(`/api/catalog/designs/${slugs.couple}/reviews`).expect(200)).body as ReviewListResponse;
      expect(list.items).toHaveLength(1);
      expect(list.items[0].authorName).toBe('Alice A.');
      expect(JSON.stringify(list)).not.toContain('@');
      expect(list.items[0].photoUrls[0]).toMatch(/\/api\/storage\/local\/uploads\/reviews\/.+sig=/);
      expect(list.summary).toMatchObject({ average: 4, count: 1, distribution: [0, 0, 0, 1, 0] });
      const kase = await t.prisma.moderationCase.findFirstOrThrow({ where: { subjectType: 'review', subjectId: reviewId } });
      expect(kase.status).toBe('decided');
      expect(await t.prisma.auditLog.count({ where: { subjectType: 'review', subjectId: reviewId, action: 'review.approve' } })).toBe(1);
      const detail = await t.http().get(`/api/catalog/designs/${slugs.couple}`).expect(200);
      expect(detail.body.reviewSummary).toEqual({ average: 4, count: 1 });
    });

    it('editing an approved review sends it back to pending and hides it again', async () => {
      await t.http().post(`/api/catalog/designs/${slugs.couple}/reviews`).set('Cookie', alice.cookie).field('rating', '2').field('body', 'changed my mind').expect(201);
      const list = (await t.http().get(`/api/catalog/designs/${slugs.couple}/reviews`).expect(200)).body as ReviewListResponse;
      expect(list.items).toEqual([]);
      expect(await t.prisma.moderationCase.count({ where: { subjectType: 'review', subjectId: reviewId, status: 'open' } })).toBe(1);
    });

    it('rejected reviews never show', async () => {
      const res = await t.http().post(`/api/catalog/designs/${slugs.couple}/reviews`).set('Cookie', bob.cookie).field('rating', '1').field('body', 'spam spam').expect(201);
      const staff = await t.prisma.user.create({ data: { email: uniqueEmail('mod'), role: 'moderator' } });
      await t.app.get(ReviewsService).decide(res.body.id, { decision: 'reject', note: 'spam' }, { userId: staff.id, role: 'moderator', mfa: true });
      const list = (await t.http().get(`/api/catalog/designs/${slugs.couple}/reviews`).expect(200)).body as ReviewListResponse;
      expect(list.items.map((r) => r.id)).not.toContain(res.body.id);
    });
  });

  describe('CAT-9 wishlists with a shared link', () => {
    let token = '';

    it('requires sign-in', async () => {
      await t.http().get('/api/wishlist').expect(401);
      await t.http().put(`/api/wishlist/items/${ids.couple}`).expect(401);
    });

    it('saves visible designs only and returns kids and couples as separate lists (CAT-7)', async () => {
      await t.http().put(`/api/wishlist/items/${ids.couple}`).set('Cookie', bob.cookie).expect(200);
      await t.http().put(`/api/wishlist/items/${ids.couple2}`).set('Cookie', bob.cookie).expect(200);
      const w = (await t.http().put(`/api/wishlist/items/${ids.kid}`).set('Cookie', bob.cookie).expect(200)).body as WishlistDto;
      expect(w.couples.map((d) => d.id).sort()).toEqual([ids.couple, ids.couple2].sort());
      expect(w.kids.map((d) => d.id)).toEqual([ids.kid]);
      expect(w.couples.every((d) => d.audience === 'couples')).toBe(true);
      await t.http().put(`/api/wishlist/items/${ids.draft}`).set('Cookie', bob.cookie).expect(404);
      await t.http().put(`/api/wishlist/items/${ids.custom}`).set('Cookie', alice.cookie).expect(404);
      await t.http().put(`/api/wishlist/items/${ids.custom}`).set('Cookie', bob.cookie).expect(404);
    });

    it('creates a share token; the shared view is public, read-only and shows no email', async () => {
      const share = await t.http().post('/api/wishlist/share').set('Cookie', bob.cookie).expect(200);
      token = share.body.shareToken;
      expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/);
      expect(share.body.sharePath).toBe(`/wishlist/shared/${token}`);
      const again = await t.http().post('/api/wishlist/share').set('Cookie', bob.cookie).expect(200);
      expect(again.body.shareToken).toBe(token);
      const res = await t.http().get(`/api/wishlists/shared/${token}`).expect(200);
      const shared = res.body as SharedWishlistDto;
      expect(res.headers['x-robots-tag']).toContain('noindex');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(shared.ownerName).toBe('Bob');
      expect(shared.couples).toHaveLength(2);
      expect(shared.kids).toHaveLength(1);
      expect(JSON.stringify(shared)).not.toMatch(/@|userId/);
    });

    it('a design retired after saving disappears from both views and is counted, not named', async () => {
      await t.prisma.design.update({ where: { id: ids.couple2 }, data: { status: 'retired', retiredAt: new Date() } });
      const shared = (await t.http().get(`/api/wishlists/shared/${token}`).expect(200)).body as SharedWishlistDto;
      expect(shared.couples.map((d) => d.id)).toEqual([ids.couple]);
      const mine = (await t.http().get('/api/wishlist').set('Cookie', bob.cookie).expect(200)).body as WishlistDto;
      expect(mine.unavailableCount).toBe(1);
      expect(JSON.stringify(mine)).not.toContain(slugs.couple2);
    });

    it('rotating kills the old link; revoking kills the link; malformed tokens are 404', async () => {
      const rotated = await t.http().post('/api/wishlist/share?rotate=1').set('Cookie', bob.cookie).expect(200);
      expect(rotated.body.shareToken).not.toBe(token);
      await t.http().get(`/api/wishlists/shared/${token}`).expect(404);
      await t.http().get(`/api/wishlists/shared/${rotated.body.shareToken}`).expect(200);
      await t.http().delete('/api/wishlist/share').set('Cookie', bob.cookie).expect(204);
      await t.http().get(`/api/wishlists/shared/${rotated.body.shareToken}`).expect(404);
      await t.http().get('/api/wishlists/shared/short').expect(404);
      await t.http().get(`/api/wishlists/shared/${'x'.repeat(24)}`).expect(404);
    });

    it('removing an item works and the WISHLISTS_ENABLED switch turns the feature off', async () => {
      const w = (await t.http().delete(`/api/wishlist/items/${ids.kid}`).set('Cookie', bob.cookie).expect(200)).body as WishlistDto;
      expect(w.kids).toEqual([]);
      const settings = t.app.get(SettingsService);
      const before = await t.prisma.appSetting.findUnique({ where: { storefront_key: { storefront: 'main', key: 'WISHLISTS_ENABLED' } } });
      await t.prisma.appSetting.upsert({
        where: { storefront_key: { storefront: 'main', key: 'WISHLISTS_ENABLED' } },
        create: { storefront: 'main', key: 'WISHLISTS_ENABLED', value: false },
        update: { value: false },
      });
      settings.clearCache();
      try {
        await t.http().get('/api/wishlist').set('Cookie', bob.cookie).expect(503);
      } finally {
        if (before) await t.prisma.appSetting.update({ where: { storefront_key: { storefront: 'main', key: 'WISHLISTS_ENABLED' } }, data: { value: before.value as boolean } });
        else await t.prisma.appSetting.delete({ where: { storefront_key: { storefront: 'main', key: 'WISHLISTS_ENABLED' } } });
        settings.clearCache();
      }
    });
  });
});
