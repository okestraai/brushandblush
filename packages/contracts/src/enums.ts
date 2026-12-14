import { z } from 'zod';

/**
 * Enumerations shared by the database (prisma/schema.prisma), the API and both SPAs.
 * The string values here MUST match the Prisma enum members exactly; `test/contracts-prisma.test.ts`
 * fails the build if they drift.
 */

/**
 * DECISIONS 2026-12-13 (Intimate removed from MVP): storefront-scoped tables keep a `storefront`
 * column that only takes `main` for now, so Intimate can return without a painful migration.
 */
export const STOREFRONTS = ['main'] as const;
export const Storefront = z.enum(STOREFRONTS);
export type Storefront = z.infer<typeof Storefront>;

/** PRD §4 design record. Adult values exist as a hook only: they are rejected on write in the MVP. */
export const DESIGN_RATINGS = ['general', 'kids', 'adult_sensual', 'adult_nude', 'adult_explicit'] as const;
export const DesignRating = z.enum(DESIGN_RATINGS);
export type DesignRating = z.infer<typeof DesignRating>;

export const ADULT_RATINGS = ['adult_sensual', 'adult_nude', 'adult_explicit'] as const satisfies readonly DesignRating[];

export const CollectionAudience = z.enum(['couples', 'kids']);
export type CollectionAudience = z.infer<typeof CollectionAudience>;

export const DetailLevel = z.enum(['simple', 'medium', 'intricate']);
export type DetailLevel = z.infer<typeof DetailLevel>;

export const AgeBand = z.enum(['age_3_5', 'age_6_8', 'age_9_12']);
export type AgeBand = z.infer<typeof AgeBand>;

export const Orientation = z.enum(['portrait', 'landscape', 'square']);
export type Orientation = z.infer<typeof Orientation>;

export const Pairing = z.enum(['woman_man', 'two_women', 'two_men', 'not_applicable']);
export type Pairing = z.infer<typeof Pairing>;

export const DesignStatus = z.enum(['draft', 'in_review', 'approved', 'published', 'retired']);
export type DesignStatus = z.infer<typeof DesignStatus>;

export const AssetKind = z.enum(['master', 'preview', 'coloured_example', 'colour_guide', 'print_file']);
export type AssetKind = z.infer<typeof AssetKind>;

/** ADM-1 staff roles plus the default shopper role. */
export const USER_ROLES = ['customer', 'owner', 'content_manager', 'reviewer', 'moderator', 'support'] as const;
export const UserRole = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRole>;
export const STAFF_ROLES = ['owner', 'content_manager', 'reviewer', 'moderator', 'support'] as const satisfies readonly UserRole[];
export type StaffRole = (typeof STAFF_ROLES)[number];

/** ORD-1. */
export const ORDER_STATUSES = ['paid', 'in_production', 'shipped', 'delivered', 'cancelled', 'refunded', 'on_hold'] as const;
export const OrderStatus = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof OrderStatus>;

/** PRD §5: outline only, full kit, or a digital download (DIG-1). */
export const KitType = z.enum(['outline_only', 'full_kit', 'download']);
export type KitType = z.infer<typeof KitType>;

/** PRD §5 formats for two people. `split` is P1. */
export const KitFormat = z.enum(['solo', 'duet', 'shared', 'split']);
export type KitFormat = z.infer<typeof KitFormat>;

export const PaymentStatus = z.enum(['pending', 'succeeded', 'failed', 'refunded', 'partially_refunded']);
export type PaymentStatus = z.infer<typeof PaymentStatus>;

export const ShipmentStatus = z.enum(['pending', 'submitted', 'in_production', 'shipped', 'delivered', 'problem', 'cancelled']);
export type ShipmentStatus = z.infer<typeof ShipmentStatus>;

export const PromoType = z.enum(['percent', 'fixed_amount', 'free_shipping']);
export type PromoType = z.infer<typeof PromoType>;

export const ModerationSubject = z.enum(['design', 'upload', 'review']);
export type ModerationSubject = z.infer<typeof ModerationSubject>;
export const ModerationStatus = z.enum(['open', 'in_review', 'decided']);
export type ModerationStatus = z.infer<typeof ModerationStatus>;
export const ModerationDecision = z.enum(['approve', 'reject', 'send_back', 'escalate']);
export type ModerationDecision = z.infer<typeof ModerationDecision>;

/** Custom upload lifecycle. `frozen` = held for a legal / CSAM report (MOD-10), exempt from retention deletes. */
export const UploadStatus = z.enum(['received', 'scanning', 'in_review', 'accepted', 'refused', 'frozen', 'deleted']);
export type UploadStatus = z.infer<typeof UploadStatus>;
export const JobStatus = z.enum(['queued', 'running', 'succeeded', 'failed']);
export type JobStatus = z.infer<typeof JobStatus>;

/** CFG-7: a group-pack parent line with child lines, or a single line. BUN-1: a kit parent (bundle) with its designs. */
export const CartLineType = z.enum(['single', 'group_pack', 'group_pack_child', 'bundle', 'bundle_child']);
export type ParentLineType = 'group_pack' | 'bundle';
/** Parent lines carry shared supplies; their designs are on child lines (group packs and kits). */
export const isParentLine = (t: string): t is ParentLineType => t === 'group_pack' || t === 'bundle';
export const isChildLine = (t: string): boolean => t === 'group_pack_child' || t === 'bundle_child';

/** BUN-1: couples kits (even design counts) or group kits (people count chosen at purchase). */
export const BundleKind = z.enum(['couples', 'group']);
export type BundleKind = z.infer<typeof BundleKind>;
export const BundleStatus = z.enum(['draft', 'published', 'hidden']);
export type BundleStatus = z.infer<typeof BundleStatus>;
export type CartLineType = z.infer<typeof CartLineType>;

/** CAT-10: reviews are moderated before display. */
export const ReviewStatus = z.enum(['pending', 'approved', 'rejected']);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

/** ADM-8: upload moderation is a separate queue from catalog review. */
export const ModerationQueue = z.enum(['catalog', 'upload', 'review']);
export type ModerationQueue = z.infer<typeof ModerationQueue>;

export const SupplyKind = z.enum(['supply_set', 'add_on']);
export type SupplyKind = z.infer<typeof SupplyKind>;

/** Ink profile per medium (PRD §5): pencils print light grey, wet media print waterproof. */
export const InkProfile = z.enum(['light_grey', 'standard', 'waterproof']);
export type InkProfile = z.infer<typeof InkProfile>;

/**
 * Storage containers (PRD-review §2), all private. Only previews are ever exposed, and only via signed URLs.
 * `uploads` holds custom-outline photos and review photos: readable only by the owner's signed URL and moderators.
 */
export const STORAGE_CONTAINERS = ['previews', 'masters', 'uploads', 'print-files'] as const;
export const StorageContainer = z.enum(STORAGE_CONTAINERS);
export type StorageContainer = z.infer<typeof StorageContainer>;
