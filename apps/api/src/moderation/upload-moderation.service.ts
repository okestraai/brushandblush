import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { ModerationCase, Prisma, Upload } from '@prisma/client';
import type { UploadCaseDecisionRequest, UploadCaseDto, UploadImageUrlDto, UploadQueueDto, UploadQueueQuery } from '@bb/contracts';
import { ApiException } from '../common/api-exception';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import { CustomEmailsService } from '../custom/custom-emails.service';
import { CustomPipelineService } from '../custom/custom-pipeline.service';
import { LegalHoldService } from './legal-hold.service';

/** MOD-13: a moderator opens a photo for a minute at a time; each open is a logged view (MOD-14). */
export const STAFF_IMAGE_TTL_SECONDS = 60;
const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Case not found');

/**
 * ADM-8 upload moderation queue. Only the `moderator` role reaches it; the store owner is deliberately excluded
 * (QA G-36: only the customer and moderators may see a customer's photo). Legal-hold cases are listed as metadata
 * only; there is no route that returns their image, and no decision route can move them.
 */
@Injectable()
export class UploadModerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    private readonly legal: LegalHoldService,
    private readonly pipeline: CustomPipelineService,
    private readonly emails: CustomEmailsService,
  ) {}

  private dto(c: ModerationCase, u: Upload | undefined, now: Date): UploadCaseDto {
    const legalHold = c.reason === 'legal_hold' || u?.status === 'frozen';
    const replyBy = u?.reviewReplyBy ?? null;
    return {
      id: c.id,
      uploadId: c.subjectId,
      reason: c.reason,
      status: c.status,
      signals: legalHold ? null : ((c.signals as Record<string, unknown> | null) ?? null),
      createdAt: c.createdAt.toISOString(),
      ageHours: Math.round(((now.getTime() - c.createdAt.getTime()) / 3_600_000) * 10) / 10,
      overdue: c.status !== 'decided' && !!replyBy && replyBy < now,
      replyBy: replyBy?.toISOString() ?? null,
      legalHold,
      decision: c.decision ?? null,
      decidedAt: c.decidedAt?.toISOString() ?? null,
    };
  }

  /**
   * Oldest first, paged. Counts are taken over every undecided case so a long queue can never hide
   * work: a fixed `take` with page-local counts once made cases past the first 200 invisible.
   */
  async queue(query: UploadQueueQuery = { limit: 100 }): Promise<UploadQueueDto> {
    const now = new Date();
    const undecided: Prisma.ModerationCaseWhereInput = { queue: 'upload', subjectType: 'upload', status: { not: 'decided' } };

    // Queue-wide counts (lightweight columns only).
    const all = await this.prisma.moderationCase.findMany({ where: undecided, select: { subjectId: true, reason: true, createdAt: true } });
    const allUploads = await this.prisma.upload.findMany({
      where: { id: { in: all.map((c) => c.subjectId) } },
      select: { id: true, status: true, reviewReplyBy: true },
    });
    const upById = new Map(allUploads.map((u) => [u.id, u]));
    const open = all.filter((c) => c.reason !== 'legal_hold' && upById.get(c.subjectId)?.status !== 'frozen');
    const overdueCount = open.filter((c) => {
      const replyBy = upById.get(c.subjectId)?.reviewReplyBy;
      return !!replyBy && replyBy < now;
    }).length;
    const oldest = open.reduce<Date | null>((min, c) => (!min || c.createdAt < min ? c.createdAt : min), null);

    // The requested page.
    const where: Prisma.ModerationCaseWhereInput = { ...undecided, ...(query.uploadId ? { subjectId: query.uploadId } : {}) };
    const [total, page] = await Promise.all([
      this.prisma.moderationCase.count({ where }),
      this.prisma.moderationCase.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      }),
    ]);
    const hasMore = page.length > query.limit;
    const cases = hasMore ? page.slice(0, query.limit) : page;
    const uploads = await this.prisma.upload.findMany({ where: { id: { in: cases.map((c) => c.subjectId) } } });
    const byId = new Map(uploads.map((u) => [u.id, u]));
    return {
      cases: cases.map((c) => this.dto(c, byId.get(c.subjectId), now)),
      openCount: open.length,
      overdueCount,
      oldestOpenHours: oldest ? Math.round(((now.getTime() - oldest.getTime()) / 3_600_000) * 10) / 10 : null,
      total,
      nextCursor: hasMore ? cases[cases.length - 1].id : null,
    };
  }

  private async load(caseId: string): Promise<{ kase: ModerationCase; upload: Upload }> {
    const kase = await this.prisma.moderationCase.findFirst({ where: { id: caseId, queue: 'upload', subjectType: 'upload' } });
    if (!kase) throw notFound();
    const upload = await this.prisma.upload.findUnique({ where: { id: kase.subjectId } });
    if (!upload) throw notFound();
    return { kase, upload };
  }

  async view(actorId: string, caseId: string, ip: string): Promise<UploadCaseDto> {
    const { kase, upload } = await this.load(caseId);
    await this.audit.record({ actorId, action: 'moderation.case_view', subjectType: 'moderation_case', subjectId: kase.id, ip });
    return this.dto(kase, upload, new Date());
  }

  /** MOD-13/MOD-14: short-lived link to the normalised copy (never the original), logged with who and from where. */
  async imageUrl(actorId: string, caseId: string, ip: string): Promise<UploadImageUrlDto> {
    const { kase, upload } = await this.load(caseId);
    if (kase.reason === 'legal_hold' || upload.status === 'frozen') {
      await this.audit.record({ actorId, action: 'upload.view_refused', subjectType: 'upload', subjectId: upload.id, after: { caseId, reason: 'legal_hold' }, ip });
      throw new ApiException(HttpStatus.FORBIDDEN, 'legal_hold', 'This upload is under legal hold and cannot be viewed.');
    }
    if (kase.status === 'decided' || upload.status !== 'in_review' || !upload.normalizedKey) {
      throw new ApiException(HttpStatus.CONFLICT, 'not_in_review', 'This upload is not waiting for review.');
    }
    const url = await this.storage.signedUrl('uploads', upload.normalizedKey, { ttlSeconds: STAFF_IMAGE_TTL_SECONDS });
    await this.audit.record({ actorId, action: 'upload.view', subjectType: 'upload', subjectId: upload.id, after: { caseId, ttlSeconds: STAFF_IMAGE_TTL_SECONDS }, ip });
    return { url, expiresAt: new Date(Date.now() + STAFF_IMAGE_TTL_SECONDS * 1000).toISOString() };
  }

  async decide(actorId: string, caseId: string, req: UploadCaseDecisionRequest, ip: string): Promise<UploadCaseDto> {
    const { kase, upload } = await this.load(caseId);
    if (kase.reason === 'legal_hold' || upload.status === 'frozen') throw new ApiException(HttpStatus.FORBIDDEN, 'legal_hold', 'Legal-hold cases are handled outside this queue.');
    if (kase.status === 'decided') throw new ApiException(HttpStatus.CONFLICT, 'already_decided', 'Someone already decided this case.');
    if (req.decision === 'reject' && !req.refusalCode) throw new ApiException(HttpStatus.BAD_REQUEST, 'refusal_code_required', 'Pick the reason the customer will see.');
    const now = new Date();

    if (req.decision === 'escalate') {
      // Suspected CSAM: freeze closes this case and opens the legal-hold one (MOD-10).
      await this.legal.freeze({ uploadId: upload.id, source: 'moderator', actorId, ip });
    } else {
      const claimed = await this.prisma.moderationCase.updateMany({
        where: { id: kase.id, status: { not: 'decided' } },
        data: { status: 'decided', decision: req.decision, decisionNote: req.note ?? null, decidedAt: now, assignedToId: actorId },
      });
      if (claimed.count === 0) throw new ApiException(HttpStatus.CONFLICT, 'already_decided', 'Someone already decided this case.');
      if (upload.status === 'in_review') {
        if (req.decision === 'approve') {
          await this.prisma.upload.update({ where: { id: upload.id }, data: { status: 'accepted', outcomeEmailedAt: now } });
          await this.pipeline.writeClearance(upload.id);
          await this.emails.approved(upload.userId, upload.id);
        } else {
          await this.pipeline.refuse(upload.id, upload.userId, req.refusalCode!, { outcomeEmailedAt: now });
          await this.emails.refused(upload.userId, upload.id, req.refusalCode!);
        }
      }
    }
    await this.audit.record({
      actorId,
      action: 'moderation.decision',
      subjectType: 'moderation_case',
      subjectId: kase.id,
      before: { uploadStatus: upload.status },
      after: { decision: req.decision, refusalCode: req.refusalCode ?? null, uploadId: upload.id, note: req.note ?? null },
      ip,
    });
    const after = await this.load(caseId);
    return this.dto(after.kase, after.upload, new Date());
  }
}
