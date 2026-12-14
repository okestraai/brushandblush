import { z } from 'zod';
import { BundleKind, BundleStatus, Pairing } from './enums';
import type { DesignSummary } from './catalog';
import type { PriceBreakdownLine } from './commerce';

/**
 * Kits and bundles (BUN-1..8, 2026-12-14). Curated by the store, managed in admin. Couples-audience designs only
 * (BUN-8, CAT-7): kids are never bundled. Couples kits come in even design counts (2, 4, 6...); group kits ask for the
 * number of people. The art-only pathway is Prints only or Download, curated or build-your-own. Money in cents; every
 * price is computed by the server.
 */
export const KIT_ROUTES = {
  list: '/api/kits',
  detail: (slug: string) => `/api/kits/${encodeURIComponent(slug)}`,
  quote: '/api/kits/quote',
  forDesign: (designId: string) => `/api/kits/for-design/${encodeURIComponent(designId)}`,
  addToCart: '/api/cart/bundles',
  admin: '/api/admin/kits',
  adminOne: (id: string) => `/api/admin/kits/${encodeURIComponent(id)}`,
} as const;

/** The format chosen for a kit: Full kit (with one shared supply set) or one of the art-only formats. */
export const BundleKitType = z.enum(['full_kit', 'outline_only', 'download']);
export type BundleKitType = z.infer<typeof BundleKitType>;

export const KitListQuery = z.object({
  kind: BundleKind.optional(),
  pairing: Pairing.exclude(['not_applicable']).optional(),
  category: z.string().max(80).optional(),
});
export type KitListQuery = z.infer<typeof KitListQuery>;

export interface KitSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: BundleKind;
  pairing: Pairing | null;
  designCount: number;
  /** Couples kits: the even kit sizes offered (2, 4, 6...). Group kits: []. */
  kitSizes: number[];
  /** Category slugs of the kit's designs (one for a category kit, several for a mixed kit). */
  categorySlugs: string[];
  /** Up to 4 designs for the card. */
  designs: DesignSummary[];
  /** Cheapest way in: the smallest kit size as a download bundle (couples) or 2 people, prints only (group). */
  fromPriceCents: number;
  /** Largest saving on the art the kit offers, for "save up to N%". */
  maxSavingPct: number;
}

export interface KitDetail extends KitSummary {
  /** All designs in curator order; a smaller couples kit size takes the first N. */
  designs: DesignSummary[];
}

export const KitQuoteRequest = z
  .object({
    /** A curated kit. Omit for build-your-own (BUN-5). */
    kitSlug: z.string().max(120).optional(),
    /** Build-your-own: the designs, in order (2 to the kit maximum). Ignored for curated kits. */
    designIds: z.array(z.string().max(64)).max(30).optional(),
    /** Couples kits: how many designs (even). Default: the smallest. */
    kitSize: z.number().int().min(2).max(30).optional(),
    /** Group kits: number of people (BUN-3). */
    headCount: z.number().int().min(2).max(1000).optional(),
    kitType: BundleKitType.default('full_kit'),
    sizeId: z.string().max(64).optional(),
    mediumId: z.string().max(64).optional(),
    supplySet: z.union([z.literal(12), z.literal(24)]).nullable().optional(),
    /** Couples kits: 1 = one print of each design, 2 = a print each to paint side by side. Ignored for downloads. */
    copiesEach: z.number().int().min(1).max(2).default(1),
  })
  .refine((v) => v.kitSlug || (v.designIds && v.designIds.length > 0), 'Choose a kit or some designs');
export type KitQuoteRequest = z.infer<typeof KitQuoteRequest>;

export const AddKitRequest = KitQuoteRequest.and(z.object({ destination: z.union([z.literal(0), z.literal(1)]).default(0) }));
export type AddKitRequest = z.infer<typeof AddKitRequest>;

export interface KitOption {
  value: string;
  label: string;
  allowed: boolean;
  reason: string | null;
  /** Kit total with this option and the rest of the selection unchanged; null when not allowed. */
  priceCents: number | null;
}

export interface KitQuoteDesign {
  design: DesignSummary;
  copies: number;
  /** Before and after the kit saving. */
  artCents: number;
  lineCents: number;
}

export interface KitQuote {
  kitSlug: string | null;
  kind: BundleKind;
  /** The resolved selection (defaults filled in, unavailable choices moved to the nearest allowed one). */
  selection: {
    kitType: BundleKitType;
    kitSize: number | null;
    headCount: number | null;
    sizeId: string;
    mediumId: string | null;
    supplySet: 12 | 24 | null;
    copiesEach: number;
  };
  /** What changed from the request and why. */
  adjustments: Array<{ field: string; message: string }>;
  options: {
    kitType: KitOption[];
    kitSize: KitOption[];
    size: KitOption[];
    medium: KitOption[];
    supplySet: KitOption[];
  };
  designs: KitQuoteDesign[];
  /** Full kit: shared supplies (couples: one set; group: one per N people). */
  supplies: { name: string; count: number; unitCents: number } | null;
  breakdown: PriceBreakdownLine[];
  /** Saving on the art (%), from the tier for the design count, the kit's own %, or the group volume tier. */
  savingPct: number;
  totalCents: number;
  /** The same designs bought one by one with the same options. */
  separateCents: number;
  savingCents: number;
  /** "Add 1 more design to save 15%" (couples and build-your-own). */
  nextTier: { pct: number; from: number } | null;
  surface: string | null;
  maxHeadCount: number;
  maxDesigns: number;
}

// ─── Admin (BUN-7) ─────────────────────────────────────────────────────────────

export const AdminKitInput = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Lowercase letters, numbers and dashes'),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(600).default(''),
  kind: BundleKind,
  pairing: Pairing.exclude(['not_applicable']).nullable().default(null),
  status: BundleStatus.default('draft'),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  discountPct: z.number().int().min(0).max(50).nullable().default(null),
  /** Curator order. Couples kits: an even number of published couples designs (BUN-2); group kits: 1 or more. */
  designIds: z.array(z.string().max(64)).min(1).max(30),
});
export type AdminKitInput = z.infer<typeof AdminKitInput>;
export const AdminKitPatch = AdminKitInput.partial();
export type AdminKitPatch = z.infer<typeof AdminKitPatch>;

export interface AdminKit {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: BundleKind;
  pairing: Pairing | null;
  status: BundleStatus;
  sortOrder: number;
  discountPct: number | null;
  designs: Array<{ id: string; slug: string; title: string; status: string; categorySlug: string; pairing: Pairing; previewUrl: string | null }>;
  /** Problems a curator should fix before publishing (e.g. an odd number of designs, a retired design). */
  warnings: string[];
  updatedAt: string;
}
