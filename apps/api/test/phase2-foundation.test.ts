import { PrismaClient } from '@prisma/client';
import { loadEnv } from '@bb/config';
import { canReadDesign } from '@bb/contracts';
import { runSeed } from '../../../prisma/seed';
import { decide, MockContentClassifier } from '../src/providers/safety/content-classifier';
import { MockHashMatcher } from '../src/providers/safety/hash-matcher';
import { SettingsService } from '../src/settings/settings.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import type { AuditService } from '../src/audit/audit.service';
import { uniqueEmail } from './helpers';

/** Schema + interface foundation for PRD Phase 2 in the MVP (DECISIONS 2026-12-13). No feature logic. */
describe('Phase 2 foundation (CUS, MOD-8/9, CFG-7, CFG-8, CHK-10, CAT-9, CAT-10)', () => {
  const prisma = new PrismaClient();
  let userId: string;
  let couples: { id: string };
  let couplesCat: { id: string };
  let design: { id: string };
  let size: { id: string };

  beforeAll(async () => {
    await runSeed(prisma, loadEnv(), { writeAssets: false });
    userId = (await prisma.user.create({ data: { email: uniqueEmail('p2') } })).id;
    couples = await prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    couplesCat = await prisma.category.findFirstOrThrow({ where: { collectionId: couples.id } });
    design = await prisma.design.findFirstOrThrow({ where: { audience: 'couples', isCustom: false } });
    size = await prisma.sizeOption.findFirstOrThrow({ where: { code: '8x10' } });
  });
  afterAll(async () => {
    await prisma.design.deleteMany({ where: { ownerUserId: userId } });
    await prisma.$disconnect();
  });

  const slug = () => `p2-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  describe('custom outlines (PRD §6, §12)', () => {
    it('stores an upload with consent, scan results, retention and the new statuses', async () => {
      const upload = await prisma.upload.create({
        data: {
          userId,
          storageKey: `custom/${userId}/photo.jpg`,
          contentType: 'image/jpeg',
          byteSize: 123_456,
          sha256: 'a'.repeat(64),
          consentAcceptedAt: new Date(),
          deleteAfter: new Date(Date.now() + 30 * 86_400_000),
          status: 'in_review',
          scanResults: { classifier: { verdict: 'review' } },
        },
      });
      await prisma.upload.update({ where: { id: upload.id }, data: { status: 'frozen', frozenAt: new Date() } });
      const job = await prisma.conversionJob.create({ data: { uploadId: upload.id, detailLevel: 'medium', variantKeys: ['v1.svg'] } });
      const custom = await prisma.design.create({
        data: { slug: slug(), title: 'Our photo', audience: 'couples', rating: 'general', detailLevel: 'medium', orientation: 'portrait', isCustom: true, ownerUserId: userId, sourceJobId: job.id },
      });
      expect(custom.collectionId).toBeNull();
      const kase = await prisma.moderationCase.create({ data: { queue: 'upload', subjectType: 'upload', subjectId: upload.id, reason: 'classifier_review', signals: { nudity: 0.45 } } });
      expect(kase.queue).toBe('upload');
    });

    it('custom designs have no collection; catalog designs must have one', async () => {
      await expect(
        prisma.design.create({
          data: { slug: slug(), title: 'x', collectionId: couples.id, categoryId: couplesCat.id, audience: 'couples', rating: 'general', detailLevel: 'simple', orientation: 'portrait', isCustom: true, ownerUserId: userId },
        }),
      ).rejects.toThrow(/designs_catalog_has_collection/);
      await expect(prisma.design.create({ data: { slug: slug(), title: 'x', audience: 'couples', rating: 'general', detailLevel: 'simple', orientation: 'portrait' } })).rejects.toThrow(
        /designs_catalog_has_collection/,
      );
    });

    it('custom designs need an owner', async () => {
      await expect(prisma.design.create({ data: { slug: slug(), title: 'x', audience: 'couples', rating: 'general', detailLevel: 'simple', orientation: 'portrait', isCustom: true } })).rejects.toThrow(
        /designs_custom_has_owner/,
      );
    });

    it('owner-only read rule: owner and moderators, nobody else', () => {
      const custom = { isCustom: true, ownerUserId: 'u1', status: 'approved' as const };
      expect(canReadDesign(custom, { userId: 'u1', role: 'customer' })).toBe(true);
      expect(canReadDesign(custom, { userId: 'm1', role: 'moderator' })).toBe(true);
      expect(canReadDesign(custom, { userId: 'u2', role: 'customer' })).toBe(false);
      expect(canReadDesign(custom, { userId: 's1', role: 'support' })).toBe(false);
      expect(canReadDesign(custom, null)).toBe(false);
      expect(canReadDesign({ isCustom: false, ownerUserId: null, status: 'published' }, null)).toBe(true);
      // M1-F10 / G-36: the store-owner role gets no special access to customers' custom designs.
      expect(canReadDesign(custom, { userId: 'o1', role: 'owner' })).toBe(false);
    });
  });

  describe('safety interfaces (MOD-8, MOD-9)', () => {
    it('classifier policy: pass, review, refuse, and child + nudity always refused', async () => {
      expect(decide('t', {}).verdict).toBe('pass');
      expect(decide('t', { nudity: 0.5 }).verdict).toBe('review');
      expect(decide('t', { sexual: 0.9 }).verdict).toBe('refuse');
      expect(decide('t', { minor_present: 0.9 }).verdict).toBe('pass'); // ordinary family photos are allowed
      expect(decide('t', { minor_present: 0.6, nudity: 0.25 })).toMatchObject({ verdict: 'refuse', reasons: ['minor_with_nudity'] });
      const mock = new MockContentClassifier();
      expect((await mock.classify(Buffer.from('BB_TEST:nudity=0.95'), 'image/png')).verdict).toBe('refuse');
    });

    it('hash matcher only matches listed hashes', async () => {
      const m = new MockHashMatcher();
      const img = Buffer.from('known-bad-test-bytes');
      expect((await m.match(img)).matched).toBe(false);
      m.addTestHash(img);
      expect(await m.match(img)).toMatchObject({ matched: true, matchRef: expect.stringMatching(/^mock-/) });
    });

    it('custom outlines switch defaults off and cannot be turned on in production with mock vendors', async () => {
      const fakePrisma = { appSetting: { findMany: async () => [] } } as unknown as PrismaService;
      const prod = new SettingsService(fakePrisma, {} as AuditService, { ...loadEnv(), NODE_ENV: 'production' });
      expect(await prod.get('CUSTOM_OUTLINES_ENABLED')).toBe(false);
      await expect(prod.set('CUSTOM_OUTLINES_ENABLED', true, 'owner-id')).rejects.toMatchObject({ response: { code: 'safety_pipeline_missing' } });
    });
  });

  describe('group packs (CFG-7) and two destinations (CFG-8)', () => {
    it('accepts a group-pack parent with child lines and rejects malformed shapes', async () => {
      const cart = await prisma.cart.create({ data: { userId } });
      const line = { cartId: cart.id, designId: design.id, sizeId: size.id, kitType: 'full_kit' as const, format: 'solo' as const, unitPriceCents: 1800 };
      const parent = await prisma.cartItem.create({ data: { ...line, lineType: 'group_pack', headCount: 6, unitPriceCents: 0 } });
      await prisma.cartItem.create({ data: { ...line, lineType: 'group_pack_child', parentItemId: parent.id, quantity: 6 } });
      await prisma.cartItem.create({ data: { ...line, destination: 1 } });
      expect(await prisma.cartItem.count({ where: { parentItemId: parent.id } })).toBe(1);

      await expect(prisma.cartItem.create({ data: { ...line, headCount: 4 } })).rejects.toThrow(/cart_items_group_pack_shape/);
      await expect(prisma.cartItem.create({ data: { ...line, lineType: 'group_pack_child' } })).rejects.toThrow(/cart_items_group_pack_shape/);
      await expect(prisma.cartItem.create({ data: { ...line, lineType: 'group_pack', headCount: 1 } })).rejects.toThrow(/cart_items_group_pack_shape/);
      await expect(prisma.cartItem.create({ data: { ...line, destination: 2 } })).rejects.toThrow(/cart_items_destination_range/);
    });

    it('an order splits into two shipments, each with its own address, items and gift options (FUL-11, CHK-10)', async () => {
      const order = await prisma.order.create({
        data: { number: `P2-${Date.now()}`, email: 'gift@example.test', subtotalCents: 3600, totalCents: 3600, isGift: true, giftMessage: 'Happy anniversary', hidePricesOnSlip: true },
      });
      const item = { orderId: order.id, designTitle: 'Slow dance', rating: 'general' as const, sizeLabel: '8 x 10 in', kitType: 'full_kit' as const, format: 'duet' as const, unitPriceCents: 1800 };
      const a = await prisma.orderItem.create({ data: { ...item, quantity: 1, lineTotalCents: 1800 } });
      const b = await prisma.orderItem.create({ data: { ...item, quantity: 1, lineTotalCents: 1800 } });
      const addr = (city: string) => ({ name: 'R', line1: '1 St', city, region: 'TX', postalCode: '77002', country: 'US' });
      await prisma.shipment.create({ data: { orderId: order.id, addressSnapshot: addr('Houston'), items: { create: [{ orderItemId: a.id, quantity: 1 }] } } });
      await prisma.shipment.create({
        data: { orderId: order.id, addressSnapshot: addr('Austin'), isGift: true, giftMessage: 'Miss you', hidePrices: true, items: { create: [{ orderItemId: b.id, quantity: 1 }] } },
      });
      const shipments = await prisma.shipment.findMany({ where: { orderId: order.id }, include: { items: true } });
      expect(shipments).toHaveLength(2);
      expect(shipments.every((s) => s.items.length === 1)).toBe(true);
      await expect(prisma.shipmentItem.create({ data: { shipmentId: shipments[0].id, orderItemId: b.id, quantity: 0 } })).rejects.toThrow(/shipment_items_qty_pos/);
    });
  });

  describe('reviews (CAT-10) and wishlists (CAT-9)', () => {
    it('reviews start pending, carry photo keys, rate 1-5, one per user per design', async () => {
      const r = await prisma.review.create({ data: { designId: design.id, userId, rating: 5, body: 'Lovely evening', photoKeys: ['reviews/r1.jpg'] } });
      expect(r.status).toBe('pending');
      await expect(prisma.review.create({ data: { designId: design.id, userId, rating: 4 } })).rejects.toThrow(/Unique constraint/i);
      const other = await prisma.user.create({ data: { email: uniqueEmail('rev') } });
      await expect(prisma.review.create({ data: { designId: design.id, userId: other.id, rating: 6 } })).rejects.toThrow(/reviews_rating_range/);
    });

    it('wishlists hold designs and can be shared by a unique token', async () => {
      const token = `share-${Date.now()}`;
      const w = await prisma.wishlist.create({ data: { userId, shareToken: token, items: { create: [{ designId: design.id }] } }, include: { items: true } });
      expect(w.items).toHaveLength(1);
      const other = await prisma.user.create({ data: { email: uniqueEmail('wl') } });
      await expect(prisma.wishlist.create({ data: { userId: other.id, shareToken: token } })).rejects.toThrow(/Unique constraint/i);
    });
  });
});
