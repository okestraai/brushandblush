import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma, type ReviewStatus } from '@prisma/client';
import {
  REVIEW_LIMITS,
  type CreateReviewFields,
  type ReviewDecisionRequest,
  type ReviewDto,
  type ReviewListResponse,
  type ReviewModerationItem,
  type SubmitReviewResponse,
} from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import { AssetService } from '../assets/asset.service';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import type Redis from 'ioredis';
import { randomUUID, createHash } from 'node:crypto';
import { REDIS } from '../redis/redis.module';
import { ENV, type Env } from '../config/env.module';
import { HASH_MATCHER, type HashMatcher } from '../providers/safety/hash-matcher';
import { CONTENT_CLASSIFIER, type ClassificationResult, type ContentClassifier } from '../providers/safety/content-classifier';
import { publicDesignWhere } from '../catalog/visibility';
import type { AuthContext } from '../auth/auth.types';
import { EXT, sniffImageType } from './image-sniff';

export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Not found');
const PHOTO_REFUSED = () => new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'photo_refused', 'One of the photos cannot be accepted. Please share a photo of the finished piece only.');
export const REVIEW_SUBMISSIONS_PER_HOUR = 10;

/** "Ana Lopez" -> "Ana L."; never the email. */
export function displayName(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Customer';
  return parts.length === 1 ? parts[0].slice(0, 40) : `${parts[0].slice(0, 40)} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

const REVIEW_INCLUDE = { user: { select: { name: true } } } satisfies Prisma.ReviewInclude;
type ReviewRow = Prisma.ReviewGetPayload<{ include: typeof REVIEW_INCLUDE }>;

/**
 * CAT-10: ratings and reviews with photos of finished pieces, moderated before display.
 *  - Submissions are always `pending` and open a ModerationCase in the `review` queue (MOD queue in admin).
 *  - Photos: type sniffed from bytes, size/count capped, scanned by ContentClassifier (MOD-8 seam) before storage;
 *    a `refuse` verdict rejects the upload. Stored in the private `uploads` container under `reviews/`.
 *  - Public reads show approved reviews of publicly visible designs only; photo URLs are short-lived signed URLs.
 *  - Editing a review sends it back to `pending`.
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly assets: AssetService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    @Inject(CONTENT_CLASSIFIER) private readonly classifier: ContentClassifier,
    @Inject(HASH_MATCHER) private readonly hashMatcher: HashMatcher,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Photo reviews need the real MOD-8/MOD-9 vendors in production (same rule as CUSTOM_OUTLINES_ENABLED). */
  photosAvailable(): boolean {
    return !(this.env.NODE_ENV === 'production' && (this.env.CONTENT_CLASSIFIER_DRIVER === 'mock' || this.env.HASH_MATCHER_DRIVER === 'mock'));
  }

  /** NFR-6 (QA M2-F06): at most REVIEW_SUBMISSIONS_PER_HOUR submissions per account per hour. */
  private async rateLimit(userId: string): Promise<void> {
    const key = `rl:review-submit:${userId}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 3600);
    if (n > REVIEW_SUBMISSIONS_PER_HOUR) throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, 'rate_limited', 'You have sent a lot of reviews. Please try again later.');
  }

  /**
   * MOD-9 / MOD-10 on a known-CSAM hash match: the image is preserved under legal hold (frozen Upload row, retention
   * ignored), the account is frozen, and an escalated case opens in the upload queue for the reporting procedure.
   * Nothing is attached to the review and nothing is shown to staff as a review item. The customer sees the same
   * generic refusal as any other refused photo.
   */
  private async holdHashMatch(userId: string, buffer: Buffer, type: string, match: { provider: string; matchRef?: string; perceptualHash?: string }): Promise<never> {
    const key = `legal-hold/reviews/${randomUUID()}.${EXT[type]}`;
    await this.storage.put({ container: 'uploads', key, body: buffer, contentType: type });
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const upload = await tx.upload.create({
        data: {
          userId, storageKey: key, contentType: type, byteSize: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex'),
          perceptualHash: match.perceptualHash ?? null, status: 'frozen', consentAcceptedAt: now, deleteAfter: now, frozenAt: now,
          scanResults: { source: 'review_photo', hashMatch: { provider: match.provider, matchRef: match.matchRef ?? null } },
          refusalReason: 'known_csam_hash_match',
        },
      });
      await tx.moderationCase.create({
        data: { queue: 'upload', subjectType: 'upload', subjectId: upload.id, reason: 'known_csam_hash_match', decision: 'escalate', signals: { source: 'review_photo', provider: match.provider, matchRef: match.matchRef ?? null } },
      });
      await tx.user.update({ where: { id: userId }, data: { disabledAt: now } });
      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
      await this.audit.record({ actorId: null, action: 'upload.freeze_hash_match', subjectType: 'upload', subjectId: upload.id, after: { source: 'review_photo', userId } }, tx);
    });
    throw PHOTO_REFUSED();
  }

  private async signedPhotos(keys: string[]): Promise<string[]> {
    return Promise.all(keys.map(async (k) => (await this.assets.signPrivate('uploads', k)).url));
  }

  private async toDto(r: ReviewRow, withPhotos: boolean): Promise<ReviewDto> {
    return {
      id: r.id,
      rating: r.rating,
      title: r.title,
      body: r.body,
      authorName: displayName(r.user.name),
      verifiedPurchase: Boolean(r.orderItemId),
      photoUrls: withPhotos ? await this.signedPhotos(r.photoKeys) : [],
      createdAt: r.createdAt.toISOString(),
    };
  }

  async list(slug: string, page = 1, pageSize = 10): Promise<ReviewListResponse> {
    const design = await this.prisma.design.findFirst({ where: { ...publicDesignWhere(), slug }, select: { id: true, audience: true } });
    if (!design) throw notFound();
    const where = { designId: design.id, status: 'approved' } satisfies Prisma.ReviewWhereInput;
    const [rows, total, groups] = await Promise.all([
      this.prisma.review.findMany({ where, include: REVIEW_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.review.count({ where }),
      this.prisma.review.groupBy({ by: ['rating'], where, _count: { _all: true } }),
    ]);
    const distribution = [1, 2, 3, 4, 5].map((star) => groups.find((g) => g.rating === star)?._count._all ?? 0);
    const sum = distribution.reduce((acc, n, i) => acc + n * (i + 1), 0);
    return {
      items: await Promise.all(rows.map((r) => this.toDto(r, true))),
      page,
      pageSize,
      total,
      summary: { average: total ? Math.round((sum / total) * 10) / 10 : null, count: total, distribution },
      photosEnabled: this.photosAvailable() && design.audience !== 'kids',
    };
  }

  async submit(slug: string, auth: AuthContext, fields: CreateReviewFields, photos: UploadedPhoto[]): Promise<SubmitReviewResponse> {
    if (!(await this.settings.get('REVIEWS_ENABLED'))) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'reviews_disabled', 'Reviews are switched off right now');
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId }, select: { disabledAt: true } });
    if (!user || user.disabledAt) throw new ApiException(HttpStatus.UNAUTHORIZED, 'unauthenticated', 'Please sign in');
    const design = await this.prisma.design.findFirst({ where: { ...publicDesignWhere(), slug }, select: { id: true, audience: true } });
    if (!design) throw notFound();
    if (photos.length && !this.photosAvailable()) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'review_photos_unavailable', 'Photo reviews are not available yet. You can still send your review without photos.');
    // QA M2-F08, pending the owner's decision (prd-gaps G-39): kids-design reviews are text-only (photos may show children).
    if (photos.length && design.audience === 'kids') throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'photos_not_accepted', 'Reviews of kids designs are text-only for now.');
    await this.rateLimit(auth.userId);
    if (photos.length > REVIEW_LIMITS.maxPhotos) throw new ApiException(HttpStatus.BAD_REQUEST, 'too_many_photos', `Up to ${REVIEW_LIMITS.maxPhotos} photos`);

    // Validate and scan every photo before storing anything.
    const checked: Array<{ buffer: Buffer; type: string; scan: ClassificationResult }> = [];
    for (const p of photos) {
      if (p.size > REVIEW_LIMITS.maxPhotoBytes) throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, 'photo_too_large', 'Each photo must be 8 MB or less');
      const type = sniffImageType(p.buffer);
      if (!type) throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'photo_type', 'Photos must be JPEG, PNG or WebP');
      // MOD-9 first: known-CSAM hash matching before anything else looks at the image.
      const match = await this.hashMatcher.match(p.buffer);
      if (match.matched) await this.holdHashMatch(auth.userId, p.buffer, type, match);
      const scan = await this.classifier.classify(p.buffer, type);
      if (scan.verdict === 'refuse') throw PHOTO_REFUSED();
      checked.push({ buffer: p.buffer, type, scan });
    }

    const orderItem = await this.prisma.orderItem.findFirst({ where: { designId: design.id, order: { userId: auth.userId } }, select: { id: true } });
    const existing = await this.prisma.review.findUnique({ where: { userId_designId: { userId: auth.userId, designId: design.id } } });

    const review = existing
      ? await this.prisma.review.update({
          where: { id: existing.id },
          data: { rating: fields.rating, title: fields.title ?? null, body: fields.body, status: 'pending', moderatedById: null, moderatedAt: null, orderItemId: orderItem?.id ?? existing.orderItemId },
        })
      : await this.prisma.review.create({
          data: { designId: design.id, userId: auth.userId, rating: fields.rating, title: fields.title ?? null, body: fields.body, orderItemId: orderItem?.id ?? null },
        });

    const stamp = Date.now().toString(36);
    const keys: string[] = [];
    for (const [i, c] of checked.entries()) {
      const key = `reviews/${review.id}/${stamp}-${i}.${EXT[c.type]}`;
      await this.storage.put({ container: 'uploads', key, body: c.buffer, contentType: c.type });
      keys.push(key);
    }
    // A resubmission replaces the photos only when new ones are sent.
    if (checked.length || !existing) {
      const old = existing?.photoKeys ?? [];
      await this.prisma.review.update({ where: { id: review.id }, data: { photoKeys: keys } });
      await Promise.all(old.map((k) => this.storage.delete('uploads', k).catch(() => undefined)));
    }

    const signals = checked.length ? { photos: checked.map((c) => ({ verdict: c.scan.verdict, reasons: c.scan.reasons, scores: c.scan.scores, provider: c.scan.provider })) } : null;
    const reason = checked.some((c) => c.scan.verdict === 'review') ? 'Review with photos flagged by the classifier' : existing ? 'Edited review' : 'New review';
    const open = await this.prisma.moderationCase.findFirst({ where: { subjectType: 'review', subjectId: review.id, status: { not: 'decided' } } });
    if (open) {
      await this.prisma.moderationCase.update({ where: { id: open.id }, data: { reason, signals: signals ?? Prisma.JsonNull } });
    } else {
      await this.prisma.moderationCase.create({ data: { queue: 'review', subjectType: 'review', subjectId: review.id, reason, signals: signals ?? Prisma.JsonNull } });
    }
    return { id: review.id, status: 'pending' };
  }

  // ─── staff ───────────────────────────────────────────────────────────────────
  async moderationList(viewer: AuthContext, status: ReviewStatus = 'pending', page = 1, pageSize = 25): Promise<{ items: ReviewModerationItem[]; total: number; page: number; pageSize: number }> {
    const where = { status } satisfies Prisma.ReviewWhereInput;
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        include: { ...REVIEW_INCLUDE, design: { select: { slug: true, title: true } } },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.review.count({ where }),
    ]);
    const cases = await this.prisma.moderationCase.findMany({ where: { subjectType: 'review', subjectId: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: 'desc' } });
    // MOD-14: customer photos only for trained moderators, and every view is logged.
    const canSeePhotos = viewer.role === 'moderator';
    const withPhotos = rows.filter((r) => r.photoKeys.length);
    if (canSeePhotos && withPhotos.length) {
      await this.audit.record({ actorId: viewer.userId, action: 'review.photos_view', subjectType: 'review', subjectId: null, after: { reviewIds: withPhotos.map((r) => r.id) } });
    }
    const items = await Promise.all(
      rows.map(async (r) => {
        const c = cases.find((x) => x.subjectId === r.id);
        return {
          ...(await this.toDto(r, canSeePhotos)),
          status: r.status,
          designId: r.designId,
          designSlug: r.design.slug,
          designTitle: r.design.title,
          caseId: c?.id ?? null,
          signals: c?.signals ?? null,
        };
      }),
    );
    return { items, total, page, pageSize };
  }

  async decide(id: string, req: ReviewDecisionRequest, actor: AuthContext, ip?: string): Promise<SubmitReviewResponse> {
    const review = await this.prisma.review.findUnique({ where: { id } });
    if (!review) throw notFound();
    const status: ReviewStatus = req.decision === 'approve' ? 'approved' : 'rejected';
    await this.prisma.$transaction(async (tx) => {
      await tx.review.update({ where: { id }, data: { status, moderatedById: actor.userId, moderatedAt: new Date() } });
      await tx.moderationCase.updateMany({
        where: { subjectType: 'review', subjectId: id, status: { not: 'decided' } },
        data: { status: 'decided', decision: req.decision, decisionNote: req.note ?? null, decidedAt: new Date(), assignedToId: actor.userId },
      });
      await this.audit.record({ actorId: actor.userId, action: `review.${req.decision}`, subjectType: 'review', subjectId: id, before: { status: review.status }, after: { status, note: req.note ?? null }, ip }, tx);
    });
    // Minimise kept photos (ACC-4): a rejected review's photos are deleted.
    if (status === 'rejected' && review.photoKeys.length) {
      await Promise.all(review.photoKeys.map((k) => this.storage.delete('uploads', k).catch(() => undefined)));
      await this.prisma.review.update({ where: { id }, data: { photoKeys: [] } });
    }
    return { id, status };
  }
}
