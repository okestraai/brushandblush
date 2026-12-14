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
  /** Frames: the print size this add-on fits (only offered at that size). Null = fits every size. */
  fitsSizeId: z.string().nullable().default(null),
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
  /** Lowest price across supported sizes (the Download price), integer cents. */
  fromPriceCents: z.number().int(),
  /**
   * Public, cacheable URL of the watermarked low-res preview (CAT-5), served by AssetModule
   * (`/api/assets/previews/:assetId`). Previews are public by design; private assets get short-lived signed URLs.
   */
  previewUrl: z.string().nullable(),
  /** Published within the last 30 days ("New" badge). */
  isNew: z.boolean().default(false),
});
export type DesignSummary = z.infer<typeof DesignSummary>;

export const DesignDetail = DesignSummary.extend({
  description: z.string(),
  tags: z.array(z.string()),
  status: DesignStatus,
  sizeIds: z.array(z.string()),
  recommendedMediumIds: z.array(z.string()),
  colouredExampleUrl: z.string().nullable(),
  /** catalog-gate M2 additions (CAT-4): what the configurator slot needs without a second request. */
  collectionName: z.string(),
  categoryName: z.string(),
  representation: z.array(z.string()).default([]),
  sizes: z.array(SizeOptionDto).default([]),
  recommendedMediums: z.array(MediumDto).default([]),
  reviewSummary: z.object({ average: z.number().nullable(), count: z.number().int() }).default({ average: null, count: 0 }),
});
export type DesignDetail = z.infer<typeof DesignDetail>;

export const DesignSort = z.enum(['popular', 'newest', 'price_asc', 'price_desc']);
export type DesignSort = z.infer<typeof DesignSort>;

/** Multi-select filter: repeated keys (`?medium=a&medium=b`) or comma-separated; at most 10 values. */
const multi = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess(
    (v) => (v === undefined || v === '' ? undefined : (Array.isArray(v) ? v : [v]).flatMap((x) => String(x).split(',')).filter(Boolean)),
    z.array(item).max(10).optional(),
  );

/**
 * Listing / search query (CAT-1, CAT-2, CAT-3, CAT-6, STO-3). Param names are the URL names (docs/design/ia.md).
 * Every result set is one audience only (CAT-7 kids separation): the scope comes from `collection`, `view`
 * or, for search, `audience` (default couples).
 */
export const DesignListQuery = z.object({
  collection: z.string().max(80).optional(),
  category: z.string().max(80).optional(),
  /** Merchandising view slug, e.g. `groups`. */
  view: z.string().max(80).optional(),
  /** Search scope when no collection/view is given. Never both audiences in one result. */
  audience: CollectionAudience.optional(),
  q: z.string().trim().max(100).optional(),
  /** Size codes, e.g. `8x10`. */
  size: multi(z.string().max(20)),
  orientation: multi(Orientation),
  detailLevel: multi(DetailLevel),
  /** Medium codes, e.g. `watercolour`. */
  medium: multi(z.string().max(40)),
  pairing: multi(Pairing),
  /** Kids only; ignored for couples scopes. */
  ageBand: multi(AgeBand),
  sort: DesignSort.default('popular'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(96).default(24),
});
export type DesignListQuery = z.infer<typeof DesignListQuery>;

export const Page = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), page: z.number().int(), pageSize: z.number().int(), total: z.number().int() });

/**
 * Configurator selection (PRD §5). Price is always recomputed server-side.
 * DECISIONS "Copies replace the Duet/Shared formats" (commerce, 2026-12-13): no `format`; `copies` of the design
 * (default 2 on Couples, 1 elsewhere; always 1 for downloads). Above the copies limit goes to the events form.
 */
/** One extra on a line: a `SupplyItem` of kind `add_on` and how many. */
export const AddOnPick = z.object({ id: z.string().max(64), qty: z.number().int().min(1).max(20) });
export type AddOnPick = z.infer<typeof AddOnPick>;

export const ConfigSelection = z.object({
  designId: z.string(),
  sizeId: z.string(),
  mediumId: z.string().nullable(),
  kitType: KitType,
  /** Supply set size; full_kit only (null otherwise). */
  supplySet: z.union([z.literal(12), z.literal(24)]).nullable().default(null),
  copies: z.number().int().min(1).max(1000).default(1),
  /** Legacy shorthand: each id = one of that add-on. Merged into `addOns` server-side; echoed as the ids of `addOns`. */
  addOnIds: z.array(z.string()).max(20).default([]),
  /**
   * Extras with quantities (commerce, 2026-12-13): frames (only the frame that fits the chosen size), extra brush
   * sets, aprons, table covers. Never for downloads. Kids designs only get kids-safe extras (CFG-6).
   */
  addOns: z.array(AddOnPick).max(20).default([]),
  /** Full kit only: supply sets on top of the included ones (one per 2 copies), e.g. a spare set to share. */
  extraSupplySets: z.number().int().min(0).max(10).default(0),
});
export type ConfigSelection = z.infer<typeof ConfigSelection>;
