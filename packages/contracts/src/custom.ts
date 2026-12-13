import { z } from 'zod';
import { DetailLevel } from './enums';

/**
 * Custom photo-to-outline (PRD §6, §9 customer uploads; MOD-8..17). Owner: custom-outline-engineer.
 * Spec: docs/design/flows/custom.md. Everything here is behind CUSTOM_OUTLINES_ENABLED.
 */

export const CUSTOM_MAX_BYTES = 25 * 1024 * 1024; // CUS-1
export const CUSTOM_ACCEPTED_MIME = ['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp'] as const;
export const CUSTOM_MAX_VARIANTS = 3; // PRD §6 step 5
/**
 * CUS-2: masters are vectors (DECISIONS "Every outline master is a vector"), so pixels never blur a print; what
 * the photo limits is how much real detail there is to trace. Minimum source pixels per printed inch, on both sides
 * of the crop. A 12 MP phone photo passes every size; a 640 px chat-app copy fits 5x7 at most.
 */
export const CUSTOM_MIN_SOURCE_PPI = 75;

/** MOD-12: the statement the uploader accepts. The version is stored with the upload. */
export const CUSTOM_CONSENT_VERSION = 'custom-consent-2026-12-13';
export const CUSTOM_CONSENT_TEXT =
  'This is my photo, or I have the right to use it, and everyone in it has agreed to me using it.';

/** Crop frame: the 4:5 family (8x10, 16x20; 5x7 and 11x14 print with a thin margin). No square size exists. */
export const CustomOrientation = z.enum(['portrait', 'landscape']);
export type CustomOrientation = z.infer<typeof CustomOrientation>;
export const CUSTOM_FRAME: Record<CustomOrientation, { w: number; h: number }> = { portrait: { w: 4, h: 5 }, landscape: { w: 5, h: 4 } };

/**
 * Refusal codes the customer sees (custom.md §6). `generic` covers anything unclassified AND a suspected CSAM match
 * (MOD-10), so it never singles anything out.
 */
export const CustomRefusalCode = z.enum([
  'too_small',
  'no_subject',
  'blurry',
  'too_dark',
  'screenshot',
  'public_figure',
  'logo_or_character',
  'artwork',
  'policy',
  'generic',
  'rate_limited',
]);
export type CustomRefusalCode = z.infer<typeof CustomRefusalCode>;

/** What the customer sees. `frozen` is never exposed: it reads as `refused` + `generic`. */
export const CustomUploadState = z.enum(['checking', 'in_review', 'ready', 'refused', 'deleted']);
export type CustomUploadState = z.infer<typeof CustomUploadState>;

export const CropRect = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().gt(0).max(1),
  h: z.number().gt(0).max(1),
});
export type CropRect = z.infer<typeof CropRect>;

export const PrintableSize = z.object({ id: z.string(), code: z.string(), label: z.string(), printable: z.boolean() });
export type PrintableSize = z.infer<typeof PrintableSize>;

export const CustomVariantDto = z.object({
  /** `{jobId}:{index}`. */
  id: z.string(),
  index: z.number().int().min(0).max(2),
  letter: z.enum(['A', 'B', 'C']),
  previewUrl: z.string(),
  level: DetailLevel,
  regions: z.number().int(),
  /** Largest size this outline prints at (resolution + smallest-region checks), or null if none. */
  maxSizeId: z.string().nullable(),
  maxSizeCode: z.string().nullable(),
});
export type CustomVariantDto = z.infer<typeof CustomVariantDto>;

export const CustomJobState = z.enum(['queued', 'running', 'ready', 'failed']);
export const CustomJobFailure = z.enum(['retryable', 'service_down', 'policy', 'in_review']);
export const CustomJobDto = z.object({
  id: z.string(),
  status: CustomJobState,
  stage: z.enum(['waiting', 'tracing', 'cleaning', 'checking']).nullable(),
  progress: z.number().int().min(0).max(100),
  detailLevel: DetailLevel,
  orientation: CustomOrientation,
  isRegeneration: z.boolean(),
  /** The crop this run used, so a regeneration after a page refresh keeps it. */
  crop: CropRect,
  variants: z.array(CustomVariantDto),
  /** Versions left out by the second scan of the outline (MOD-11). */
  withheldCount: z.number().int(),
  failure: CustomJobFailure.nullable(),
  createdAt: z.string(),
  durationMs: z.number().int().nullable(),
});
export type CustomJobDto = z.infer<typeof CustomJobDto>;

export const CustomUploadDto = z.object({
  id: z.string(),
  status: CustomUploadState,
  refusalCode: CustomRefusalCode.nullable(),
  /** MOD-13: in review; reply promised by this time (one business day). */
  reviewReplyBy: z.string().nullable(),
  /** EC-OPS-06: the moderation queue is running long. */
  reviewSlow: z.boolean(),
  widthPx: z.number().int().nullable(),
  heightPx: z.number().int().nullable(),
  /** Whole-photo printability (CUS-2). The crop check narrows it. */
  printableSizes: z.array(PrintableSize),
  printableSizeIds: z.array(z.string()),
  faceCount: z.enum(['few', 'many']).nullable(),
  regenerationCap: z.number().int(),
  regenerationsLeft: z.number().int(),
  /** Signed, short-lived, orientation-corrected working copy. Only for the owner of a `ready` upload. */
  workingImageUrl: z.string().nullable(),
  jobs: z.array(CustomJobDto),
  designId: z.string().nullable(),
  /** CUS-8: when the photo will be deleted. */
  deleteAfter: z.string(),
  createdAt: z.string(),
});
export type CustomUploadDto = z.infer<typeof CustomUploadDto>;

export const CustomConfigDto = z.object({
  enabled: z.boolean(),
  maxBytes: z.number().int(),
  acceptedMime: z.array(z.string()),
  consentText: z.string(),
  consentVersion: z.string(),
  regenerationCap: z.number().int(),
  maxVariants: z.number().int(),
  retentionDays: z.number().int(),
});
export type CustomConfigDto = z.infer<typeof CustomConfigDto>;

export const CropCheckRequest = z.object({ rect: CropRect, orientation: CustomOrientation });
export type CropCheckRequest = z.infer<typeof CropCheckRequest>;
export const CropCheckResponse = z.object({ printableSizes: z.array(PrintableSize), printableSizeIds: z.array(z.string()) });
export type CropCheckResponse = z.infer<typeof CropCheckResponse>;

export const StartConversionRequest = z.object({ rect: CropRect, orientation: CustomOrientation, detailLevel: DetailLevel });
export type StartConversionRequest = z.infer<typeof StartConversionRequest>;

export const PickVariantRequest = z.object({ jobId: z.string().min(1).max(40), variant: z.number().int().min(0).max(2) });
export type PickVariantRequest = z.infer<typeof PickVariantRequest>;
export const PickVariantResponse = z.object({ designId: z.string(), href: z.string() });
export type PickVariantResponse = z.infer<typeof PickVariantResponse>;

export const CustomDesignDto = z.object({
  id: z.string(),
  title: z.string(),
  detailLevel: DetailLevel,
  orientation: CustomOrientation,
  previewUrl: z.string().nullable(),
  printableSizeIds: z.array(z.string()),
  uploadId: z.string().nullable(),
  /** CUS-8: null once the photo is gone. */
  photoDeleteAfter: z.string().nullable(),
  photoDeleted: z.boolean(),
  /** EC-CUS-10: an order with this outline is still being made, so the print master is kept. */
  inProduction: z.boolean(),
  createdAt: z.string(),
});
export type CustomDesignDto = z.infer<typeof CustomDesignDto>;

export const RenameCustomDesignRequest = z.object({ title: z.string().trim().min(1).max(60).regex(/^[^<>]*$/) });

export const MyCustomDto = z.object({
  designs: z.array(CustomDesignDto),
  uploads: z.array(z.object({ id: z.string(), status: CustomUploadState, createdAt: z.string(), designId: z.string().nullable() })),
});
export type MyCustomDto = z.infer<typeof MyCustomDto>;

// ── Upload moderation queue (ADM-8, MOD-13, MOD-14) ─────────────────────────────────────────────────────────

export const UploadCaseDto = z.object({
  id: z.string(),
  uploadId: z.string(),
  reason: z.string(),
  status: z.enum(['open', 'in_review', 'decided']),
  /** Classifier scores and reasons. Never the image. */
  signals: z.record(z.unknown()).nullable(),
  createdAt: z.string(),
  ageHours: z.number(),
  /** Past the one-business-day promise (EC-OPS-06). */
  overdue: z.boolean(),
  replyBy: z.string().nullable(),
  /** MOD-10 legal hold: metadata only; no image route exists for it. */
  legalHold: z.boolean(),
  decision: z.string().nullable(),
  decidedAt: z.string().nullable(),
});
export type UploadCaseDto = z.infer<typeof UploadCaseDto>;

/** Query for the upload queue: oldest first, paged by case id cursor; `uploadId` narrows to one upload. */
export const UploadQueueQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
  cursor: z.string().min(1).max(64).optional(),
  uploadId: z.string().min(1).max(64).optional(),
});
export type UploadQueueQuery = z.infer<typeof UploadQueueQuery>;

export const UploadQueueDto = z.object({
  cases: z.array(UploadCaseDto),
  /** Counts cover every undecided case, not just this page. */
  openCount: z.number().int(),
  overdueCount: z.number().int(),
  oldestOpenHours: z.number().nullable(),
  /** Undecided cases matching the query (all pages). */
  total: z.number().int(),
  /** Pass as `cursor` for the next page; null on the last page. */
  nextCursor: z.string().nullable(),
});
export type UploadQueueDto = z.infer<typeof UploadQueueDto>;

export const UploadCaseDecisionRequest = z.object({
  /** approve -> customer can continue; reject -> refused with `refusalCode`; escalate -> suspected CSAM, MOD-10 path. */
  decision: z.enum(['approve', 'reject', 'escalate']),
  refusalCode: CustomRefusalCode.exclude(['generic', 'rate_limited', 'too_small']).optional(),
  note: z.string().max(1000).optional(),
});
export type UploadCaseDecisionRequest = z.infer<typeof UploadCaseDecisionRequest>;

export const UploadImageUrlDto = z.object({ url: z.string(), expiresAt: z.string() });
export type UploadImageUrlDto = z.infer<typeof UploadImageUrlDto>;

export const CUSTOM_ROUTES = {
  config: '/api/custom/config',
  uploads: '/api/custom/uploads',
  upload: (id: string) => `/api/custom/uploads/${id}`,
  cropCheck: (id: string) => `/api/custom/uploads/${id}/crop-check`,
  conversions: (id: string) => `/api/custom/uploads/${id}/conversions`,
  retry: (id: string, jobId: string) => `/api/custom/uploads/${id}/conversions/${jobId}/retry`,
  pick: (id: string) => `/api/custom/uploads/${id}/pick`,
  mine: '/api/custom/mine',
  design: (id: string) => `/api/custom/designs/${id}`,
  designDetail: (id: string) => `/api/custom/designs/${id}/detail`,
  adminQueue: '/api/admin/moderation/uploads',
  adminCase: (caseId: string) => `/api/admin/moderation/uploads/${caseId}`,
  adminImage: (caseId: string) => `/api/admin/moderation/uploads/${caseId}/image-url`,
  adminDecision: (caseId: string) => `/api/admin/moderation/uploads/${caseId}/decision`,
} as const;

/** Web routes (custom.md §1). The private design page hands off to the commerce configurator slot. */
export const CUSTOM_WEB = {
  guide: '/custom',
  start: '/custom/new',
  upload: (id: string) => `/custom/uploads/${id}`,
  myDesigns: '/account/designs',
  design: (id: string) => `/account/designs/${id}`,
} as const;
