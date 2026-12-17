import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CustomRefusalCode } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import { ImageSafetyService } from '../moderation/image-safety.service';
import { LegalHoldService } from '../moderation/legal-hold.service';
import { CustomEmailsService } from './custom-emails.service';
import { CustomLimitsService } from './custom-limits.service';
import { CustomQueueService, type WorkerResult } from './custom-queue.service';
import { addBusinessDays, keys, printableFor, wholePhotoOrientation, type SizeRow } from './custom.util';

/** Worker photo-quality issue -> customer refusal code (EC-CUS-02). */
const QUALITY_CODES: Record<string, CustomRefusalCode> = { too_dark: 'too_dark', too_blurry: 'blurry', no_clear_subject: 'no_subject' };

export interface WorkerVariant {
  index: number;
  svgKey: string;
  cleanKey: string;
  previewKey: string;
  regions: number;
  ok: boolean;
  sizes: Array<{ code: string; smallestRegionMm2: number; ok: boolean }>;
  [k: string]: unknown;
}

/** What we store per kept variant in conversion_jobs.variants (keys + checks, never image data). */
export interface StoredVariant {
  index: number;
  svgKey: string;
  previewKey: string;
  cleanKey: string;
  regions: number;
  /** Sizes the outline stays colourable at (worker size gate). */
  colourableSizes: string[];
  rescan: { verdict: string; reasons: string[] };
  kept: boolean;
}

/**
 * Applies the imaging worker's results. Safety order (CUS-3, QA review-custom #1):
 *  intake: hash match on the original bytes (CustomService) -> worker `scan` normalises + measures ->
 *  here: hash match again on the normalised copy, then the classifier -> only then `accepted` + clearance marker.
 *  After `convert`, every outline is scanned again before anyone sees it (MOD-11).
 * Every handler is idempotent and ignores results for uploads that moved on (frozen, refused, deleted).
 */
@Injectable()
export class CustomPipelineService implements OnModuleInit {
  private readonly log = new Logger(CustomPipelineService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    private readonly safety: ImageSafetyService,
    private readonly legal: LegalHoldService,
    private readonly emails: CustomEmailsService,
    private readonly limits: CustomLimitsService,
    private readonly queue: CustomQueueService,
  ) {}

  onModuleInit(): void {
    this.queue.register(
      (r) => this.apply(r),
      (data, reason) => this.onJobFailed(data, reason),
    );
  }

  async sizes(): Promise<SizeRow[]> {
    // SIZE-2: a custom outline is a single design, so kits-only sizes are never offered for it.
    const rows = await this.prisma.sizeOption.findMany({ where: { active: true, kitsOnly: false }, orderBy: { sortOrder: 'asc' } });
    return rows.map((s) => ({ id: s.id, code: s.code, label: s.label, widthIn: Number(s.widthIn), heightIn: Number(s.heightIn) }));
  }

  async apply(result: WorkerResult): Promise<void> {
    if (result.step === 'scan') return this.onScanResult(result);
    if (result.step === 'convert') return this.onConvertResult(result);
  }

  async writeClearance(uploadId: string): Promise<void> {
    await this.storage.put({
      container: 'uploads',
      key: keys.clearance(uploadId),
      body: Buffer.from(JSON.stringify({ uploadId, status: 'accepted', at: new Date().toISOString() })),
      contentType: 'application/json',
    });
  }

  async refuse(uploadId: string, userId: string, code: CustomRefusalCode, extra: Prisma.UploadUpdateInput = {}): Promise<void> {
    await this.prisma.upload.update({ where: { id: uploadId }, data: { ...extra, status: 'refused', refusalReason: code } });
    await this.limits.recordRefusal(userId, uploadId);
  }

  async onScanResult(result: WorkerResult): Promise<void> {
    const upload = await this.prisma.upload.findUnique({ where: { id: result.uploadId } });
    if (!upload || upload.status !== 'scanning') return;
    if (result.status !== 'ok' || typeof result.normalizedKey !== 'string' || result.normalizedKey !== keys.normalised(upload.id)) {
      return this.refuse(upload.id, upload.userId, 'generic', { scanResults: { ...asObj(upload.scanResults), worker: { status: result.status } } });
    }
    const normalised = await this.storage.get('uploads', result.normalizedKey);
    const scan = await this.safety.scan(normalised, 'image/jpeg');
    const quality = (result.quality ?? {}) as { issues?: string[]; warnings?: string[]; faces?: number };
    const scanResults = {
      ...asObj(upload.scanResults),
      normalisedHash: { provider: scan.hash.provider, matched: scan.hash.matched, at: new Date().toISOString() },
      classifier: scan.classification ? { provider: scan.classification.provider, verdict: scan.classification.verdict, scores: scan.classification.scores, reasons: scan.classification.reasons } : null,
    } as Prisma.JsonObject;
    const base: Prisma.UploadUpdateInput = {
      normalizedKey: result.normalizedKey,
      widthPx: Number(result.width) || null,
      heightPx: Number(result.height) || null,
      quality: quality as Prisma.InputJsonValue,
      warnings: quality.warnings ?? [],
      perceptualHash: scan.hash.perceptualHash ?? upload.perceptualHash,
      scanResults,
    };
    if (scan.outcome === 'csam') {
      await this.prisma.upload.update({ where: { id: upload.id }, data: { scanResults } });
      await this.legal.freeze({ uploadId: upload.id, source: scan.hash.matched ? 'hash_match' : 'classifier', matchRef: scan.hash.matchRef });
      return;
    }
    if (scan.outcome === 'refuse') return this.refuse(upload.id, upload.userId, 'policy', base);
    const issue = (quality.issues ?? []).find((i) => QUALITY_CODES[i]);
    if (issue) return this.refuse(upload.id, upload.userId, QUALITY_CODES[issue], base);
    const w = Number(result.width) || 0;
    const h = Number(result.height) || 0;
    const whole = printableFor(w, h, { x: 0, y: 0, w: 1, h: 1 }, wholePhotoOrientation(w, h), await this.sizes());
    if (!whole.some((s) => s.printable)) return this.refuse(upload.id, upload.userId, 'too_small', base);

    if (scan.outcome === 'review') {
      const replyBy = addBusinessDays(new Date(), 1);
      await this.prisma.$transaction([
        this.prisma.upload.update({ where: { id: upload.id }, data: { ...base, status: 'in_review', reviewReplyBy: replyBy } }),
        this.prisma.moderationCase.create({
          data: { queue: 'upload', subjectType: 'upload', subjectId: upload.id, reason: scan.reasons[0] ?? 'classifier_review', signals: { scores: scan.classification?.scores ?? {}, reasons: scan.reasons } as Prisma.InputJsonValue },
        }),
      ]);
      await this.emails.inReview(upload.userId, upload.id, replyBy);
      return;
    }
    await this.prisma.upload.update({ where: { id: upload.id }, data: { ...base, status: 'accepted' } });
    await this.writeClearance(upload.id);
  }

  async onConvertResult(result: WorkerResult): Promise<void> {
    if (!result.conversionJobId) return;
    const job = await this.prisma.conversionJob.findUnique({ where: { id: result.conversionJobId }, include: { upload: true } });
    if (!job || job.uploadId !== result.uploadId || !['queued', 'running'].includes(job.status)) return;
    const now = new Date();
    const finish = (data: Prisma.ConversionJobUpdateInput) =>
      this.prisma.conversionJob.update({ where: { id: job.id }, data: { finishedAt: now, durationMs: now.getTime() - job.createdAt.getTime(), ...data } });
    if (job.upload.status !== 'accepted') {
      await finish({ status: 'failed', failure: 'policy' });
      return;
    }
    if (result.status !== 'ok' || !Array.isArray(result.variants)) {
      await finish({ status: 'failed', failure: 'retryable', error: String(result.error ?? result.status).slice(0, 200) });
      if (job.notifyOnRecovery) await this.emails.outlineFailed(job.upload.userId, job.uploadId);
      return;
    }
    const prefix = keys.jobPrefix(job.uploadId, job.id) + '/';
    const stored: StoredVariant[] = [];
    let withheld = 0;
    let review = false;
    let policy = false;
    for (const v of (result.variants as WorkerVariant[]).slice(0, 3)) {
      // Never trust keys from the queue blindly: they must sit under this job's own prefix.
      if (![v.svgKey, v.previewKey, v.cleanKey].every((k) => typeof k === 'string' && k.startsWith(prefix))) continue;
      if (!v.ok) continue; // failed the worker's own CUS-4 / vector quality gate
      // MOD-11: conversion can change how an image reads, so scan the outline the customer would see.
      const scan = await this.safety.scan(await this.storage.get('uploads', v.previewKey), 'image/png');
      if (scan.outcome === 'csam') {
        await finish({ status: 'failed', failure: 'policy' });
        await this.legal.freeze({ uploadId: job.uploadId, source: 'outline_rescan', matchRef: scan.hash.matchRef });
        return;
      }
      const kept = scan.outcome === 'pass';
      if (!kept) {
        withheld++;
        if (scan.outcome === 'review') review = true;
        else policy = true;
      }
      stored.push({
        index: v.index,
        svgKey: v.svgKey,
        previewKey: v.previewKey,
        cleanKey: v.cleanKey,
        regions: Number(v.regions) || 0,
        colourableSizes: (v.sizes ?? []).filter((s) => s.ok).map((s) => s.code),
        rescan: { verdict: scan.outcome, reasons: scan.reasons },
        kept,
      });
    }
    const keptCount = stored.filter((s) => s.kept).length;
    if (keptCount === 0) {
      if (policy || review) {
        await finish({ status: 'failed', failure: review && !policy ? 'in_review' : 'policy', variants: stored as unknown as Prisma.InputJsonValue, withheldCount: withheld });
        if (review && !policy) {
          const replyBy = addBusinessDays(now, 1);
          await this.prisma.$transaction([
            this.prisma.upload.update({ where: { id: job.uploadId }, data: { status: 'in_review', reviewReplyBy: replyBy } }),
            this.prisma.moderationCase.create({ data: { queue: 'upload', subjectType: 'upload', subjectId: job.uploadId, reason: 'outline_rescan_review', signals: { jobId: job.id } } }),
          ]);
          await this.storage.delete('uploads', keys.clearance(job.uploadId)).catch(() => undefined);
          await this.emails.inReview(job.upload.userId, job.uploadId, replyBy);
        } else {
          await this.refuse(job.uploadId, job.upload.userId, 'policy');
          await this.storage.delete('uploads', keys.clearance(job.uploadId)).catch(() => undefined);
        }
        return;
      }
      await finish({ status: 'failed', failure: 'retryable', error: 'no variant passed the quality gate' });
      return;
    }
    await finish({ status: 'succeeded', failure: null, variants: stored as unknown as Prisma.InputJsonValue, withheldCount: withheld, variantKeys: stored.filter((s) => s.kept).map((s) => s.svgKey) });
    if (job.notifyOnRecovery && !job.notifiedAt) {
      await this.prisma.conversionJob.update({ where: { id: job.id }, data: { notifiedAt: now } });
      await this.emails.outlineReady(job.upload.userId, job.uploadId);
    }
  }

  /** BullMQ gave up after its retries (EC-CUS-09). */
  async onJobFailed(data: { step: string; uploadId: string; conversionJobId?: string }, reason: string): Promise<void> {
    if (data.step === 'scan') {
      const upload = await this.prisma.upload.findUnique({ where: { id: data.uploadId } });
      if (upload?.status === 'scanning') await this.refuse(upload.id, upload.userId, 'generic', { scanResults: { ...asObj(upload.scanResults), worker: { failed: reason.slice(0, 200) } } });
      return;
    }
    if (!data.conversionJobId) return;
    const job = await this.prisma.conversionJob.findUnique({ where: { id: data.conversionJobId }, include: { upload: true } });
    if (!job || !['queued', 'running'].includes(job.status)) return;
    await this.prisma.conversionJob.update({ where: { id: job.id }, data: { status: 'failed', failure: 'retryable', error: reason.slice(0, 200), finishedAt: new Date() } });
    if (job.notifyOnRecovery) await this.emails.outlineFailed(job.upload.userId, job.uploadId);
  }
}

export function asObj(v: Prisma.JsonValue | null | undefined): Prisma.JsonObject {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Prisma.JsonObject) : {};
}
