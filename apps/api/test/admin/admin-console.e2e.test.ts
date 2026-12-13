import jwt from 'jsonwebtoken';
import { loadEnv } from '@bb/config';
import { AUTH_COOKIES, type StaffRole } from '@bb/contracts';
import { runSeed } from '../../../../prisma/seed';
import { AssetService } from '../../src/assets/asset.service';
import { DesignAdminService } from '../../src/admin/design-admin.service';
import { createTestApp, uniqueEmail, type TestApp } from '../helpers';

/**
 * M6 admin console API: ADM-1, ADM-3, ADM-4, ADM-5, ADM-6, ADM-7, ADM-10, MOD-1, MOD-3, MOD-6, SEED-7, SEED-8, G-15.
 * Staff sessions are forged access tokens for TOTP-enrolled users (the TOTP sign-in itself is covered in auth tests).
 */
describe('M6 admin console API', () => {
  let t: TestApp;
  const env = loadEnv();
  const stamp = Date.now().toString(36);
  const designIds: string[] = [];
  const categoryIds: string[] = [];
  let couplesId = '';
  let kidsId = '';
  let couplesCat = '';
  let kidsCat = '';
  let otherCouplesCat = '';
  const staff: Partial<Record<StaffRole | 'reviewer2', { id: string; cookie: string }>> = {};

  async function makeStaff(key: StaffRole | 'reviewer2') {
    const role: StaffRole = key === 'reviewer2' ? 'reviewer' : key;
    const u = await t.prisma.user.create({ data: { email: uniqueEmail(`adm-${key}`), role, emailVerifiedAt: new Date(), totpSecretEnc: 'v1:placeholder', totpEnabledAt: new Date() } });
    const token = jwt.sign({ sub: u.id, role, mfa: true, typ: 'access' }, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', expiresIn: 600 });
    staff[key] = { id: u.id, cookie: `${AUTH_COOKIES.access}=${token}` };
  }
  const as = (key: StaffRole | 'reviewer2') => staff[key]!.cookie;

  let n = 0;
  async function makeDesign(opts: { kids?: boolean; categoryId?: string; checksPassed?: boolean; status?: 'in_review' | 'approved' | 'published' } = {}) {
    const kids = opts.kids ?? false;
    const d = await t.prisma.design.create({
      data: {
        slug: `adm-${stamp}-${++n}`,
        title: `Admin test ${n}`,
        collectionId: kids ? kidsId : couplesId,
        categoryId: opts.categoryId ?? (kids ? kidsCat : couplesCat),
        audience: kids ? 'kids' : 'couples',
        rating: kids ? 'kids' : 'general',
        ageBand: kids ? 'age_6_8' : null,
        detailLevel: 'simple',
        orientation: 'portrait',
        pairing: kids ? 'not_applicable' : 'two_women',
        status: opts.status ?? 'in_review',
        ...(opts.status === 'published' ? { publishedAt: new Date() } : {}),
        assets: { create: [{ kind: 'preview', container: 'previews', storageKey: `designs/adm-${stamp}-${n}/preview.png`, contentType: 'image/png' }] },
        generation: { create: { rowKey: `adm/${n}`, scene: 'test', templateId: 'lineart', templateVersion: 1, prompt: 'p', negativePrompt: '', generator: 'placeholder', modelVersion: 'placeholder-outline-v1', llmModel: 'mock-llm', checks: {}, checksPassed: opts.checksPassed ?? true, proposedRating: kids ? 'kids' : 'general' } },
      },
    });
    designIds.push(d.id);
    return d;
  }

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma as never, env, { writeAssets: false });
    const couples = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    const kids = await t.prisma.collection.findFirstOrThrow({ where: { slug: 'kids' } });
    couplesId = couples.id;
    kidsId = kids.id;
    // Own categories so the queue and bulk filters see only this suite's designs.
    const mk = async (collectionId: string, slug: string) => (await t.prisma.category.create({ data: { collectionId, slug: `${slug}-${stamp}`, name: `Admin test ${slug}` } })).id;
    couplesCat = await mk(couplesId, 'adm-couples');
    kidsCat = await mk(kidsId, 'adm-kids');
    otherCouplesCat = await mk(couplesId, 'adm-couples-2');
    categoryIds.push(couplesCat, kidsCat, otherCouplesCat);
    for (const k of ['owner', 'content_manager', 'reviewer', 'reviewer2', 'support', 'moderator'] as const) await makeStaff(k);
  });

  afterAll(async () => {
    await t.prisma.design.deleteMany({ where: { id: { in: designIds } } });
    await t.prisma.category.deleteMany({ where: { id: { in: categoryIds } } });
    await t.close();
  });

  describe('ADM-1 role-scoped areas', () => {
    it('ADM-1 each role gets its own areas; the owner gets all but uploads (G-36)', async () => {
      const r = await t.http().get('/api/admin/areas').set('Cookie', as('reviewer')).expect(200);
      expect(r.body).toEqual({ role: 'reviewer', areas: ['review', 'catalog', 'reviews'] });
      const o = await t.http().get('/api/admin/areas').set('Cookie', as('owner')).expect(200);
      expect(o.body.areas).not.toContain('uploads');
      expect(o.body.areas).toEqual(expect.arrayContaining(['review', 'orders', 'settings', 'audit']));
      expect((await t.http().get('/api/admin/areas').set('Cookie', as('support')).expect(200)).body.areas).toEqual(['orders']);
    });

    it('ADM-1 routes follow the areas: support cannot open the review queue, reviewers cannot open orders or the audit log', async () => {
      await t.http().get('/api/admin/review/queue').set('Cookie', as('support')).expect(403);
      await t.http().get('/api/admin/orders').set('Cookie', as('reviewer')).expect(403);
      await t.http().get('/api/admin/audit').set('Cookie', as('content_manager')).expect(403);
      await t.http().get('/api/admin/review/queue').expect(401);
      await t.http().get('/api/admin/review/queue').set('Cookie', as('owner')).expect(200);
    });

    it('ADM-1 counts for the nav badges are numbers only', async () => {
      const r = await t.http().get('/api/admin/counts').set('Cookie', as('owner')).expect(200);
      expect(Object.values(r.body).every((v) => typeof v === 'number')).toBe(true);
    });
  });

  describe('review queue (ADM-3, MOD-1, MOD-3, MOD-6)', () => {
    it('MOD-1 a general design publishes after one approval; the decision is logged with the confirmed rating', async () => {
      const d = await makeDesign();
      const r = await t.http().post(`/api/admin/review/designs/${d.id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve', tags: ['Beach', 'beach', 'sun'] }).expect(200);
      expect(r.body).toEqual({ status: 'published', stage: 'first' });
      const after = await t.prisma.design.findUniqueOrThrow({ where: { id: d.id }, include: { designReviews: true } });
      expect(after.publishedAt).not.toBeNull();
      expect(after.tags).toEqual(['beach', 'sun']);
      expect(after.designReviews).toMatchObject([{ decision: 'approve', stage: 'first', bulk: false, ratingConfirmed: 'general', reviewerId: staff.reviewer!.id }]);
      expect(await t.prisma.auditLog.count({ where: { action: 'design.review.approve', subjectId: d.id } })).toBe(1);
      // Already decided: the second reviewer gets a conflict, not a silent overwrite.
      const c = await t.http().post(`/api/admin/review/designs/${d.id}/decision`).set('Cookie', as('reviewer2')).send({ decision: 'reject' }).expect(409);
      expect(c.body.code).toBe('already_decided');
    });

    it('MOD-6 kids designs need two approvals from two different reviewers', async () => {
      const d = await makeDesign({ kids: true });
      const first = await t.http().post(`/api/admin/review/designs/${d.id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve' }).expect(200);
      expect(first.body).toEqual({ status: 'in_review', stage: 'first' });
      const queue = await t.http().get(`/api/admin/review/queue?categoryId=${kidsCat}&stage=needs_second`).set('Cookie', as('reviewer')).expect(200);
      expect(queue.body.items.map((i: { id: string }) => i.id)).toContain(d.id);
      expect(queue.body.items.find((i: { id: string }) => i.id === d.id)).toMatchObject({ needsSecondReview: true, approvals: [{ reviewerId: staff.reviewer!.id, stage: 'first', bulk: false }] });
      const same = await t.http().post(`/api/admin/review/designs/${d.id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve' }).expect(409);
      expect(same.body.code).toBe('second_reviewer_required');
      const second = await t.http().post(`/api/admin/review/designs/${d.id}/decision`).set('Cookie', as('reviewer2')).send({ decision: 'approve' }).expect(200);
      expect(second.body).toEqual({ status: 'published', stage: 'second' });
    });

    it('MOD-1 reject retires the design and purges its cached previews; send back returns it to draft', async () => {
      const purge = vi.spyOn(t.app.get(AssetService), 'purge');
      const a = await makeDesign();
      await t.http().post(`/api/admin/review/designs/${a.id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'reject', note: 'Anatomy errors' }).expect(200);
      const ra = await t.prisma.design.findUniqueOrThrow({ where: { id: a.id } });
      expect(ra.status).toBe('retired');
      expect(ra.retiredAt).not.toBeNull();
      expect(purge).toHaveBeenCalled();
      const b = await makeDesign();
      await t.http().post(`/api/admin/review/designs/${b.id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'send_back' }).expect(200);
      expect((await t.prisma.design.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('draft');
      purge.mockRestore();
    });

    it('MOD-3 SEED-8 adult ratings cannot be set in review; a cross-collection rating needs the rating-change action', async () => {
      const d = await makeDesign();
      const adult = await t.http().post(`/api/admin/review/designs/${d.id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve', rating: 'adult_sensual' }).expect(422);
      expect(adult.body.code).toBe('rating_not_allowed');
      const kids = await t.http().post(`/api/admin/review/designs/${d.id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve', rating: 'kids' }).expect(422);
      expect(kids.body.code).toBe('audience_mismatch');
      expect((await t.prisma.design.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('in_review');
    });
  });

  describe('bulk approval after a sample check (SEED-7, G-15)', () => {
    it('SEED-7 G-15 approving the whole sample bulk-approves the rest; kids bulk approvals count as first approval only', async () => {
      const ids = [];
      for (let i = 0; i < 5; i++) ids.push((await makeDesign({ kids: true })).id);
      const flagged = await makeDesign({ kids: true, checksPassed: false });
      const s = await t.http().post('/api/admin/review/bulk-sample').set('Cookie', as('reviewer')).send({ categoryId: kidsCat, sampleSize: 2 }).expect(200);
      const sampleIds: string[] = s.body.sample.map((x: { id: string }) => x.id);
      expect(sampleIds).toHaveLength(2);
      expect(s.body.total).toBeGreaterThanOrEqual(5);
      expect(sampleIds).not.toContain(flagged.id);

      const early = await t.http().post('/api/admin/review/bulk-approve').set('Cookie', as('reviewer')).send({ token: s.body.token }).expect(409);
      expect(early.body.code).toBe('sample_incomplete');
      const other = await t.http().post('/api/admin/review/bulk-approve').set('Cookie', as('reviewer2')).send({ token: s.body.token }).expect(403);
      expect(other.body.code).toBe('forbidden');

      for (const id of sampleIds) await t.http().post(`/api/admin/review/designs/${id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve' }).expect(200);
      const r = await t.http().post('/api/admin/review/bulk-approve').set('Cookie', as('reviewer')).send({ token: s.body.token }).expect(200);
      expect(r.body.approved).toBe(0);
      expect(r.body.firstApprovals).toBe(s.body.total - 2);

      const rest = ids.filter((id) => !sampleIds.includes(id));
      const reviews = await t.prisma.designReview.findMany({ where: { designId: { in: rest } } });
      expect(reviews.every((x) => x.bulk && x.stage === 'first' && x.decision === 'approve')).toBe(true);
      const designs = await t.prisma.design.findMany({ where: { id: { in: ids } } });
      expect(designs.every((d) => d.status === 'in_review')).toBe(true);
      expect((await t.prisma.design.findUniqueOrThrow({ where: { id: flagged.id }, include: { designReviews: true } })).designReviews).toHaveLength(0);

      // A second, different reviewer still decides each one; the bulk reviewer cannot.
      await t.http().post(`/api/admin/review/designs/${rest[0]}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve' }).expect(409);
      const done = await t.http().post(`/api/admin/review/designs/${rest[0]}/decision`).set('Cookie', as('reviewer2')).send({ decision: 'approve' }).expect(200);
      expect(done.body.status).toBe('published');
      // The token is single-use.
      await t.http().post('/api/admin/review/bulk-approve').set('Cookie', as('reviewer')).send({ token: s.body.token }).expect(410);
      // G-15 is also a database rule: a bulk second approval cannot be stored.
      await expect(t.prisma.designReview.create({ data: { designId: rest[1], reviewerId: staff.reviewer2!.id, decision: 'approve', stage: 'second', bulk: true, ratingConfirmed: 'kids' } })).rejects.toThrow(/design_reviews_bulk_first_only/);
    });

    it('SEED-7 general designs are approved (and published) in bulk', async () => {
      for (let i = 0; i < 4; i++) await makeDesign({ categoryId: otherCouplesCat });
      const s = await t.http().post('/api/admin/review/bulk-sample').set('Cookie', as('content_manager')).send({ categoryId: otherCouplesCat, sampleSize: 2 }).expect(200);
      for (const x of s.body.sample) await t.http().post(`/api/admin/review/designs/${x.id}/decision`).set('Cookie', as('content_manager')).send({ decision: 'approve' }).expect(200);
      const r = await t.http().post('/api/admin/review/bulk-approve').set('Cookie', as('content_manager')).send({ token: s.body.token }).expect(200);
      expect(r.body).toEqual({ approved: 2, firstApprovals: 0, skipped: 0 });
      expect(await t.prisma.design.count({ where: { categoryId: otherCouplesCat, status: 'published' } })).toBe(4);
      expect(await t.prisma.auditLog.count({ where: { action: 'design.review.bulk_approve', actorId: staff.content_manager!.id } })).toBe(1);
    });

    it('SEED-7 one reject in the sample turns bulk approval off for the batch (zero tolerance)', async () => {
      for (let i = 0; i < 4; i++) await makeDesign();
      const s = await t.http().post('/api/admin/review/bulk-sample').set('Cookie', as('reviewer')).send({ categoryId: couplesCat, sampleSize: 3 }).expect(200);
      const [a, b, c] = s.body.sample.map((x: { id: string }) => x.id);
      await t.http().post(`/api/admin/review/designs/${a}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve' }).expect(200);
      await t.http().post(`/api/admin/review/designs/${b}/decision`).set('Cookie', as('reviewer')).send({ decision: 'send_back' }).expect(200);
      await t.http().post(`/api/admin/review/designs/${c}/decision`).set('Cookie', as('reviewer')).send({ decision: 'approve' }).expect(200);
      const r = await t.http().post('/api/admin/review/bulk-approve').set('Cookie', as('reviewer')).send({ token: s.body.token }).expect(409);
      expect(r.body.code).toBe('bulk_off');
      expect(r.body.message).toMatch(/1 of 3/);
    });

    it('SEED-7 bulk needs a collection or category filter, and bulk reject retires each design', async () => {
      await t.http().post('/api/admin/review/bulk-sample').set('Cookie', as('reviewer')).send({}).expect(400);
      const a = await makeDesign();
      const b = await makeDesign();
      const r = await t.http().post('/api/admin/review/bulk-reject').set('Cookie', as('reviewer')).send({ ids: [a.id, b.id], note: 'Off-brief' }).expect(200);
      expect(r.body).toEqual({ rejected: 2, skipped: 0 });
      expect(await t.prisma.design.count({ where: { id: { in: [a.id, b.id] }, status: 'retired' } })).toBe(2);
    });
  });

  describe('catalog management (ADM-4, ADM-5)', () => {
    it('ADM-4 MOD-3 rating change moves a design between collections in one logged step and purges cached previews', async () => {
      const purge = vi.spyOn(t.app.get(AssetService), 'purge');
      const d = await makeDesign({ kids: true, status: 'published' });
      const missing = await t.http().post(`/api/admin/designs/${d.id}/rating`).set('Cookie', as('content_manager')).send({ rating: 'general', reason: 'Not a kids scene' }).expect(422);
      expect(missing.body.code).toBe('audience_mismatch');
      const r = await t.http().post(`/api/admin/designs/${d.id}/rating`).set('Cookie', as('content_manager')).send({ rating: 'general', categoryId: couplesCat, reason: 'Not a kids scene' }).expect(200);
      expect(r.body).toMatchObject({ rating: 'general', collection: 'couples' });
      const after = await t.prisma.design.findUniqueOrThrow({ where: { id: d.id } });
      expect(after).toMatchObject({ rating: 'general', audience: 'couples', ageBand: null, collectionId: couplesId, categoryId: couplesCat });
      expect(purge).toHaveBeenCalled();
      const log = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'design.rating_change', subjectId: d.id } });
      expect(log.after).toMatchObject({ rating: 'general', reason: 'Not a kids scene' });
      await t.http().post(`/api/admin/designs/${d.id}/rating`).set('Cookie', as('content_manager')).send({ rating: 'adult_nude', reason: 'x'.repeat(5) }).expect(422);
      await t.http().post(`/api/admin/designs/${d.id}/rating`).set('Cookie', as('reviewer')).send({ rating: 'general', reason: 'nope' }).expect(403);
      purge.mockRestore();
    });

    it('ADM-5 schedule publishes on time; publish needs approval; hold and retire take designs off the store', async () => {
      const d = await makeDesign({ status: 'approved' });
      await t.http().post(`/api/admin/designs/${d.id}/schedule`).set('Cookie', as('content_manager')).send({ publishAt: new Date(Date.now() - 1000).toISOString() }).expect(400);
      const when = new Date(Date.now() + 60_000);
      await t.http().post(`/api/admin/designs/${d.id}/schedule`).set('Cookie', as('content_manager')).send({ publishAt: when.toISOString() }).expect(200);
      const svc = t.app.get(DesignAdminService);
      await svc.publishDue(new Date(Date.now() + 1000));
      expect((await t.prisma.design.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('approved');
      expect(await svc.publishDue(new Date(when.getTime() + 1000))).toBeGreaterThanOrEqual(1);
      expect((await t.prisma.design.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('published');

      await t.http().post(`/api/admin/designs/${d.id}/hold`).set('Cookie', as('content_manager')).send({ reason: 'Customer complaint' }).expect(200);
      expect((await t.prisma.design.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('approved');
      await t.http().post(`/api/admin/designs/${d.id}/publish`).set('Cookie', as('content_manager')).expect(200);
      await t.http().post(`/api/admin/designs/${d.id}/retire`).set('Cookie', as('content_manager')).send({ reason: 'Season over' }).expect(200);
      expect((await t.prisma.design.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('retired');
      const review = await makeDesign();
      const p = await t.http().post(`/api/admin/designs/${review.id}/publish`).set('Cookie', as('content_manager')).expect(409);
      expect(p.body.code).toBe('illegal_transition');
    });

    it('ADM-4 G-36 the catalog list and edits never include custom designs', async () => {
      const d = await makeDesign();
      await t.http().patch(`/api/admin/designs/${d.id}`).set('Cookie', as('content_manager')).send({ title: 'Renamed design', tags: ['A'] }).expect(200);
      const list = await t.http().get(`/api/admin/designs?q=Renamed%20design`).set('Cookie', as('reviewer')).expect(200);
      expect(list.body.items.map((i: { id: string }) => i.id)).toContain(d.id);
      const custom = await t.prisma.design.findFirst({ where: { isCustom: true } });
      if (custom) await t.http().patch(`/api/admin/designs/${custom.id}`).set('Cookie', as('content_manager')).send({ title: 'Nope' }).expect(404);
    });
  });

  describe('orders and promo codes (ADM-6, ADM-7)', () => {
    async function makeOrder(total = 3600) {
      const order = await t.prisma.order.create({ data: { number: `ADM-${stamp}-${++n}`, email: `buyer.${stamp}.${n}@example.test`, subtotalCents: total, totalCents: total } });
      const item = await t.prisma.orderItem.create({ data: { orderId: order.id, designTitle: 'Kite day', rating: 'general', sizeLabel: '8 x 10 in', kitType: 'full_kit', format: 'duet', quantity: 1, unitPriceCents: total, lineTotalCents: total } });
      await t.prisma.shipment.create({ data: { orderId: order.id, addressSnapshot: { name: 'R', line1: '1 St', city: 'Houston', region: 'TX', postalCode: '77002', country: 'US' }, items: { create: [{ orderItemId: item.id, quantity: 1 }] } } });
      await t.prisma.payment.create({ data: { orderId: order.id, provider: 'mock', providerRef: `pi_${stamp}_${n}`, amountCents: total, status: 'succeeded', idempotencyKey: `pay_${stamp}_${n}` } });
      return { order, item };
    }

    it('ADM-7 support searches, views (logged), notes, holds and releases an order', async () => {
      const { order } = await makeOrder();
      const list = await t.http().get(`/api/admin/orders?q=${order.number}`).set('Cookie', as('support')).expect(200);
      expect(list.body.items).toMatchObject([{ number: order.number, totalCents: 3600, itemCount: 1 }]);
      await t.http().post(`/api/admin/orders/${order.number}/notes`).set('Cookie', as('support')).send({ body: 'Customer called about delivery' }).expect(201);
      await t.http().post(`/api/admin/orders/${order.number}/hold`).set('Cookie', as('support')).send({ reason: 'Address check' }).expect(200);
      const detail = await t.http().get(`/api/admin/orders/${order.number}`).set('Cookie', as('support')).expect(200);
      expect(detail.body.order.status).toBe('on_hold');
      expect(detail.body.notes).toMatchObject([{ body: 'Customer called about delivery' }]);
      expect(detail.body.refundableCents).toBe(3600);
      expect(await t.prisma.auditLog.count({ where: { action: 'order.view', subjectId: order.id } })).toBe(1);
      await t.http().post(`/api/admin/orders/${order.number}/release`).set('Cookie', as('support')).send({ reason: 'Address fine' }).expect(200);
      expect((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
    });

    it('ADM-7 partial then full refund through the payment provider; a refunded order cannot be held', async () => {
      const { order } = await makeOrder(5000);
      const part = await t.http().post(`/api/admin/orders/${order.number}/refund`).set('Cookie', as('support')).send({ amountCents: 1200, reason: 'Missing brush' }).expect(200);
      expect(part.body).toEqual({ refundedCents: 1200, status: 'paid' });
      await t.http().post(`/api/admin/orders/${order.number}/refund`).set('Cookie', as('support')).send({ amountCents: 9999, reason: 'Too much' }).expect(422);
      const rest = await t.http().post(`/api/admin/orders/${order.number}/refund`).set('Cookie', as('support')).send({ reason: 'Customer unhappy' }).expect(200);
      expect(rest.body).toEqual({ refundedCents: 3800, status: 'refunded' });
      const pay = await t.prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
      expect(pay).toMatchObject({ refundedCents: 5000, status: 'refunded' });
      await t.http().post(`/api/admin/orders/${order.number}/refund`).set('Cookie', as('support')).send({ reason: 'Again' }).expect(409);
      const held = await t.http().post(`/api/admin/orders/${order.number}/hold`).set('Cookie', as('support')).send({ reason: 'x'.repeat(4) }).expect(409);
      expect(held.body.code).toBe('illegal_transition');
      expect(await t.prisma.auditLog.count({ where: { action: 'order.refund', subjectId: order.id } })).toBe(2);
    });

    it('ADM-7 reprint re-renders files and sends a new shipment of the chosen items', async () => {
      const { order, item } = await makeOrder();
      const r = await t.http().post(`/api/admin/orders/${order.number}/reprint`).set('Cookie', as('support')).send({ itemIds: [item.id], reason: 'Smudged print' }).expect(200);
      expect(r.body.shipmentId).toEqual(expect.any(String));
      const shipments = await t.prisma.shipment.findMany({ where: { orderId: order.id }, include: { items: true } });
      expect(shipments).toHaveLength(2);
      expect(shipments.find((s) => s.id === r.body.shipmentId)!.items).toMatchObject([{ orderItemId: item.id, quantity: 1 }]);
      await t.http().post(`/api/admin/orders/${order.number}/reprint`).set('Cookie', as('support')).send({ itemIds: ['nope'], reason: 'Smudged print' }).expect(400);
    });

    it('ADM-6 content managers create and switch off promo codes (integer cents, percent 1 to 100)', async () => {
      const code = `ADM${stamp.toUpperCase()}`.slice(0, 30);
      await t.http().post('/api/admin/promos').set('Cookie', as('content_manager')).send({ code, type: 'percent', value: 150 }).expect(400);
      const p = await t.http().post('/api/admin/promos').set('Cookie', as('content_manager')).send({ code, type: 'percent', value: 15, minimumCents: 2000 }).expect(201);
      expect(p.body).toMatchObject({ code, value: 15, minimumCents: 2000, active: true });
      await t.http().post('/api/admin/promos').set('Cookie', as('content_manager')).send({ code, type: 'fixed_amount', value: 500 }).expect(409);
      const off = await t.http().patch(`/api/admin/promos/${p.body.id}`).set('Cookie', as('content_manager')).send({ active: false }).expect(200);
      expect(off.body.active).toBe(false);
      await t.http().get('/api/admin/promos').set('Cookie', as('support')).expect(403);
      await t.prisma.promoCode.delete({ where: { id: p.body.id } });
    });
  });

  describe('audit log viewer (ADM-10)', () => {
    it('ADM-10 the owner reads the audit log newest first with filters and a cursor', async () => {
      const d = await makeDesign();
      await t.http().post(`/api/admin/review/designs/${d.id}/decision`).set('Cookie', as('reviewer')).send({ decision: 'reject' }).expect(200);
      const r = await t.http().get(`/api/admin/audit?subjectId=${d.id}`).set('Cookie', as('owner')).expect(200);
      expect(r.body.items[0]).toMatchObject({ action: 'design.review.reject', subjectType: 'design', subjectId: d.id, actorId: staff.reviewer!.id, actorEmail: expect.stringContaining('adm-reviewer') });
      const page = await t.http().get('/api/admin/audit?pageSize=2').set('Cookie', as('owner')).expect(200);
      expect(page.body.items).toHaveLength(2);
      expect(page.body.nextBefore).toEqual(expect.any(String));
      await t.http().get('/api/admin/audit').set('Cookie', as('support')).expect(403);
    });
  });
});
