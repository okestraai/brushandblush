import { PrismaClient, type Design } from '@prisma/client';
import { HttpException } from '@nestjs/common';
import { loadEnv } from '@bb/config';
import { runSeed } from '../../../prisma/seed';
import { DesignIntegrityService } from '../src/integrity/design-integrity.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { MockPaymentProvider } from '../src/providers/payment/payment-provider';

/**
 * MVP scope guard (DECISIONS 2026-12-13): no adult rating can be written, and kids designs stay in
 * the kids collection. Proven at the database (CHECK + composite FKs) AND the service guard.
 */
describe('Catalog integrity: no adult ratings in the MVP, kids separation (CAT-7, PAY-3)', () => {
  const prisma = new PrismaClient();
  const integrity = new DesignIntegrityService(prisma as unknown as PrismaService);
  let couples: { id: string }, kids: { id: string };
  let couplesCat: { id: string }, kidsCat: { id: string };
  let sample: Design;

  beforeAll(async () => {
    await runSeed(prisma, loadEnv(), { writeAssets: false });
    couples = await prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
    kids = await prisma.collection.findFirstOrThrow({ where: { slug: 'kids' } });
    couplesCat = await prisma.category.findFirstOrThrow({ where: { collectionId: couples.id } });
    kidsCat = await prisma.category.findFirstOrThrow({ where: { collectionId: kids.id } });
    sample = await prisma.design.findFirstOrThrow({ where: { audience: 'couples', isCustom: false } });
  });
  afterAll(async () => {
    // Remove only the rows this suite created (slug prefix t-).
    await prisma.design.deleteMany({ where: { slug: { startsWith: 't-' } } });
    await prisma.$disconnect();
  });

  const base = (over: Record<string, unknown> = {}) => ({
    slug: `t-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: 'Integrity test',
    collectionId: couples.id,
    categoryId: couplesCat.id,
    audience: 'couples' as const,
    rating: 'general' as const,
    detailLevel: 'simple' as const,
    orientation: 'portrait' as const,
    ...over,
  });

  const expectDbReject = async (p: Promise<unknown>, constraint: RegExp) => {
    await expect(p).rejects.toThrow(constraint);
  };

  describe('database', () => {
    it('accepts a valid couples design', async () => {
      await expect(prisma.design.create({ data: base() })).resolves.toMatchObject({ rating: 'general' });
    });

    it.each(['adult_sensual', 'adult_nude', 'adult_explicit'] as const)('rejects inserting a %s design', async (rating) => {
      await expectDbReject(prisma.design.create({ data: base({ rating }) }), /designs_no_adult_rating_mvp/);
    });

    it('rejects updating an existing design to an adult rating', async () => {
      await expectDbReject(prisma.design.update({ where: { id: sample.id }, data: { rating: 'adult_explicit' } }), /designs_no_adult_rating_mvp/);
    });

    it('rejects an adult rating on an order snapshot', async () => {
      const order = await prisma.order.create({ data: { number: `T-${Date.now()}`, email: 'o@example.test', subtotalCents: 100, totalCents: 100 } });
      await expectDbReject(
        prisma.orderItem.create({
          data: { orderId: order.id, designTitle: 'x', rating: 'adult_nude', sizeLabel: '8x10', kitType: 'download', format: 'solo', quantity: 1, unitPriceCents: 100, lineTotalCents: 100 },
        }),
        /order_items_no_adult_rating_mvp/,
      );
    });

    it('rejects a kids-rated design in the couples collection', async () => {
      await expectDbReject(prisma.design.create({ data: base({ rating: 'kids', ageBand: 'age_6_8' }) }), /designs_kids_audience_rating/);
    });

    it('rejects a general design in the kids collection', async () => {
      await expectDbReject(prisma.design.create({ data: base({ collectionId: kids.id, categoryId: kidsCat.id, audience: 'kids', rating: 'general' }) }), /designs_kids_audience_rating/);
    });

    it('rejects lying about the audience (composite FK to the collection)', async () => {
      await expectDbReject(
        prisma.design.create({ data: base({ collectionId: couples.id, audience: 'kids', rating: 'kids', ageBand: 'age_3_5' }) }),
        /Foreign key constraint/i,
      );
    });

    it('rejects a category from another collection (composite FK)', async () => {
      await expectDbReject(prisma.design.create({ data: base({ categoryId: kidsCat.id }) }), /Foreign key constraint/i);
    });

    it('rejects a kids design without an age band', async () => {
      await expectDbReject(prisma.design.create({ data: base({ collectionId: kids.id, categoryId: kidsCat.id, audience: 'kids', rating: 'kids' }) }), /designs_kids_have_age_band/);
    });

    it('keeps the audit log append-only (ADM-10)', async () => {
      const row = await prisma.auditLog.create({ data: { action: 'test.append_only', subjectType: 'test' } });
      await expect(prisma.auditLog.update({ where: { id: row.id }, data: { action: 'tampered' } })).rejects.toThrow(/append-only/);
      await expect(prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    });
  });

  describe('DesignIntegrityService (service guard)', () => {
    const code = async (p: Promise<unknown>) => {
      try {
        await p;
        return 'ok';
      } catch (e) {
        return ((e as HttpException).getResponse() as { code: string }).code;
      }
    };

    it.each(['adult_sensual', 'adult_nude', 'adult_explicit'] as const)('refuses %s before touching the database', async (rating) => {
      expect(await code(integrity.assertPlacement({ rating, collectionId: couples.id, categoryId: couplesCat.id }))).toBe('rating_not_allowed');
    });

    it('refuses kids/couples mix-ups and missing age bands', async () => {
      expect(await code(integrity.assertPlacement({ rating: 'kids', collectionId: couples.id, categoryId: couplesCat.id, ageBand: 'age_3_5' }))).toBe('audience_mismatch');
      expect(await code(integrity.assertPlacement({ rating: 'general', collectionId: kids.id, categoryId: kidsCat.id }))).toBe('audience_mismatch');
      expect(await code(integrity.assertPlacement({ rating: 'kids', collectionId: kids.id, categoryId: kidsCat.id }))).toBe('age_band_required');
      expect(await code(integrity.assertPlacement({ rating: 'general', collectionId: couples.id, categoryId: kidsCat.id }))).toBe('category_mismatch');
    });

    it('accepts valid placements and returns the audience to store', async () => {
      await expect(integrity.assertPlacement({ rating: 'general', collectionId: couples.id, categoryId: couplesCat.id })).resolves.toEqual({ audience: 'couples' });
      await expect(integrity.assertPlacement({ rating: 'kids', collectionId: kids.id, categoryId: kidsCat.id, ageBand: 'age_6_8' })).resolves.toEqual({ audience: 'kids' });
    });
  });

  describe('PAY-3 payment guard', () => {
    it('the payment provider refuses any adult-rated line, per item', async () => {
      const payments = new MockPaymentProvider();
      const input = {
        reference: 'cart_1',
        shippingCents: 0,
        taxCents: 0,
        discountCents: 0,
        idempotencyKey: 'k1',
        successUrl: 'http://x/ok',
        cancelUrl: 'http://x/cancel',
      };
      await expect(
        payments.createCheckout({
          ...input,
          lines: [
            { name: 'Sunset', rating: 'general', unitAmountCents: 1800, quantity: 1 },
            { name: 'Blocked', rating: 'adult_explicit', unitAmountCents: 1800, quantity: 1 },
          ],
        }),
      ).rejects.toMatchObject({ response: { code: 'adult_item_blocked' } });
      await expect(payments.createCheckout({ ...input, idempotencyKey: 'k2', lines: [{ name: 'Sunset', rating: 'general', unitAmountCents: 1800, quantity: 2 }] })).resolves.toMatchObject({
        amountCents: 3600,
      });
    });
  });
});
