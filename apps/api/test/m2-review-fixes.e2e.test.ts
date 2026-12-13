/**
 * QA review of M2 (tasks/review-M2.md), moved here from test/e2e/api/m2-review.qa.test.ts once fixed.
 * M2-F01..F06 plus extra assertions for the fixes (MOD-9/MOD-10 legal hold, kids text-only reviews, MOD-14 photo access).
 */
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { loadEnv } from '@bb/config';
import { runSeed } from '../../../prisma/seed';
import { STORAGE_SERVICE, type StorageService } from '../src/providers/storage/storage-service';
import { HASH_MATCHER, type MockHashMatcher } from '../src/providers/safety/hash-matcher';
import { ReviewsService } from '../src/reviews/reviews.service';
import { createTestApp, cookieHeader, parseSetCookies, uniqueEmail, uniqueIp, type TestApp } from './helpers';

const TOKEN = `qam2${Date.now().toString(36)}`;
const PNG = (marker = '') => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`IHDR fake png ${marker}`)]);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const textBody = (r: any, cb: (e: Error | null, b: string) => void) => {
  let data = '';
  r.on('data', (c: Buffer) => (data += c.toString()));
  r.on('end', () => cb(null, data));
};

describe('M2 QA fixes (MOD-9, MOD-10, MOD-14, CAT-5, CAT-1, CUS-7, ACC-4, NFR-6, CAT-10)', () => {
  let t: TestApp;
  let couples: { id: string };
  let cat: { id: string };
  const created: string[] = [];

  async function signUp(name = 'QA Customer') {
    const email = uniqueEmail('qa-m2');
    const res = await t.http().post('/api/auth/signup').set('X-Forwarded-For', uniqueIp()).send({ email, password: 'qa m2 password 1', name }).expect(201);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email } });
    return { userId: user.id, cookie: cookieHeader(parseSetCookies(res.headers['set-cookie']), 'bb_at') };
  }

  async function design(key: string, over: Record<string, unknown> = {}) {
    const d = await t.prisma.design.create({
      data: {
        slug: `qa-m2-${key}-${TOKEN}`,
        title: `QA ${key} ${TOKEN}`,
        collectionId: couples.id,
        categoryId: cat.id,
        audience: 'couples',
        rating: 'general',
        detailLevel: 'simple',
        orientation: 'portrait',
        status: 'published',
        publishedAt: new Date(Date.now() - 86_400_000),
        ...over,
      },
    });
    created.push(d.id);
    return d;
  }

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, loadEnv(), { writeAssets: false });
    couples = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    cat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: couples.id } });
  });
  afterAll(async () => {
    await t.prisma.designAsset.deleteMany({ where: { designId: { in: created } } });
    await t.prisma.design.deleteMany({ where: { id: { in: created } } });
    await t.close();
  });

  it('M2-F01 MOD-9 MOD-14 a review photo on the known-CSAM hash list is refused before storage and never reaches staff', async () => {
    const d = await design('review-photo');
    const { cookie } = await signUp();
    const photo = PNG(`csam-test-${TOKEN}`);
    (t.app.get(HASH_MATCHER) as MockHashMatcher).addTestHash(photo);
    const res = await t.http().post(`/api/catalog/designs/${d.slug}/reviews`).set('Cookie', cookie).field('rating', '5').field('body', 'Lovely').attach('photos', photo, 'p.png');
    expect(res.status).toBeGreaterThanOrEqual(400);
    const stored = await t.prisma.review.findFirst({ where: { designId: d.id } });
    expect(stored?.photoKeys ?? []).toEqual([]);
    expect(res.body.code).toBe('photo_refused'); // same generic refusal as any refused photo
    const user = await t.prisma.user.findFirstOrThrow({ where: { reviews: { none: {} }, uploads: { some: { refusalReason: 'known_csam_hash_match', scanResults: { path: ['source'], equals: 'review_photo' } } } }, orderBy: { createdAt: 'desc' } });
    expect(user.disabledAt).not.toBeNull();
    const upload = await t.prisma.upload.findFirstOrThrow({ where: { userId: user.id } });
    expect(upload.status).toBe('frozen');
    const kase = await t.prisma.moderationCase.findFirstOrThrow({ where: { subjectType: 'upload', subjectId: upload.id } });
    expect(kase).toMatchObject({ queue: 'upload', decision: 'escalate' });
    expect(await t.prisma.moderationCase.count({ where: { subjectType: 'review', reason: { contains: 'hash' } } })).toBe(0);
  });

  it('M2-F08 CAT-10 reviews of kids designs are text-only for now', async () => {
    const kids = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'kids' } });
    const kcat = await t.prisma.category.findFirstOrThrow({ where: { collectionId: kids.id } });
    const d = await design('kids-photo', { collectionId: kids.id, categoryId: kcat.id, audience: 'kids', rating: 'kids', ageBand: 'age_6_8' });
    const { cookie } = await signUp();
    const res = await t.http().post(`/api/catalog/designs/${d.slug}/reviews`).set('Cookie', cookie).field('rating', '5').attach('photos', PNG('kid'), 'p.png').expect(422);
    expect(res.body.code).toBe('photos_not_accepted');
    await t.http().post(`/api/catalog/designs/${d.slug}/reviews`).set('Cookie', cookie).field('rating', '5').field('body', 'Great fun').expect(201);
    expect((await t.http().get(`/api/catalog/designs/${d.slug}/reviews`).expect(200)).body.photosEnabled).toBe(false);
    const couplesDesign = await design('photos-on');
    expect((await t.http().get(`/api/catalog/designs/${couplesDesign.slug}/reviews`).expect(200)).body.photosEnabled).toBe(true);
  });

  it('M2-F02 CAT-5 DIG-1 a served preview never contains the recoverable source vector', async () => {
    const d = await design('svg-preview');
    const storage = t.app.get<StorageService>(STORAGE_SERVICE);
    const marker = `M10 10 L ${Date.now() % 9999} 20`; // unique path data standing in for the real line art
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2400 3000"><path d="${marker}" stroke="#000"/></svg>`;
    const key = `qa/${TOKEN}/preview.svg`;
    await storage.put({ container: 'previews', key, body: Buffer.from(svg), contentType: 'image/svg+xml' });
    const a = await t.prisma.designAsset.create({ data: { designId: d.id, kind: 'preview', container: 'previews', storageKey: key, contentType: 'image/svg+xml', widthPx: 2400, heightPx: 3000 } });
    const res = await t.http().get(`/api/assets/previews/${a.id}`).buffer(true).parse(textBody).expect(200);
    const body = res.body as string;
    const embedded = [...body.matchAll(/base64,([A-Za-z0-9+/=]+)/g)].map((m) => Buffer.from(m[1], 'base64').toString());
    expect(body).not.toContain(marker);
    for (const inner of embedded) expect(inner).not.toContain(marker);
  });

  it('M2-F03a CAT-1 a published design with a future publishedAt (scheduled) is not visible yet', async () => {
    const d = await design('future', { publishedAt: new Date(Date.now() + 7 * 86_400_000), scheduledAt: new Date(Date.now() + 7 * 86_400_000) });
    await t.http().get(`/api/catalog/designs/${d.slug}`).expect(404);
  });

  it('M2-F03b ADM-5 a design with retiredAt set is not visible even if its status was left at published', async () => {
    const d = await design('retired-flag', { retiredAt: new Date() });
    await t.http().get(`/api/catalog/designs/${d.slug}`).expect(404);
  });

  it('M2-F04 §12 G-36 the store-owner staff role does not get signed URLs for a customer\'s custom outline (moderators only)', async () => {
    const customer = await signUp();
    const custom = await t.prisma.design.create({
      data: { slug: `qa-m2-custom-${TOKEN}`, title: 'QA custom', audience: 'couples', rating: 'general', detailLevel: 'medium', orientation: 'portrait', isCustom: true, ownerUserId: customer.userId, status: 'published' },
    });
    created.push(custom.id);
    const storage = t.app.get<StorageService>(STORAGE_SERVICE);
    await storage.put({ container: 'masters', key: `qa/${TOKEN}/custom-master.svg`, body: Buffer.from('<svg/>'), contentType: 'image/svg+xml' });
    await t.prisma.designAsset.create({ data: { designId: custom.id, kind: 'master', container: 'masters', storageKey: `qa/${TOKEN}/custom-master.svg`, contentType: 'image/svg+xml' } });
    // TOTP-verified store owner.
    const email = uniqueEmail('qa-m2-owner');
    await t.prisma.user.create({ data: { email, role: 'owner', passwordHash: await bcrypt.hash('owner pw 12345', 4), emailVerifiedAt: new Date() } });
    const first = await t.http().post('/api/auth/signin').set('X-Forwarded-For', uniqueIp()).send({ email, password: 'owner pw 12345' }).expect(200);
    const setup = await t.http().post('/api/auth/mfa/setup').send({ mfaToken: first.body.mfaToken }).expect(200);
    const on = await t.http().post('/api/auth/mfa/enable').send({ mfaToken: first.body.mfaToken, code: authenticator.generate(setup.body.secret) }).expect(200);
    const ownerCookie = cookieHeader(parseSetCookies(on.headers['set-cookie']), 'bb_at');
    await t.http().get(`/api/assets/designs/${custom.id}/master/url`).set('Cookie', ownerCookie).expect(404);
  });

  it('M2-F05 ACC-4 a disabled customer is cut off from @Authenticated routes at once', async () => {
    const c = await signUp();
    await t.http().get('/api/wishlist').set('Cookie', c.cookie).expect(200);
    await t.prisma.user.update({ where: { id: c.userId }, data: { disabledAt: new Date() } });
    await t.http().get('/api/wishlist').set('Cookie', c.cookie).expect(401);
  });

  it('M2-F06 NFR-6 review submissions are rate-limited per account', async () => {
    const { cookie } = await signUp();
    const codes: number[] = [];
    for (let i = 0; i < 15; i++) {
      const d = await design(`rl-${i}`);
      const r = await t.http().post(`/api/catalog/designs/${d.slug}/reviews`).set('Cookie', cookie).field('rating', '4').field('body', `r${i}`);
      codes.push(r.status);
    }
    expect(codes).toContain(429);
  });

  it('M2-F01 photo reviews are unavailable in production while either safety driver is a mock (text reviews stay on)', () => {
    const svc = (env: Record<string, string>) => (Object.assign(Object.create(ReviewsService.prototype) as object, { env }) as unknown as { photosAvailable(): boolean }).photosAvailable();
    expect(svc({ NODE_ENV: 'production', CONTENT_CLASSIFIER_DRIVER: 'mock', HASH_MATCHER_DRIVER: 'mock' })).toBe(false);
    expect(svc({ NODE_ENV: 'development', CONTENT_CLASSIFIER_DRIVER: 'mock', HASH_MATCHER_DRIVER: 'mock' })).toBe(true);
  });

  it('MOD-14 review photos in the moderation queue are shown to moderators only, and each view is logged', async () => {
    const d = await design('mod14');
    const { cookie } = await signUp('Photo Person');
    const res = await t.http().post(`/api/catalog/designs/${d.slug}/reviews`).set('Cookie', cookie).field('rating', '5').attach('photos', PNG(`mod14-${TOKEN}`), 'p.png').expect(201);
    const svc = t.app.get(ReviewsService);
    const staffId = (await t.prisma.user.create({ data: { email: uniqueEmail('mod14'), role: 'moderator' } })).id;
    const find = (items: Array<{ id: string; photoUrls: string[] }>) => items.find((i) => i.id === res.body.id);
    let reviewerView: { photoUrls: string[] } | undefined;
    let moderatorView: { photoUrls: string[] } | undefined;
    for (let page = 1; page < 40 && !(reviewerView && moderatorView); page++) {
      reviewerView ??= find((await svc.moderationList({ userId: staffId, role: 'reviewer', mfa: true }, 'pending', page, 100)).items);
      moderatorView ??= find((await svc.moderationList({ userId: staffId, role: 'moderator', mfa: true }, 'pending', page, 100)).items);
    }
    expect(reviewerView?.photoUrls).toEqual([]);
    expect(moderatorView?.photoUrls).toHaveLength(1);
    expect(await t.prisma.auditLog.count({ where: { actorId: staffId, action: 'review.photos_view' } })).toBeGreaterThan(0);
  });
});
