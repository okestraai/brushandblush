import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import { CSAM_REPORT_HOOK, type CsamEvidence, type CsamReportHook } from './csam-report';
import { keys } from '../custom/custom.util';

export interface FreezeInput {
  uploadId: string;
  source: CsamEvidence['source'];
  matchRef?: string;
  /** Staff member who escalated, or null for an automated match. */
  actorId?: string | null;
  ip?: string | null;
}

/**
 * MOD-10, the suspected-CSAM path. Invariants (tests: custom-safety.e2e.test.ts):
 *  1. Nothing is shown back: the upload becomes `frozen`; every read path (customer DTO, signed URLs, the moderation
 *     image route) refuses frozen uploads, and the customer only ever sees the `generic` refusal.
 *  2. Nothing is converted: queued/running conversion jobs fail, the worker clearance marker is removed, and any
 *     design made from it is retired so even its owner can't open it.
 *  3. Nothing is deleted by staff or by retention: DB triggers (uploads_frozen_no_delete, uploads_legal_hold_locked)
 *     refuse it, and no API route deletes a frozen upload.
 *  4. The account is frozen: disabled, every refresh token revoked; it can't be re-enabled while the hold lasts
 *     (trigger users_legal_hold_stays_frozen).
 *  5. Evidence is preserved (original bytes, sha256, consent record, IPs) and the report hook is called with
 *     references only.
 */
@Injectable()
export class LegalHoldService {
  private readonly log = new Logger(LegalHoldService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    @Inject(CSAM_REPORT_HOOK) private readonly reports: CsamReportHook,
  ) {}

  async freeze(input: FreezeInput): Promise<{ caseId: string }> {
    const now = new Date();
    const { caseId, upload } = await this.prisma.$transaction(async (tx) => {
      const upload = await tx.upload.findUniqueOrThrow({ where: { id: input.uploadId } });
      const prior = (upload.scanResults ?? {}) as Prisma.JsonObject;
      if (upload.status !== 'frozen') {
        await tx.upload.update({
          where: { id: upload.id },
          data: {
            status: 'frozen',
            frozenAt: now,
            refusalReason: 'generic',
            scanResults: { ...prior, legalHold: { source: input.source, matchRef: input.matchRef ?? null, at: now.toISOString() } },
          },
        });
      }
      await tx.conversionJob.updateMany({ where: { uploadId: upload.id, status: { in: ['queued', 'running'] } }, data: { status: 'failed', failure: 'policy', finishedAt: now } });
      await tx.design.updateMany({ where: { isCustom: true, sourceJob: { uploadId: upload.id } }, data: { status: 'retired', retiredAt: now } });
      await tx.user.update({ where: { id: upload.userId }, data: { disabledAt: now } });
      await tx.refreshToken.updateMany({ where: { userId: upload.userId, revokedAt: null }, data: { revokedAt: now } });
      const existing = await tx.moderationCase.findFirst({ where: { queue: 'upload', subjectType: 'upload', subjectId: upload.id, reason: 'legal_hold' } });
      const kase =
        existing ??
        (await tx.moderationCase.create({
          data: {
            queue: 'upload',
            subjectType: 'upload',
            subjectId: upload.id,
            reason: 'legal_hold',
            status: 'in_review',
            decision: 'escalate',
            assignedToId: input.actorId ?? null,
            signals: { source: input.source, matchRef: input.matchRef ?? null, sha256: upload.sha256 },
          },
        }));
      // Close any ordinary review case: the upload must never be offered for a normal decision again.
      await tx.moderationCase.updateMany({
        where: { queue: 'upload', subjectType: 'upload', subjectId: upload.id, reason: { not: 'legal_hold' }, status: { not: 'decided' } },
        data: { status: 'decided', decision: 'escalate', decidedAt: now, decisionNote: 'Moved to legal hold' },
      });
      await this.audit.record(
        {
          actorId: input.actorId ?? null,
          action: 'upload.legal_hold',
          subjectType: 'upload',
          subjectId: upload.id,
          after: { source: input.source, caseId: kase.id, userFrozen: upload.userId },
          ip: input.ip ?? null,
        },
        tx,
      );
      return { caseId: kase.id, upload };
    });

    // The worker must never convert it, even if a stale job is still in the queue.
    await this.storage.delete('uploads', keys.clearance(upload.id)).catch(() => undefined);
    try {
      const report = await this.reports.file({
        caseId,
        uploadId: upload.id,
        userId: upload.userId,
        source: input.source,
        sha256: upload.sha256,
        storageKey: upload.storageKey,
        matchRef: input.matchRef,
        detectedAt: now.toISOString(),
        uploaderIp: upload.consentIp,
      });
      const kase = await this.prisma.moderationCase.findUniqueOrThrow({ where: { id: caseId } });
      await this.prisma.moderationCase.update({
        where: { id: caseId },
        data: { signals: { ...((kase.signals ?? {}) as Prisma.JsonObject), report: { status: report.status, reference: report.reference } } },
      });
    } catch (e) {
      // The hold stands either way; the case shows no report reference until someone files it.
      this.log.error(`report hook failed for case ${caseId}: ${String(e)}`);
    }
    return { caseId };
  }

  async isFrozenUser(userId: string): Promise<boolean> {
    return (await this.prisma.upload.count({ where: { userId, status: 'frozen' } })) > 0;
  }
}
