import { z } from 'zod';
import {
  AgeBand,
  CollectionAudience,
  DesignRating,
  DesignStatus,
  DetailLevel,
  InkProfile,
  KitFormat,
  KitType,
  Orientation,
  Pairing,
  Storefront,
  SupplyKind,
} from './enums';

/**
 * Starter catalog/configurator DTOs. catalog-gate-engineer and commerce-engineer own the endpoints
 * and may extend these (note it under "Contract changes" in tasks/todo.md).
 * Kids separation: list endpoints never mix kids designs with couples designs in one result (CAT-7 spirit).
 */

export const CollectionDto = z.object({
  id: z.string(),
  storefront: Storefront,
  slug: z.string(),
  name: z.string(),
  audience: CollectionAudience,
  sortOrder: z.number().int(),
});
export type CollectionDto = z.infer<typeof CollectionDto>;

export const CategoryDto = z.object({
  id: z.string(),
  storefront: Storefront,
  collectionId: z.string(),
  slug: z.string(),
  name: z.string(),
  sortOrder: z.number().int(),
});
export type CategoryDto = z.infer<typeof CategoryDto>;

export const SizeOptionDto = z.object({
  id: z.string(),
  code: z.string(),
  label: z.string(),
  widthIn: z.number(),
  heightIn: z.number(),
  aspectRatio: z.string(),
  basePriceCents: z.number().int(),
  downloadPriceCents: z.number().int(),
  isDefault: z.boolean(),
});
export type SizeOptionDto = z.infer<typeof SizeOptionDto>;

export const MediumDto = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  surface: z.string(),
  inkProfile: InkProfile,
  kidsSafe: z.boolean(),
  surchargeCents: z.number().int(),
});
export type MediumDto = z.infer<typeof MediumDto>;

export const SupplyItemDto = z.object({
  id: z.string(),
  mediumId: z.string().nullable(),
  kind: SupplyKind,
  name: z.string(),
  sku: z.string(),
  stock: z.number().int(),
  priceCents: z.number().int(),
  kidsSafe: z.boolean(),
});
export type SupplyItemDto = z.infer<typeof SupplyItemDto>;

/**
 * A null field is a wildcard. `allowed: false` + `reason` drives CFG-2 (disabled with a reason).
 * `reasonCode` is stable (e.g. `canvas_min_8x10`) for the `configure_blocked` analytics event; `reason`
 * is plain words, <= 60 chars, shown verbatim by the UI.
 */
export const CompatibilityRuleDto = z.object({
  id: z.string(),
  sizeId: z.string().nullable(),
  mediumId: z.string().nullable(),
  detailLevel: DetailLevel.nullable(),
  audience: CollectionAudience.nullable(),
  format: KitFormat.nullable(),
  kitType: KitType.nullable(),
  allowed: z.boolean(),
  reasonCode: z.string(),
  reason: z.string().max(60),
});
export type CompatibilityRuleDto = z.infer<typeof CompatibilityRuleDto>;

export const DesignSummary = z.object({
  id: z.string(),
  slug: z.string(),
  storefront: Storefront,
  title: z.string(),
  collectionSlug: z.string(),
  categorySlug: z.string(),
  audience: CollectionAudience,
  rating: DesignRating,
  detailLevel: DetailLevel,
  orientation: Orientation,
  pairing: Pairing,
  ageBand: AgeBand.nullable(),
  fromPriceCents: z.number().int(),
  /** Short-lived signed URL for the watermarked, low-res preview (CAT-5). */
  previewUrl: z.string().nullable(),
});
export type DesignSummary = z.infer<typeof DesignSummary>;

export const DesignDetail = DesignSummary.extend({
  description: z.string(),
  tags: z.array(z.string()),
  status: DesignStatus,
  sizeIds: z.array(z.string()),
  recommendedMediumIds: z.array(z.string()),
  colouredExampleUrl: z.string().nullable(),
});
export type DesignDetail = z.infer<typeof DesignDetail>;

export const DesignSort = z.enum(['popular', 'newest', 'price_asc', 'price_desc']);
export const DesignListQuery = z.object({
  collection: z.string().optional(),
  category: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  size: z.string().optional(),
  orientation: Orientation.optional(),
  detailLevel: DetailLevel.optional(),
  medium: z.string().optional(),
  pairing: Pairing.optional(),
  sort: DesignSort.default('popular'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(96).default(48),
});
export type DesignListQuery = z.infer<typeof DesignListQuery>;

export const Page = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), page: z.number().int(), pageSize: z.number().int(), total: z.number().int() });

/** Configurator selection (PRD §5). Price is always recomputed server-side. */
export const ConfigSelection = z.object({
  designId: z.string(),
  sizeId: z.string(),
  mediumId: z.string().nullable(),
  kitType: KitType,
  format: KitFormat,
  /** Supply set size; full_kit only (null otherwise). */
  supplySet: z.union([z.literal(12), z.literal(24)]).nullable().default(null),
  quantity: z.number().int().min(1).max(50).default(1),
  addOnIds: z.array(z.string()).max(20).default([]),
});
export type ConfigSelection = z.infer<typeof ConfigSelection>;
