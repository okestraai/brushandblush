import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, type DesignRating, type DesignStatus } from '@prisma/client';
import Redis from 'ioredis';
import {
  BULK_SAMPLE_MAX_REJECTS,
  isAdultRating,
  isRatingWritable,
  type AdminDesignQuery,
  type AdminDesignRow,
  type BulkApproveResponse,
  type BulkSampleBody,
  type BulkSampleResponse,
  type DesignUpdateBody,
  type RatingChangeBody,
  type ReviewDecisionBody,
  type ReviewQueueItem,
  type ReviewQueueQuery,
  type StorageContainer,
} from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { DesignIntegrityService } from '../integrity/design-integrity.service';
import { AssetService } from '../assets/asset.service';
import { REDIS } from '../redis/redis.module';
import { ApiException } from '../common/api-exception';
import { randomToken } from '../common/secret-box';
import type { AuthContext } from '../auth/auth.types';

interface Actor {
  userId: string;
  ip?: string | null;
}

interface BulkToken {
  reviewerId: string;
  issuedAt: string;
  sampleIds: string[];
  restIds: string[];
}

const BULK_TTL_SECONDS = 3600;
const bulkKey = (token: string) => `bb:admin:bulk-sample:${token}`;

const QUEUE_INCLUDE = {
  collection: { select: { slug: true } },
  category: { select: { slug: true } },
  assets: { select: { id: true, kind: true, container: true, storageKey: true, sizeId: true } },
  generation: { select: { checks: true, checksPassed: true, proposedRating: true, prompt: true, generator: true, modelVersion: true } },
  designReviews: { orderBy: { createdAt: 'asc' }, include: { reviewer: { select: { email: true } } } },
} satisfies Prisma.DesignInclude;
type QueueDesign = Prisma.DesignGetPayload<{ include: typeof QUEUE_INCLUDE }>;

const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Design not found');

/**
 * M6 catalog side of the admin console (ADM-3, ADM-4, ADM-5, MOD-1, MOD-3, MOD-6, SEED-7, SEED-8, G-15).
 *  - Review: approve / reject / send back; kids designs need two approvals by different reviewers (MOD-6).
 *    Reject retires the design; send back returns it to draft (to regenerate). Approval publishes at once when
 *    PUBLISH_ON_APPROVAL is on and nothing is scheduled.
 *  - Bulk approval after a sample check (SEED-7): zero rejects in the sample (BULK_SAMPLE_MAX_REJECTS). For kids,
 *    a bulk approval only ever counts as the first approval (G-15; a DB CHECK enforces it too). Adult ratings are
 *    never bulk-approved (SEED-8) and cannot be written at all in this store.
 *  - Catalog: edit, rating change (logged, preview caches purged), retire, schedule, publish, hold.
 * Custom designs never appear here (G-36): every query filters is_custom = false.
 */
@Injectable()
export class DesignAdminService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('DesignAdmin');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly integrity: DesignIntegrityService,
    private readonly assets: AssetService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit(): void {
    // ADM-5: scheduled designs publish on time. Off in tests (they call publishDue() directly).
    if (this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.publishDue().catch((e) => this.log.warn(`publishDue: ${String(e)}`)), 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ── review queue ───────────────────────────────────────────────────────────

  private queueWhere(q: { collection?: string; categoryId?: string }): Prisma.DesignWhereInput {
    return {
      storefront: 'main',
      isCustom: false,
      status: 'in_review',
      ...(q.collection ? { collection: { slug: q.collection } } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
    };
  }

  async queue(q: ReviewQueueQuery, viewer: AuthContext): Promise<{ items: ReviewQueueItem[]; total: number; page: number; pageSize: number }> {
    const firstApproval: Prisma.DesignReviewListRelationFilter = { some: { decision: 'approve', stage: 'first' } };
    const stage: Prisma.DesignWhereInput =
      q.stage === 'needs_second' ? { rating: 'kids', designReviews: firstApproval } : q.stage === 'needs_first' ? { designReviews: { none: { decision: 'approve' } } } : {};
    const where: Prisma.DesignWhereInput = { AND: [this.queueWhere(q), stage] };
    const [rows, total] = await Promise.all([
      this.prisma.design.findMany({ where, include: QUEUE_INCLUDE, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.design.count({ where }),
    ]);
    return { items: await Promise.all(rows.map((r) => this.toQueueItem(r, viewer))), total, page: q.page, pageSize: q.pageSize };
  }

  private async sign(asset: { container: string; storageKey: string } | undefined): Promise<string | null> {
    if (!asset) return null;
    try {
      return (await this.assets.signPrivate(asset.container as StorageContainer, asset.storageKey)).url;
    } catch {
      return null;
    }
  }

  private async toQueueItem(d: QueueDesign, _viewer: AuthContext): Promise<ReviewQueueItem> {
    const approvals = d.designReviews.filter((r) => r.decision === 'approve' && r.stage);
    const master = d.assets.find((a) => a.kind === 'master' && !a.sizeId) ?? d.assets.find((a) => a.kind === 'master');
    return {
      id: d.id,
      slug: d.slug,
      title: d.title,
      collection: d.collection?.slug ?? '',
      category: d.category?.slug ?? '',
      rating: d.rating,
      audience: d.audience,
      detailLevel: d.detailLevel,
      orientation: d.orientation,
      pairing: d.pairing,
      ageBand: d.ageBand,
      tags: d.tags,
      previewUrl: await this.sign(d.assets.find((a) => a.kind === 'preview')),
      masterUrl: await this.sign(master),
      colouredUrl: await this.sign(d.assets.find((a) => a.kind === 'coloured_example')),
      checks: (d.generation?.checks as Record<string, unknown> | null) ?? null,
      checksPassed: d.generation?.checksPassed ?? false,
      proposedRating: d.generation?.proposedRating ?? null,
      prompt: d.generation?.prompt ?? null,
      approvals: approvals.map((r) => ({ reviewerId: r.reviewerId, reviewerEmail: r.reviewer?.email ?? null, stage: r.stage!, bulk: r.bulk, at: r.createdAt.toISOString() })),
      needsSecondReview: d.rating === 'kids' && approvals.some((r) => r.stage === 'first') && !approvals.some((r) => r.stage === 'second'),
    };
  }

  /** One decision on one design (MOD-1, MOD-3, MOD-6). Row-locked so two reviewers can't decide the same design at once. */
  async decide(designId: string, body: ReviewDecisionBody, actor: Actor): Promise<{ status: DesignStatus; stage: 'first' | 'second' | null }> {
    const res = await this.prisma.$transaction(async (tx) => this.decideTx(tx, designId, body, actor, false));
    if (res.status === 'retired') await this.purge(designId);
    return res;
  }

  private async decideTx(tx: Prisma.TransactionClient, designId: string, body: ReviewDecisionBody, actor: Actor, bulk: boolean): Promise<{ status: DesignStatus; stage: 'first' | 'second' | null }> {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM designs WHERE id = ${designId} AND is_custom = false FOR UPDATE`;
    if (!locked.length) throw notFound();
    const d = await tx.design.findUniqueOrThrow({ where: { id: designId }, include: { designReviews: true } });
    if (d.status !== 'in_review') throw new ApiException(HttpStatus.CONFLICT, 'already_decided', 'Another reviewer decided this design first', { status: d.status });

    const rating: DesignRating = body.rating ?? d.rating;
    if (!isRatingWritable(rating)) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'rating_not_allowed', 'Adult ratings are not available in this store');
    if (rating !== d.rating) {
      // A rating that moves the design to another collection goes through the rating-change action (needs a category).
      await this.integrity.assertPlacement({ rating, collectionId: d.collectionId!, categoryId: d.categoryId!, ageBand: rating === 'kids' ? d.ageBand : null });
    }
    const before = { status: d.status, rating: d.rating, tags: d.tags };
    const data: Prisma.DesignUpdateInput = { ...(body.tags ? { tags: [...new Set(body.tags.map((t) => t.trim().toLowerCase()))] } : {}), ...(rating !== d.rating ? { rating, ageBand: rating === 'kids' ? d.ageBand : null } : {}) };
    let status: DesignStatus = d.status;
    let stage: 'first' | 'second' | null = null;

    if (body.decision === 'approve') {
      const approvals = d.designReviews.filter((r) => r.decision === 'approve' && r.stage);
      const first = approvals.find((r) => r.stage === 'first');
      if (rating === 'kids') {
        if (!first) stage = 'first';
        else if (bulk) return { status, stage: null }; // G-15: bulk never gives a second approval
        else if (first.reviewerId === actor.userId) {
          throw new ApiException(HttpStatus.CONFLICT, 'second_reviewer_required', 'You gave the first approval. A different reviewer must give the second (MOD-6).');
        } else stage = 'second';
      } else {
        stage = 'first';
      }
      const complete = rating !== 'kids' || stage === 'second';
      if (complete) {
        const publishNow = (await this.settings.get('PUBLISH_ON_APPROVAL')) && (!d.scheduledAt || d.scheduledAt <= new Date());
        status = publishNow ? 'published' : 'approved';
        Object.assign(data, { status, ...(publishNow ? { publishedAt: new Date(), scheduledAt: null } : {}) });
      }
    } else if (body.decision === 'reject') {
      status = 'retired';
      Object.assign(data, { status, retiredAt: new Date() });
    } else {
      status = 'draft';
      Object.assign(data, { status });
    }

    if (Object.keys(data).length) await tx.design.update({ where: { id: designId }, data });
    await tx.designReview.create({ data: { designId, reviewerId: actor.userId, decision: body.decision, stage: body.decision === 'approve' ? stage : null, bulk, ratingConfirmed: rating, note: body.note ?? null } });
    await this.audit.record(
      { actorId: actor.userId, action: `design.review.${body.decision}${bulk ? '.bulk' : ''}`, subjectType: 'design', subjectId: designId, before, after: { status, rating, stage, tags: body.tags, note: body.note }, ip: actor.ip },
      tx,
    );
    return { status, stage };
  }

  /** SEED-7 step 1: a random sample from the designs that passed checks and have no approval yet. */
  async bulkSample(body: BulkSampleBody, actor: Actor): Promise<BulkSampleResponse> {
    if (!body.collection && !body.categoryId) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Bulk approval works on one collection or category at a time');
    const eligible = await this.prisma.design.findMany({
      where: {
        ...this.queueWhere(body),
        // SEED-8: never adult ratings; checks must have passed; nothing approved yet.
        rating: { in: ['general', 'kids'] },
        generation: { is: { checksPassed: true } },
        designReviews: { none: { decision: 'approve' } },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 5000,
    });
    if (!eligible.length) throw new ApiException(HttpStatus.CONFLICT, 'nothing_to_approve', 'No designs that passed checks are waiting here');
    const size = Math.min(eligible.length, body.sampleSize ?? (await this.settings.get('REVIEW_BULK_SAMPLE_SIZE')));
    const ids = eligible.map((e) => e.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    const sampleIds = ids.slice(0, size);
    const token = randomToken(24);
    const state: BulkToken = { reviewerId: actor.userId, issuedAt: new Date().toISOString(), sampleIds, restIds: ids.slice(size) };
    await this.redis.set(bulkKey(token), JSON.stringify(state), 'EX', BULK_TTL_SECONDS);
    const rows = await this.prisma.design.findMany({ where: { id: { in: sampleIds } }, include: QUEUE_INCLUDE });
    await this.audit.record({ actorId: actor.userId, action: 'design.review.bulk_sample', subjectType: 'design_batch', subjectId: null, after: { filter: body, eligible: ids.length, sample: sampleIds }, ip: actor.ip });
    const viewer = { userId: actor.userId } as AuthContext;
    return { token, total: ids.length, sample: await Promise.all(sampleIds.map((id) => this.toQueueItem(rows.find((r) => r.id === id)!, viewer))) };
  }

  /**
   * SEED-7 step 4: approve the rest once the same reviewer approved every sample design after the sample was taken.
   * Any reject or send-back in the sample turns bulk off for the batch (zero tolerance). Kids get first approval only.
   */
  async bulkApprove(token: string, actor: Actor): Promise<BulkApproveResponse> {
    const raw = await this.redis.get(bulkKey(token));
    if (!raw) throw new ApiException(HttpStatus.GONE, 'sample_expired', 'This sample is out of date. Take a new sample.');
    const state = JSON.parse(raw) as BulkToken;
    if (state.reviewerId !== actor.userId) throw new ApiException(HttpStatus.FORBIDDEN, 'forbidden', 'Only the reviewer who took the sample can approve the batch');
    const decisions = await this.prisma.designReview.findMany({ where: { designId: { in: state.sampleIds }, createdAt: { gte: new Date(state.issuedAt) } } });
    const rejected = decisions.filter((r) => r.decision !== 'approve').length;
    if (rejected > BULK_SAMPLE_MAX_REJECTS) {
      await this.redis.del(bulkKey(token));
      throw new ApiException(HttpStatus.CONFLICT, 'bulk_off', `You rejected ${rejected} of ${state.sampleIds.length} in the sample, so bulk approval is off for this batch.`, { rejected, sample: state.sampleIds.length });
    }
    const approvedByMe = new Set(decisions.filter((r) => r.decision === 'approve' && r.reviewerId === actor.userId).map((r) => r.designId));
    const missing = state.sampleIds.filter((id) => !approvedByMe.has(id));
    if (missing.length) throw new ApiException(HttpStatus.CONFLICT, 'sample_incomplete', `Approve each sample design first (${missing.length} left)`, { missing });
    await this.redis.del(bulkKey(token));

    let approved = 0;
    let firstApprovals = 0;
    let skipped = 0;
    for (const id of state.restIds) {
      try {
        const res = await this.prisma.$transaction(async (tx) => {
          // Re-check: still in review, still passed, still unapproved (changed since the sample = skipped).
          const d = await tx.design.findFirst({ where: { id, status: 'in_review', isCustom: false, rating: { in: ['general', 'kids'] }, generation: { is: { checksPassed: true } }, designReviews: { none: { decision: 'approve' } } }, select: { id: true } });
          if (!d) return null;
          return this.decideTx(tx, id, { decision: 'approve' }, actor, true);
        });
        if (!res || !res.stage) skipped++;
        else if (res.status === 'in_review') firstApprovals++;
        else approved++;
      } catch {
        skipped++;
      }
    }
    await this.audit.record({ actorId: actor.userId, action: 'design.review.bulk_approve', subjectType: 'design_batch', subjectId: null, after: { approved, firstApprovals, skipped, sample: state.sampleIds.length }, ip: actor.ip });
    return { approved, firstApprovals, skipped };
  }

  async bulkReject(ids: string[], note: string | undefined, actor: Actor): Promise<{ rejected: number; skipped: number }> {
    let rejected = 0;
    let skipped = 0;
    for (const id of ids) {
      try {
        await this.decide(id, { decision: 'reject', note }, actor);
        rejected++;
      } catch {
        skipped++;
      }
    }
    return { rejected, skipped };
  }

  // ── catalog management (ADM-4, ADM-5) ─────────────────────────────────────

  async list(q: AdminDesignQuery): Promise<{ items: AdminDesignRow[]; total: number; page: number; pageSize: number }> {
    const where: Prisma.DesignWhereInput = {
      storefront: 'main',
      isCustom: false,
      ...(q.status ? { status: q.status } : {}),
      ...(q.collection ? { collection: { slug: q.collection } } : {}),
      ...(q.q ? { OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { slug: { contains: q.q.toLowerCase() } }, { tags: { has: q.q.toLowerCase() } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.design.findMany({
        where,
        include: { collection: { select: { slug: true } }, category: { select: { slug: true } }, assets: { where: { kind: 'preview' }, take: 1 } },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.design.count({ where }),
    ]);
    const items = await Promise.all(
      rows.map(async (d) => ({
        id: d.id,
        slug: d.slug,
        title: d.title,
        status: d.status,
        rating: d.rating,
        collection: d.collection?.slug ?? null,
        category: d.category?.slug ?? null,
        detailLevel: d.detailLevel,
        pairing: d.pairing,
        ageBand: d.ageBand,
        tags: d.tags,
        scheduledAt: d.scheduledAt?.toISOString() ?? null,
        publishedAt: d.publishedAt?.toISOString() ?? null,
        retiredAt: d.retiredAt?.toISOString() ?? null,
        previewUrl: await this.sign(d.assets[0]),
      })),
    );
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  private async catalogDesign(id: string) {
    const d = await this.prisma.design.findFirst({ where: { id, isCustom: false } });
    if (!d) throw notFound();
    return d;
  }

  async update(id: string, body: DesignUpdateBody, actor: Actor): Promise<void> {
    const d = await this.catalogDesign(id);
    if (body.ageBand !== undefined && (d.rating === 'kids') !== Boolean(body.ageBand)) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'age_band_required', 'Kids designs need an age band; other designs must not have one');
    }
    if (body.pairing && d.audience === 'kids' && body.pairing !== 'not_applicable') throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'validation_failed', 'Kids designs have no pairing');
    const data = { ...body, ...(body.tags ? { tags: [...new Set(body.tags.map((t) => t.trim().toLowerCase()))] } : {}) };
    await this.prisma.$transaction(async (tx) => {
      await tx.design.update({ where: { id }, data });
      const before = Object.fromEntries(Object.keys(body).map((k) => [k, (d as Record<string, unknown>)[k]]));
      await this.audit.record({ actorId: actor.userId, action: 'design.update', subjectType: 'design', subjectId: id, before, after: body, ip: actor.ip }, tx);
    });
  }

  /** ADM-4 / MOD-3 / EC-GEN-06: one step, integrity-checked, logged, caches purged. Kids <-> general needs a target category. */
  async changeRating(id: string, body: RatingChangeBody, actor: Actor): Promise<{ rating: DesignRating; collection: string; category: string }> {
    const d = await this.catalogDesign(id);
    if (isAdultRating(body.rating)) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'rating_not_allowed', 'Adult ratings are not available in this store');
    const categoryId = body.categoryId ?? d.categoryId!;
    const category = await this.prisma.category.findUnique({ where: { id: categoryId }, include: { collection: true } });
    if (!category) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'category_mismatch', 'Pick a category in the new collection');
    const ageBand = body.rating === 'kids' ? (body.ageBand !== undefined ? body.ageBand : d.ageBand) : null;
    const { audience } = await this.integrity.assertPlacement({ rating: body.rating, collectionId: category.collectionId, categoryId, ageBand });
    await this.prisma.$transaction(async (tx) => {
      await tx.design.update({
        where: { id },
        data: { rating: body.rating, audience, ageBand, collectionId: category.collectionId, categoryId, ...(audience === 'kids' ? { pairing: 'not_applicable' } : {}) },
      });
      if (audience === 'kids') {
        // CFG-6: kids designs recommend kids-safe media only.
        await tx.designMedium.deleteMany({ where: { designId: id, medium: { kidsSafe: false } } });
      }
      await this.audit.record(
        { actorId: actor.userId, action: 'design.rating_change', subjectType: 'design', subjectId: id, before: { rating: d.rating, categoryId: d.categoryId, ageBand: d.ageBand }, after: { rating: body.rating, categoryId, ageBand, reason: body.reason }, ip: actor.ip },
        tx,
      );
    });
    await this.purge(id);
    return { rating: body.rating, collection: category.collection.slug, category: category.slug };
  }

  async retire(id: string, reason: string, actor: Actor): Promise<void> {
    const d = await this.catalogDesign(id);
    if (d.status === 'retired') return;
    await this.prisma.$transaction(async (tx) => {
      await tx.design.update({ where: { id }, data: { status: 'retired', retiredAt: new Date(), scheduledAt: null } });
      await this.audit.record({ actorId: actor.userId, action: 'design.retire', subjectType: 'design', subjectId: id, before: { status: d.status }, after: { status: 'retired', reason }, ip: actor.ip }, tx);
    });
    await this.purge(id);
  }

  async schedule(id: string, publishAt: Date, actor: Actor): Promise<void> {
    const d = await this.catalogDesign(id);
    if (!['in_review', 'approved'].includes(d.status)) throw new ApiException(HttpStatus.CONFLICT, 'illegal_transition', 'Only designs in review or approved can be scheduled');
    if (publishAt.getTime() <= Date.now()) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Pick a time in the future');
    await this.prisma.$transaction(async (tx) => {
      await tx.design.update({ where: { id }, data: { scheduledAt: publishAt } });
      await this.audit.record({ actorId: actor.userId, action: 'design.schedule', subjectType: 'design', subjectId: id, before: { scheduledAt: d.scheduledAt }, after: { scheduledAt: publishAt.toISOString() }, ip: actor.ip }, tx);
    });
  }

  /** Publish now: only approved designs (review complete, MOD-1). */
  async publish(id: string, actor: Actor): Promise<void> {
    const d = await this.catalogDesign(id);
    if (d.status === 'published') return;
    if (d.status !== 'approved') throw new ApiException(HttpStatus.CONFLICT, 'illegal_transition', 'Only approved designs can be published (MOD-1)');
    await this.prisma.$transaction(async (tx) => {
      await tx.design.update({ where: { id }, data: { status: 'published', publishedAt: new Date(), scheduledAt: null } });
      await this.audit.record({ actorId: actor.userId, action: 'design.publish', subjectType: 'design', subjectId: id, before: { status: d.status }, after: { status: 'published' }, ip: actor.ip }, tx);
    });
  }

  /** Hold: take a published design off the store without retiring it (back to approved). */
  async hold(id: string, reason: string, actor: Actor): Promise<void> {
    const d = await this.catalogDesign(id);
    if (d.status !== 'published') throw new ApiException(HttpStatus.CONFLICT, 'illegal_transition', 'Only published designs can be held');
    await this.prisma.$transaction(async (tx) => {
      await tx.design.update({ where: { id }, data: { status: 'approved', scheduledAt: null } });
      await this.audit.record({ actorId: actor.userId, action: 'design.hold', subjectType: 'design', subjectId: id, before: { status: d.status }, after: { status: 'approved', reason }, ip: actor.ip }, tx);
    });
    await this.purge(id);
  }

  /** ADM-5: publish approved designs whose time has come. Returns how many were published. */
  async publishDue(now = new Date()): Promise<number> {
    const due = await this.prisma.design.findMany({ where: { status: 'approved', isCustom: false, scheduledAt: { lte: now } }, select: { id: true } });
    for (const { id } of due) {
      await this.prisma.$transaction(async (tx) => {
        const n = await tx.design.updateMany({ where: { id, status: 'approved' }, data: { status: 'published', publishedAt: now, scheduledAt: null } });
        if (n.count) await this.audit.record({ actorId: null, action: 'design.publish.scheduled', subjectType: 'design', subjectId: id, after: { status: 'published' } }, tx);
      });
    }
    return due.length;
  }

  /** Drop cached renders of the design's previews (AssetService) so nothing stale is served after retire / re-rate / hold. */
  private async purge(designId: string): Promise<void> {
    const assets = await this.prisma.designAsset.findMany({ where: { designId }, select: { id: true } });
    for (const a of assets) this.assets.purge(a.id);
  }
}
