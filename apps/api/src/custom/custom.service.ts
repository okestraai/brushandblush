import { createHash } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma, type ConversionJob, type Upload } from '@prisma/client';
import {
  CUSTOM_ACCEPTED_MIME,
  CUSTOM_CONSENT_TEXT,
  CUSTOM_CONSENT_VERSION,
  CUSTOM_FRAME,
  CUSTOM_MAX_BYTES,
  CUSTOM_MAX_VARIANTS,
  CUSTOM_WEB,
  type CropCheckResponse,
  type CropRect,
  type CustomConfigDto,
  type CustomDesignDto,
  type CustomJobDto,
  type CustomOrientation,
  type CustomRefusalCode,
  type CustomUploadDto,
  type CustomUploadState,
  type DesignDetail,
  type DetailLevel,
  type MyCustomDto,
  type PickVariantResponse,
  type PrintableSize,
  type StartConversionRequest,
} from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { ApiException } from '../common/api-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import { ImageSafetyService } from '../moderation/image-safety.service';
import { LegalHoldService } from '../moderation/legal-hold.service';
import { CustomLimitsService } from './custom-limits.service';
import { CustomPipelineService, type StoredVariant } from './custom-pipeline.service';
import { CustomQueueService } from './custom-queue.service';
import { keys, newUploadId, orientSize, printableFor, sniffImage, uploadBlobKeys, wholePhotoOrientation, type SizeRow } from './custom.util';

export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
  originalname?: string;
  mimetype?: string;
}

export interface Viewer {
  userId: string;
  ip: string;
}

/** Same 404 whether the thing never existed or belongs to someone else (QA C-01..C-03). */
const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'not_found', "We can't find that");
const LETTERS = ['A', 'B', 'C'] as const;
const ORDER_ACTIVE = ['paid', 'in_production', 'shipped', 'on_hold'] as const;

@Injectable()
export class CustomService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    private readonly safety: ImageSafetyService,
    private readonly legal: LegalHoldService,
    private readonly limits: CustomLimitsService,
    private readonly pipeline: CustomPipelineService,
    private readonly queue: CustomQueueService,
  ) {}

  // ── switch + session ────────────────────────────────────────────────────────

  /** QA C-10 / M1-F07: off unless the switch is on AND (outside production, or real safety vendors are wired). */
  async enabled(): Promise<boolean> {
    // SettingsService enforces M1-F07 on read: off in production while either safety vendor is a mock.
    return this.settings.customOutlinesAvailable();
  }

  async assertEnabled(): Promise<void> {
    if (!(await this.enabled())) throw new ApiException(HttpStatus.NOT_FOUND, 'feature_off', "Custom outlines aren't available yet");
  }

  /** QA M2-F05: the access JWT is not enough; a frozen or deleted account stops here at once. */
  async assertActive(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { disabledAt: true, deletedAt: true } });
    if (!user || user.disabledAt || user.deletedAt) throw new ApiException(HttpStatus.UNAUTHORIZED, 'unauthenticated', 'Something went wrong. Please sign in again.');
  }

  async config(): Promise<CustomConfigDto> {
    return {
      enabled: await this.enabled(),
      maxBytes: CUSTOM_MAX_BYTES,
      acceptedMime: [...CUSTOM_ACCEPTED_MIME],
      consentText: CUSTOM_CONSENT_TEXT,
      consentVersion: CUSTOM_CONSENT_VERSION,
      regenerationCap: await this.settings.get('CONVERSION_REGENERATIONS_PER_UPLOAD'),
      maxVariants: CUSTOM_MAX_VARIANTS,
      retentionDays: await this.settings.get('UPLOAD_RETENTION_DAYS'),
    };
  }

  // ── intake (CUS-1, NFR-7, MOD-9, MOD-12) ────────────────────────────────────

  async intake(viewer: Viewer, file: UploadedPhoto | undefined, consent: unknown, consentVersion: unknown): Promise<CustomUploadDto> {
    await this.limits.assertUploadAllowed(viewer.userId, viewer.ip);
    if (!file || !file.buffer?.length) throw new ApiException(HttpStatus.BAD_REQUEST, 'file_required', 'Choose a photo to upload');
    if (consent !== 'true' && consent !== true) throw new ApiException(HttpStatus.BAD_REQUEST, 'consent_required', 'Tick the box to confirm you can use this photo.');
    if (consentVersion !== CUSTOM_CONSENT_VERSION) throw new ApiException(HttpStatus.BAD_REQUEST, 'consent_outdated', 'Please read and accept the current statement.');
    if (file.buffer.length > CUSTOM_MAX_BYTES) throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, 'too_large', 'The limit is 25 MB.');
    const mime = sniffImage(file.buffer);
    if (!mime) throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'unsupported_type', "That file type won't work. Choose a JPEG, PNG, HEIC or WebP photo.");

    const id = newUploadId();
    const now = new Date();
    const retentionDays = await this.settings.get('UPLOAD_RETENTION_DAYS');
    // Store first: if it matches, the original bytes ARE the evidence (MOD-10).
    await this.storage.put({ container: 'uploads', key: keys.original(id), body: file.buffer, contentType: mime });
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    // MOD-9 before anything else touches the image.
    const hash = await this.safety.hashOnly(file.buffer);
    await this.prisma.upload.create({
      data: {
        id,
        userId: viewer.userId,
        storageKey: keys.original(id),
        contentType: mime,
        byteSize: file.buffer.length,
        sha256,
        perceptualHash: hash.perceptualHash ?? null,
        status: hash.matched ? 'received' : 'scanning',
        consentAcceptedAt: now,
        consentVersion: CUSTOM_CONSENT_VERSION,
        consentIp: viewer.ip,
        deleteAfter: new Date(now.getTime() + retentionDays * 86_400_000),
        scanResults: { intakeHash: { provider: hash.provider, matched: hash.matched, at: now.toISOString() } },
      },
    });
    if (hash.matched) {
      await this.legal.freeze({ uploadId: id, source: 'hash_match', matchRef: hash.matchRef, ip: viewer.ip });
    } else {
      await this.queue.enqueueScan(id, { container: 'uploads', sourceKey: keys.original(id), outputKey: keys.normalised(id) });
    }
    // Identical answer either way: a match must not be distinguishable from a normal "checking" upload.
    return this.checkingDto(id, now, retentionDays);
  }

  private async checkingDto(id: string, createdAt: Date, retentionDays: number): Promise<CustomUploadDto> {
    const cap = await this.settings.get('CONVERSION_REGENERATIONS_PER_UPLOAD');
    return {
      id,
      status: 'checking',
      refusalCode: null,
      reviewReplyBy: null,
      reviewSlow: false,
      widthPx: null,
      heightPx: null,
      printableSizes: [],
      printableSizeIds: [],
      faceCount: null,
      regenerationCap: cap,
      regenerationsLeft: cap,
      workingImageUrl: null,
      jobs: [],
      designId: null,
      deleteAfter: new Date(createdAt.getTime() + retentionDays * 86_400_000).toISOString(),
      createdAt: createdAt.toISOString(),
    };
  }

  // ── reads ──────────────────────────────────────────────────────────────────

  private async ownUpload(userId: string, id: string): Promise<Upload & { conversionJobs: ConversionJob[] }> {
    if (!/^[a-z0-9]{8,40}$/i.test(id)) throw notFound();
    const upload = await this.prisma.upload.findFirst({ where: { id, userId }, include: { conversionJobs: { orderBy: { createdAt: 'asc' } } } });
    if (!upload) throw notFound();
    return upload;
  }

  private stateOf(u: Upload): { status: CustomUploadState; refusalCode: CustomRefusalCode | null } {
    switch (u.status) {
      case 'received':
      case 'scanning':
        return { status: 'checking', refusalCode: null };
      case 'in_review':
        return { status: 'in_review', refusalCode: null };
      case 'accepted':
        return { status: 'ready', refusalCode: null };
      case 'deleted':
        return { status: 'deleted', refusalCode: null };
      case 'frozen':
        return { status: 'refused', refusalCode: 'generic' }; // MOD-10: never anything more specific
      default:
        return { status: 'refused', refusalCode: (u.refusalReason as CustomRefusalCode) ?? 'generic' };
    }
  }

  private async signed(key: string): Promise<string> {
    const ttl = await this.settings.get('SIGNED_PREVIEW_TTL_SECONDS');
    return this.storage.signedUrl('uploads', key, { ttlSeconds: ttl });
  }

  private sizeDtos(rows: Array<SizeRow & { printable: boolean }>): PrintableSize[] {
    return rows.map((s) => ({ id: s.id, code: s.code, label: s.label, printable: s.printable }));
  }

  async getUpload(userId: string, id: string): Promise<CustomUploadDto> {
    const u = await this.ownUpload(userId, id);
    return this.toDto(u);
  }

  private async reviewSlow(): Promise<boolean> {
    return (await this.prisma.upload.count({ where: { status: 'in_review', reviewReplyBy: { lt: new Date() } } })) > 0;
  }

  async toDto(u: Upload & { conversionJobs: ConversionJob[] }): Promise<CustomUploadDto> {
    const { status, refusalCode } = this.stateOf(u);
    const cap = await this.settings.get('CONVERSION_REGENERATIONS_PER_UPLOAD');
    const ready = status === 'ready';
    const sizes = await this.pipeline.sizes();
    const whole = ready && u.widthPx && u.heightPx ? printableFor(u.widthPx, u.heightPx, { x: 0, y: 0, w: 1, h: 1 }, wholePhotoOrientation(u.widthPx, u.heightPx), sizes) : [];
    const faces = ready ? Number((u.quality as { faces?: number } | null)?.faces ?? 0) : null;
    const design = ready || status === 'deleted' ? await this.prisma.design.findFirst({ where: { isCustom: true, ownerUserId: u.userId, sourceJob: { uploadId: u.id }, status: { not: 'retired' } }, select: { id: true } }) : null;
    return {
      id: u.id,
      status,
      refusalCode,
      reviewReplyBy: status === 'in_review' && u.reviewReplyBy ? u.reviewReplyBy.toISOString() : null,
      reviewSlow: status === 'in_review' ? await this.reviewSlow() : false,
      widthPx: ready ? u.widthPx : null,
      heightPx: ready ? u.heightPx : null,
      printableSizes: this.sizeDtos(whole),
      printableSizeIds: whole.filter((s) => s.printable).map((s) => s.id),
      faceCount: faces === null ? null : faces >= 6 || u.warnings.includes('many_faces') ? 'many' : 'few',
      regenerationCap: cap,
      regenerationsLeft: Math.max(0, cap - u.regenerationsUsed),
      // Shown back only once both scans passed (custom.md §5); never for in-review, refused or frozen uploads.
      workingImageUrl: ready && u.normalizedKey ? await this.signed(u.normalizedKey) : null,
      jobs: ready ? await Promise.all(u.conversionJobs.map((j) => this.jobDto(u, j, sizes))) : [],
      designId: design?.id ?? null,
      deleteAfter: u.deleteAfter.toISOString(),
      createdAt: u.createdAt.toISOString(),
    };
  }

  private async jobDto(u: Upload, j: ConversionJob, sizes: SizeRow[]): Promise<CustomJobDto> {
    const orientation = (j.orientation === 'landscape' ? 'landscape' : 'portrait') as CustomOrientation;
    const crop = (j.crop ?? { x: 0, y: 0, w: 1, h: 1 }) as CropRect;
    const resOk = new Set(printableFor(u.widthPx ?? 0, u.heightPx ?? 0, crop, orientation, sizes).filter((s) => s.printable).map((s) => s.code));
    const variants: CustomJobDto['variants'] = [];
    if (j.status === 'succeeded') {
      for (const v of ((j.variants ?? []) as unknown as StoredVariant[]).filter((x) => x.kept)) {
        const fit = sizes.filter((s) => resOk.has(s.code) && v.colourableSizes.includes(s.code));
        const max = fit[fit.length - 1] ?? null;
        variants.push({
          id: `${j.id}:${v.index}`,
          index: v.index,
          letter: LETTERS[v.index] ?? 'A',
          previewUrl: await this.signed(v.previewKey),
          level: j.detailLevel as DetailLevel,
          regions: v.regions,
          maxSizeId: max?.id ?? null,
          maxSizeCode: max?.code ?? null,
        });
      }
    }
    let progress = j.status === 'succeeded' || j.status === 'failed' ? 100 : 0;
    let stage: CustomJobDto['stage'] = null;
    if (j.status === 'queued' || j.status === 'running') {
      const p = await this.queue.progress(j.id, j.attempts);
      progress = p?.progress ?? 0;
      stage = progress <= 0 ? 'waiting' : progress < 60 ? 'tracing' : progress < 90 ? 'cleaning' : 'checking';
    }
    const waitingOnService = (j.status === 'queued' || j.status === 'running') && j.notifyOnRecovery;
    return {
      id: j.id,
      status: j.status === 'succeeded' ? 'ready' : j.status === 'failed' ? 'failed' : progress > 0 ? 'running' : 'queued',
      stage,
      progress: Math.max(0, Math.min(100, Math.round(progress))),
      detailLevel: j.detailLevel as DetailLevel,
      orientation,
      isRegeneration: j.isRegeneration,
      crop,
      variants,
      withheldCount: j.withheldCount,
      failure: waitingOnService ? 'service_down' : j.status === 'failed' ? ((j.failure as CustomJobDto['failure']) ?? 'retryable') : null,
      createdAt: j.createdAt.toISOString(),
      durationMs: j.durationMs,
    };
  }

  // ── crop, convert, regenerate, retry (CUS-2, CUS-5, CUS-6) ───────────────────

  private async readyUpload(userId: string, id: string) {
    const u = await this.ownUpload(userId, id);
    if (u.status !== 'accepted' || !u.normalizedKey || !u.widthPx || !u.heightPx) throw new ApiException(HttpStatus.CONFLICT, 'not_ready', "This photo isn't ready for that yet");
    return u;
  }

  async cropCheck(userId: string, id: string, rect: CropRect, orientation: CustomOrientation): Promise<CropCheckResponse> {
    const u = await this.readyUpload(userId, id);
    const rows = printableFor(u.widthPx!, u.heightPx!, rect, orientation, await this.pipeline.sizes());
    return { printableSizes: this.sizeDtos(rows), printableSizeIds: rows.filter((s) => s.printable).map((s) => s.id) };
  }

  async startConversion(userId: string, id: string, req: StartConversionRequest): Promise<CustomUploadDto> {
    const u = await this.readyUpload(userId, id);
    if (u.conversionJobs.some((j) => j.status === 'queued' || j.status === 'running')) throw new ApiException(HttpStatus.CONFLICT, 'in_progress', "We're already drawing this one");
    const sizes = await this.pipeline.sizes();
    const printable = printableFor(u.widthPx!, u.heightPx!, req.rect, req.orientation, sizes).filter((s) => s.printable);
    if (!printable.length) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'too_small', 'This crop is too small to print. Zoom out a little.');
    await this.limits.assertConversionAllowed(userId);
    const isRegeneration = u.conversionJobs.some((j) => j.status === 'succeeded');
    const cap = await this.settings.get('CONVERSION_REGENERATIONS_PER_UPLOAD');
    // Conditional increment closes the double-tap race on the last try.
    if (isRegeneration) {
      const { count } = await this.prisma.upload.updateMany({ where: { id: u.id, status: 'accepted', regenerationsUsed: { lt: cap } }, data: { regenerationsUsed: { increment: 1 } } });
      if (count === 0) throw new ApiException(HttpStatus.CONFLICT, 'regeneration_cap', `You've used all ${cap} tries for this photo.`);
    }
    const seed = isRegeneration ? u.regenerationsUsed + 1 : 0;
    const job = await this.prisma.conversionJob.create({
      data: { uploadId: u.id, detailLevel: req.detailLevel, orientation: req.orientation, crop: req.rect, seed, isRegeneration, startedAt: new Date() },
    });
    await this.enqueue(u, job, sizes);
    return this.getUpload(userId, id);
  }

  private async enqueue(u: Upload, job: ConversionJob, sizes: SizeRow[]): Promise<void> {
    const orientation = (job.orientation === 'landscape' ? 'landscape' : 'portrait') as CustomOrientation;
    await this.queue.enqueueConvert(u.id, job.id, job.attempts, {
      container: 'uploads',
      sourceKey: u.normalizedKey,
      outputPrefix: keys.jobPrefix(u.id, job.id),
      crop: job.crop,
      aspect: CUSTOM_FRAME[orientation],
      detailLevel: job.detailLevel,
      variants: CUSTOM_MAX_VARIANTS,
      seed: job.seed,
      sizes: sizes.map((s) => {
        const o = orientSize(s, orientation);
        return { code: s.code, widthIn: o.w, heightIn: o.h };
      }),
    });
  }

  /** CUS-6 retry after a failure: same settings, does not use a regeneration. */
  async retry(userId: string, id: string, jobId: string): Promise<CustomUploadDto> {
    const u = await this.readyUpload(userId, id);
    const job = u.conversionJobs.find((j) => j.id === jobId);
    if (!job) throw notFound();
    if (job.status !== 'failed' || job.failure !== 'retryable') throw new ApiException(HttpStatus.CONFLICT, 'not_retryable', 'This one can’t be retried');
    if (u.conversionJobs.some((j) => j.status === 'queued' || j.status === 'running')) throw new ApiException(HttpStatus.CONFLICT, 'in_progress', "We're already drawing this one");
    await this.limits.assertConversionAllowed(userId);
    const updated = await this.prisma.conversionJob.update({ where: { id: job.id }, data: { status: 'queued', failure: null, error: null, attempts: { increment: 1 }, startedAt: new Date(), finishedAt: null } });
    await this.enqueue(u, updated, await this.pipeline.sizes());
    return this.getUpload(userId, id);
  }

  // ── pick -> private design (CUS-7) ───────────────────────────────────────────

  async pick(userId: string, id: string, jobId: string, variant: number): Promise<PickVariantResponse> {
    const u = await this.readyUpload(userId, id);
    const job = u.conversionJobs.find((j) => j.id === jobId && j.status === 'succeeded');
    const v = ((job?.variants ?? []) as unknown as StoredVariant[]).find((x) => x.index === variant && x.kept);
    if (!job || !v) throw notFound();
    const existing = await this.prisma.design.findFirst({ where: { sourceJobId: job.id } });
    if (existing) return { designId: existing.id, href: CUSTOM_WEB.design(existing.id) };

    const sizes = await this.pipeline.sizes();
    const orientation = (job.orientation === 'landscape' ? 'landscape' : 'portrait') as CustomOrientation;
    const resOk = new Set(printableFor(u.widthPx!, u.heightPx!, (job.crop ?? { x: 0, y: 0, w: 1, h: 1 }) as CropRect, orientation, sizes).filter((s) => s.printable).map((s) => s.code));
    const sizeIds = sizes.filter((s) => resOk.has(s.code) && v.colourableSizes.includes(s.code)).map((s) => s.id);
    if (!sizeIds.length) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'too_small', 'This version is too small to print at any size');
    const mediums = await this.prisma.medium.findMany({ where: { active: true }, select: { id: true } });
    const date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const designId = `c${newUploadId().slice(1)}`;
    // The master is the SVG (DECISIONS: every outline master is a vector); copy it out of the photo's prefix so it
    // outlives the photo's deletion (CUS-8) while an order needs it (EC-CUS-10).
    const [svg, preview] = await Promise.all([this.storage.get('uploads', v.svgKey), this.storage.get('uploads', v.previewKey)]);
    await this.storage.put({ container: 'masters', key: keys.designMaster(designId), body: svg, contentType: 'image/svg+xml' });
    await this.storage.put({ container: 'masters', key: keys.designPreview(designId), body: preview, contentType: 'image/png' });
    try {
      await this.prisma.design.create({
        data: {
          id: designId,
          slug: `custom-${designId}`,
          title: `Your outline · ${date}`,
          audience: 'couples',
          rating: 'general',
          detailLevel: job.detailLevel,
          orientation,
          isCustom: true,
          ownerUserId: userId,
          sourceJobId: job.id,
          status: 'approved',
          assets: {
            create: [
              { kind: 'master', container: 'masters', storageKey: keys.designMaster(designId), contentType: 'image/svg+xml' },
              { kind: 'preview', container: 'masters', storageKey: keys.designPreview(designId), contentType: 'image/png' },
            ],
          },
          sizes: { create: sizeIds.map((sizeId) => ({ sizeId })) },
          mediums: { create: mediums.map((m) => ({ mediumId: m.id })) },
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.prisma.design.findFirst({ where: { sourceJobId: job.id } });
        if (again) return { designId: again.id, href: CUSTOM_WEB.design(again.id) };
      }
      throw e;
    }
    return { designId, href: CUSTOM_WEB.design(designId) };
  }

  // ── private designs (CUS-7, ACC-2) ──────────────────────────────────────────

  private async ownDesign(userId: string, id: string) {
    if (!/^[a-z0-9]{8,40}$/i.test(id)) throw notFound();
    const d = await this.prisma.design.findFirst({
      where: { id, isCustom: true, ownerUserId: userId, status: { not: 'retired' } },
      include: { sizes: true, mediums: true, assets: true, sourceJob: { include: { upload: true } } },
    });
    if (!d) throw notFound();
    return d;
  }

  private async designDto(d: Awaited<ReturnType<CustomService['ownDesign']>>): Promise<CustomDesignDto> {
    const preview = d.assets.find((a) => a.kind === 'preview');
    const upload = d.sourceJob?.upload ?? null;
    const photoDeleted = !upload || upload.status === 'deleted';
    const active = await this.prisma.orderItem.count({ where: { designId: d.id, order: { status: { in: [...ORDER_ACTIVE] } } } });
    const ttl = await this.settings.get('SIGNED_PREVIEW_TTL_SECONDS');
    return {
      id: d.id,
      title: d.title,
      detailLevel: d.detailLevel,
      orientation: d.orientation === 'landscape' ? 'landscape' : 'portrait',
      previewUrl: preview ? await this.storage.signedUrl('masters', preview.storageKey, { ttlSeconds: ttl }) : null,
      printableSizeIds: d.sizes.map((s) => s.sizeId),
      uploadId: upload?.id ?? null,
      photoDeleteAfter: photoDeleted ? null : upload.deleteAfter.toISOString(),
      photoDeleted,
      inProduction: active > 0,
      createdAt: d.createdAt.toISOString(),
    };
  }

  async getDesign(userId: string, id: string): Promise<CustomDesignDto> {
    return this.designDto(await this.ownDesign(userId, id));
  }

  /** DesignDetail for the commerce configurator slot (catalog's design page shape). */
  async getDesignDetail(userId: string, id: string): Promise<DesignDetail> {
    const d = await this.ownDesign(userId, id);
    const dto = await this.designDto(d);
    const [sizes, mediums] = await Promise.all([
      this.prisma.sizeOption.findMany({ where: { id: { in: d.sizes.map((s) => s.sizeId) }, kitsOnly: false }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.medium.findMany({ where: { id: { in: d.mediums.map((m) => m.mediumId) } }, orderBy: { sortOrder: 'asc' } }),
    ]);
    return {
      id: d.id,
      slug: d.slug,
      storefront: 'main',
      title: d.title,
      collectionSlug: 'custom',
      categorySlug: 'custom',
      audience: d.audience,
      rating: d.rating,
      detailLevel: d.detailLevel,
      orientation: d.orientation,
      pairing: d.pairing,
      ageBand: null,
      fromPriceCents: sizes.length ? Math.min(...sizes.map((s) => s.downloadPriceCents)) : 0,
      previewUrl: dto.previewUrl,
      isNew: false,
      description: '',
      tags: [],
      status: d.status,
      sizeIds: sizes.map((s) => s.id),
      recommendedMediumIds: mediums.map((m) => m.id),
      colouredExampleUrl: null,
      collectionName: 'Custom',
      categoryName: 'Your photo',
      representation: [],
      sizes: sizes.map((s) => ({ id: s.id, code: s.code, label: s.label, widthIn: Number(s.widthIn), heightIn: Number(s.heightIn), aspectRatio: s.aspectRatio, basePriceCents: s.basePriceCents, downloadPriceCents: s.downloadPriceCents, isDefault: s.isDefault })),
      recommendedMediums: mediums.map((m) => ({ id: m.id, code: m.code, name: m.name, surface: m.surface, inkProfile: m.inkProfile, kidsSafe: m.kidsSafe, surchargeCents: m.surchargeCents })),
      reviewSummary: { average: null, count: 0 },
    };
  }

  async renameDesign(userId: string, id: string, title: string): Promise<CustomDesignDto> {
    const d = await this.ownDesign(userId, id);
    await this.prisma.design.update({ where: { id: d.id }, data: { title } });
    return this.getDesign(userId, id);
  }

  async mine(userId: string): Promise<MyCustomDto> {
    const designs = await this.prisma.design.findMany({
      where: { isCustom: true, ownerUserId: userId, status: { not: 'retired' } },
      include: { sizes: true, mediums: true, assets: true, sourceJob: { include: { upload: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const uploads = await this.prisma.upload.findMany({ where: { userId, status: { not: 'deleted' } }, orderBy: { createdAt: 'desc' }, take: 50 });
    const picked = new Set(designs.map((d) => d.sourceJob?.uploadId).filter(Boolean));
    return {
      designs: await Promise.all(designs.map((d) => this.designDto(d))),
      uploads: uploads.filter((u) => !picked.has(u.id)).map((u) => ({ id: u.id, status: this.stateOf(u).status, createdAt: u.createdAt.toISOString(), designId: null })),
    };
  }

  // ── deletion (CUS-8 "customers can delete sooner", ACC-4, EC-CUS-10) ────────

  async deletePhoto(userId: string, id: string): Promise<CustomUploadDto> {
    const u = await this.ownUpload(userId, id);
    if (u.status === 'frozen') return this.toDto(u); // legal hold: nothing is deleted, nothing is said (MOD-10)
    if (u.status !== 'deleted') {
      await this.prisma.upload.update({ where: { id: u.id }, data: { deletionRequestedAt: new Date() } });
      await this.purge(u.id, { actorId: userId, reason: 'customer_request' });
    }
    return this.getUpload(userId, id);
  }

  /**
   * Delete the photo and every derived blob under its prefix: original, working copy, clearance marker and all
   * unpicked variants. A picked outline's master (copied to `masters`) stays with its design (CUS-11, EC-CUS-10).
   * Never touches a frozen upload: the query excludes it and the DB triggers would refuse anyway.
   */
  async purge(uploadId: string, why: { actorId: string | null; reason: 'customer_request' | 'retention' }): Promise<boolean> {
    const u = await this.prisma.upload.findUnique({ where: { id: uploadId }, include: { conversionJobs: true } });
    if (!u || u.status === 'frozen' || u.status === 'deleted') return false;
    const blobs = uploadBlobKeys(u.id, u.conversionJobs.map((j) => j.id), CUSTOM_MAX_VARIANTS);
    for (const key of blobs) await this.storage.delete('uploads', key).catch(() => undefined);
    const { count } = await this.prisma.upload.updateMany({ where: { id: u.id, status: { notIn: ['frozen', 'deleted'] } }, data: { status: 'deleted', deletedAt: new Date() } });
    await this.prisma.conversionJob.updateMany({ where: { uploadId: u.id, status: { in: ['queued', 'running'] } }, data: { status: 'failed', failure: 'policy' } });
    if (count) await this.audit.record({ actorId: why.actorId, action: `upload.delete.${why.reason}`, subjectType: 'upload', subjectId: u.id, before: { status: u.status } });
    return count > 0;
  }
}
