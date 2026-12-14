import { z } from 'zod';
import { AgeBand, DesignRating, DesignStatus, DetailLevel, Orientation, Pairing, PromoType, type StaffRole, type UserRole } from './enums';
import type { SettingKey } from './settings';

/**
 * Admin console contract (M6, admin-pipeline-engineer). The API (`apps/api/src/admin`) and the admin SPA
 * (`apps/admin`) both build on this file. Routes live under `/api/admin`.
 */

// ── ADM-1 role-scoped areas: one table drives both the API guards and the console navigation ──
export const ADMIN_AREAS = {
  review: { label: 'Review queue', roles: ['reviewer', 'content_manager'] },
  catalog: { label: 'Catalog', roles: ['content_manager', 'reviewer'] },
  pipeline: { label: 'Pipeline runs', roles: ['content_manager'] },
  prices: { label: 'Prices and promo codes', roles: ['content_manager'] },
  orders: { label: 'Orders', roles: ['support'] },
  /** G-36 (owner decision): only moderators may read custom photos and designs. Not even the owner. */
  uploads: { label: 'Upload moderation', roles: ['moderator'], ownerExcluded: true },
  /**
   * CAT-10 customer review moderation (photos hidden behind a logged reveal). Roles match the live endpoints
   * (`GET /api/reviews/moderation`, `POST /api/reviews/:id/decision`: moderator, reviewer); only moderators see photos (MOD-14).
   */
  reviews: { label: 'Customer reviews', roles: ['moderator', 'reviewer'] },
  settings: { label: 'Settings', roles: [] },
  audit: { label: 'Audit log', roles: [] },
} as const satisfies Record<string, { label: string; roles: readonly StaffRole[]; ownerExcluded?: boolean }>;
export type AdminArea = keyof typeof ADMIN_AREAS;
export const ADMIN_AREA_KEYS = Object.keys(ADMIN_AREAS) as AdminArea[];

/** The owner sees every area except owner-excluded ones (uploads, G-36); other staff see the areas that list their role. Customers see none. */
export function canUseArea(role: UserRole, area: AdminArea): boolean {
  const def: { roles: readonly string[]; ownerExcluded?: boolean } = ADMIN_AREAS[area];
  if (role === 'owner') return !def.ownerExcluded;
  return def.roles.includes(role);
}
export function areasForRole(role: UserRole): AdminArea[] {
  return ADMIN_AREA_KEYS.filter((a) => canUseArea(role, a));
}

/** SEED-7: the sample check is zero rejects in the sample (owner, 2026-12-13); any reject or send-back turns bulk off for the batch. */
export const BULK_SAMPLE_MAX_REJECTS = 0;

// ── Review (MOD-1, MOD-3, MOD-6, SEED-7, G-15) ─────────────────────────────────
export const DESIGN_REVIEW_DECISIONS = ['approve', 'reject', 'send_back'] as const;
export const DesignReviewDecision = z.enum(DESIGN_REVIEW_DECISIONS);
export type DesignReviewDecision = z.infer<typeof DesignReviewDecision>;
/** Kids designs need a `first` and a `second` approval from two different reviewers (MOD-6). */
export const DESIGN_REVIEW_STAGES = ['first', 'second'] as const;
export const DesignReviewStage = z.enum(DESIGN_REVIEW_STAGES);
export type DesignReviewStage = z.infer<typeof DesignReviewStage>;

export const ReviewDecisionBody = z.object({
  decision: DesignReviewDecision,
  /** MOD-3: the reviewer confirms or changes the proposed rating. Omitted = confirms the current one. */
  rating: DesignRating.optional(),
  tags: z.array(z.string().min(1).max(40)).max(30).optional(),
  note: z.string().max(1000).optional(),
});
export type ReviewDecisionBody = z.infer<typeof ReviewDecisionBody>;

export const ReviewQueueQuery = z.object({
  collection: z.string().max(60).optional(),
  categoryId: z.string().max(40).optional(),
  /** `needs_second` = kids designs with one approval waiting for a different reviewer. */
  stage: z.enum(['all', 'needs_first', 'needs_second']).default('all'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(48),
});
export type ReviewQueueQuery = z.infer<typeof ReviewQueueQuery>;

export const BulkSampleBody = z.object({
  collection: z.string().max(60).optional(),
  categoryId: z.string().max(40).optional(),
  sampleSize: z.number().int().min(1).max(100).optional(),
});
export type BulkSampleBody = z.infer<typeof BulkSampleBody>;
export const BulkApproveBody = z.object({ token: z.string().min(10).max(100) });
export type BulkApproveBody = z.infer<typeof BulkApproveBody>;
export const BulkRejectBody = z.object({ ids: z.array(z.string().max(40)).min(1).max(500), note: z.string().max(1000).optional() });
export type BulkRejectBody = z.infer<typeof BulkRejectBody>;

export interface ReviewQueueItem {
  id: string;
  slug: string;
  title: string;
  collection: string;
  category: string;
  rating: DesignRating;
  audience: 'couples' | 'kids';
  detailLevel: DetailLevel;
  orientation: Orientation;
  pairing: Pairing;
  ageBand: AgeBand | null;
  tags: string[];
  previewUrl: string | null;
  masterUrl: string | null;
  colouredUrl: string | null;
  checks: Record<string, unknown> | null;
  checksPassed: boolean;
  proposedRating: DesignRating | null;
  prompt: string | null;
  approvals: Array<{ reviewerId: string | null; reviewerEmail: string | null; stage: DesignReviewStage; bulk: boolean; at: string }>;
  needsSecondReview: boolean;
}
export interface BulkSampleResponse {
  token: string;
  total: number;
  sample: ReviewQueueItem[];
}
export interface BulkApproveResponse {
  approved: number;
  firstApprovals: number;
  skipped: number;
}

// ── Catalog management (ADM-4, ADM-5) ──────────────────────────────────────────
export const AdminDesignQuery = z.object({
  q: z.string().max(100).optional(),
  status: DesignStatus.optional(),
  collection: z.string().max(60).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type AdminDesignQuery = z.infer<typeof AdminDesignQuery>;

export const DesignUpdateBody = z
  .object({
    title: z.string().min(2).max(120),
    description: z.string().max(2000),
    tags: z.array(z.string().min(1).max(40)).max(30),
    representation: z.array(z.string().min(1).max(40)).max(10),
    detailLevel: DetailLevel,
    pairing: Pairing,
    ageBand: AgeBand.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type DesignUpdateBody = z.infer<typeof DesignUpdateBody>;

/** ADM-4 / MOD-3 / EC-GEN-06: one-step rating change, logged, purges cached previews. */
export const RatingChangeBody = z.object({
  rating: DesignRating,
  /** Needed when the new rating belongs in another collection (kids <-> couples). */
  categoryId: z.string().max(40).optional(),
  ageBand: AgeBand.nullable().optional(),
  reason: z.string().min(3).max(500),
});
export type RatingChangeBody = z.infer<typeof RatingChangeBody>;
export const ScheduleBody = z.object({ publishAt: z.string().datetime() });
export const ReasonBody = z.object({ reason: z.string().min(3).max(500) });

export interface AdminDesignRow {
  id: string;
  slug: string;
  title: string;
  status: DesignStatus;
  rating: DesignRating;
  collection: string | null;
  category: string | null;
  detailLevel: DetailLevel;
  pairing: Pairing;
  ageBand: AgeBand | null;
  tags: string[];
  scheduledAt: string | null;
  publishedAt: string | null;
  retiredAt: string | null;
  previewUrl: string | null;
}

// ── Prices (ADM-6). Integer cents everywhere ───────────────────────────────────
const cents = z.number().int().min(0).max(10_000_000);
export const SizePriceBody = z.object({ basePriceCents: cents, downloadPriceCents: cents });
export const MediumPriceBody = z.object({ surchargeCents: cents });
export const SupplyPriceBody = z.object({ priceCents: cents });
export const PromoCodeBody = z
  .object({
    code: z.string().regex(/^[A-Z0-9_-]{3,40}$/, 'Upper-case letters, digits, - and _'),
    type: PromoType,
    value: z.number().int().min(0).max(10_000_000),
    minimumCents: cents.default(0),
    expiresAt: z.string().datetime().nullable().default(null),
    maxUses: z.number().int().min(1).max(10_000_000).nullable().default(null),
    singleUsePerCustomer: z.boolean().default(false),
    excludedCollectionIds: z.array(z.string().max(40)).max(20).default([]),
    active: z.boolean().default(true),
  })
  .refine((p) => p.type !== 'percent' || (p.value >= 1 && p.value <= 100), { message: 'Percent codes take 1 to 100', path: ['value'] });
export type PromoCodeBody = z.infer<typeof PromoCodeBody>;
export const PromoActiveBody = z.object({ active: z.boolean() });

// ── Orders (ADM-7) ─────────────────────────────────────────────────────────────
export const AdminOrderQuery = z.object({
  q: z.string().max(120).optional(),
  status: z.string().max(20).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AdminOrderQuery = z.infer<typeof AdminOrderQuery>;
/** Omit `amountCents` for a full refund of what is left. */
export const RefundBody = z.object({ amountCents: z.number().int().min(1).max(10_000_000).optional(), reason: z.string().min(3).max(500) });
export type RefundBody = z.infer<typeof RefundBody>;
export const ReprintBody = z.object({ itemIds: z.array(z.string().max(40)).min(1).max(100), reason: z.string().min(3).max(500) });
export type ReprintBody = z.infer<typeof ReprintBody>;
export const OrderNoteBody = z.object({ body: z.string().min(1).max(2000) });

// ── ADM-7 print package: production files for an order (2026-12-13) ──────────────
/** print-pdf / print-png: the file rendered at the exact ordered canvas size (FUL-1). colour-guide: generated sheet. */
export const PRINT_PACKAGE_FILE_KINDS = ['print-pdf', 'print-png', 'colour-guide'] as const;
export const PrintPackageFileKind = z.enum(PRINT_PACKAGE_FILE_KINDS);
export type PrintPackageFileKind = z.infer<typeof PrintPackageFileKind>;
export type PrintFileStatus = 'pending' | 'rendering' | 'ready' | 'failed' | 'purged';
/** GET /api/admin/orders/:number/package. Every href is a same-origin API route behind the staff session. */
export interface AdminPrintPackage {
  orderNumber: string;
  status: string;
  /** Every item's print files are rendered. */
  ready: boolean;
  items: Array<{
    itemId: string;
    title: string;
    sizeLabel: string;
    mediumName: string | null;
    kitType: string;
    copies: number;
    extras: string[];
    fileStatus: PrintFileStatus;
    files: Array<{ kind: PrintPackageFileKind; label: string; href: string }>;
  }>;
  /** Null for download-only orders (nothing to ship). */
  packingSlipHref: string | null;
  /** One ZIP: a folder per item, the packing slip and a README. */
  zipHref: string;
}

// ── Audit log (ADM-10) ─────────────────────────────────────────────────────────
export const AuditQuery = z.object({
  action: z.string().max(80).optional(),
  subjectType: z.string().max(40).optional(),
  subjectId: z.string().max(60).optional(),
  actorId: z.string().max(40).optional(),
  before: z.string().datetime().optional(),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type AuditQuery = z.infer<typeof AuditQuery>;
export interface AuditRow {
  id: string;
  at: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  subjectType: string;
  subjectId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
}

// ── Seeding runs (SEED-4, SEED-5) ──────────────────────────────────────────────
export const SEED_RUN_STATUSES = ['running', 'completed', 'stopped', 'failed'] as const;
export const SeedRunStatus = z.enum(SEED_RUN_STATUSES);
export type SeedRunStatus = z.infer<typeof SeedRunStatus>;

// ── Vector masters: line weight per size (DECISIONS "Every outline master is a vector") ──
export const LINE_WEIGHT_SETTING_BY_SIZE: Record<string, SettingKey> = {
  '5x7': 'LINE_WEIGHT_CPT_5X7',
  '8x10': 'LINE_WEIGHT_CPT_8X10',
  '11x14': 'LINE_WEIGHT_CPT_11X14',
  '16x20': 'LINE_WEIGHT_CPT_16X20',
};
/** Stroke colour per ink profile: pencil prints light grey so lines disappear under colour. */
export const STROKE_COLOUR_BY_INK = { light_grey: '#9a9a9a', standard: '#000000', waterproof: '#000000' } as const;
