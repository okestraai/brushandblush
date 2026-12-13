import { z } from 'zod';
import { DesignSummary, Page } from './catalog';
import { CollectionAudience, ReviewStatus } from './enums';

/**
 * catalog-gate lane (M2 + Phase 2): storefront catalog, home, merchandising views, search, SEO head,
 * assets, reviews (CAT-10) and wishlists (CAT-9). Endpoints are listed in CATALOG_ROUTES.
 *
 * Visibility rule for every public read (one predicate in CatalogService): storefront `main`, status
 * `published`, `is_custom = false`, rating general|kids. Anything else is a plain 404 / absent, never a hint.
 * Kids separation (CAT-7, DECISIONS: Intimate out, so the boundary is kids vs couples): every list, search
 * result, carousel and recommendation set holds one audience only.
 */

export const CATALOG_ROUTES = {
  home: '/api/catalog/home',
  nav: '/api/catalog/nav',
  filters: '/api/catalog/filters',
  designs: '/api/catalog/designs',
  design: (slug: string) => `/api/catalog/designs/${encodeURIComponent(slug)}`,
  similar: (slug: string) => `/api/catalog/designs/${encodeURIComponent(slug)}/similar`,
  view: (slug: string) => `/api/catalog/views/${encodeURIComponent(slug)}`,
  reviews: (slug: string) => `/api/catalog/designs/${encodeURIComponent(slug)}/reviews`,
  wishlist: '/api/wishlist',
  wishlistItem: (designId: string) => `/api/wishlist/items/${encodeURIComponent(designId)}`,
  wishlistShare: '/api/wishlist/share',
  sharedWishlist: (token: string) => `/api/wishlists/shared/${encodeURIComponent(token)}`,
  previewAsset: (assetId: string) => `/api/assets/previews/${encodeURIComponent(assetId)}`,
  /** Signed URL for a private design asset (custom outlines: owner + moderators only, CUS-7). */
  designAssetUrl: (designId: string, kind: string) => `/api/assets/designs/${encodeURIComponent(designId)}/${encodeURIComponent(kind)}/url`,
  seoHead: '/api/seo/head',
  seoRender: '/api/seo/render',
  sitemap: '/api/seo/sitemap.xml',
  robots: '/api/seo/robots.txt',
  reviewModeration: '/api/reviews/moderation',
  reviewDecision: (id: string) => `/api/reviews/${encodeURIComponent(id)}/decision`,
} as const;

export const CategoryNavItem = z.object({ slug: z.string(), name: z.string(), description: z.string().nullable() });
export const CollectionNavItem = z.object({
  slug: z.string(),
  name: z.string(),
  audience: CollectionAudience,
  description: z.string().nullable(),
  categories: z.array(CategoryNavItem),
});
export type CollectionNavItem = z.infer<typeof CollectionNavItem>;
export const MerchViewNavItem = z.object({ slug: z.string(), name: z.string(), audience: CollectionAudience, description: z.string().nullable() });
export const CatalogNav = z.object({ collections: z.array(CollectionNavItem), views: z.array(MerchViewNavItem) });
export type CatalogNav = z.infer<typeof CatalogNav>;

/** Filter values for listings: codes and labels come from the catalog, never hard-coded in the web app. */
export const FilterOptions = z.object({
  sizes: z.array(z.object({ code: z.string(), label: z.string() })),
  mediums: z.array(z.object({ code: z.string(), name: z.string(), kidsSafe: z.boolean() })),
});
export type FilterOptions = z.infer<typeof FilterOptions>;

export const ListScope = z.object({
  audience: CollectionAudience,
  collection: z.object({ slug: z.string(), name: z.string(), description: z.string().nullable() }).nullable(),
  category: z.object({ slug: z.string(), name: z.string(), description: z.string().nullable() }).nullable(),
  view: z.object({ slug: z.string(), name: z.string(), description: z.string().nullable() }).nullable(),
});
export type ListScope = z.infer<typeof ListScope>;

export const DesignListResponse = Page(DesignSummary).extend({
  scope: ListScope,
  /**
   * Search only: how many matches the other audience has, so the UI can offer a link to that search.
   * Never the titles themselves (no mixing, CAT-7). Null outside search.
   */
  otherAudienceTotal: z.number().int().nullable(),
});
export type DesignListResponse = z.infer<typeof DesignListResponse>;

export const HomeTile = z.object({
  key: z.enum(['couples', 'groups', 'kids', 'custom']),
  title: z.string(),
  href: z.string(),
  /** Custom is in the MVP but behind CUSTOM_OUTLINES_ENABLED; false => "Coming soon". */
  available: z.boolean(),
});
export const HomeResponse = z.object({
  banner: z.string().nullable(),
  /** STO-1 order is fixed: Couples, Groups, Kids, Custom. */
  tiles: z.array(HomeTile),
  /** "Loved this week": couples designs only, never kids (CAT-7). */
  featured: z.array(DesignSummary),
});
export type HomeResponse = z.infer<typeof HomeResponse>;

// ─── Assets ─────────────────────────────────────────────────────────────────────
export const SignedAssetUrl = z.object({ url: z.string(), expiresAt: z.string() });
export type SignedAssetUrl = z.infer<typeof SignedAssetUrl>;

// ─── SEO head injection (DECISIONS D2) ──────────────────────────────────────────
export const HeadTags = z.object({
  /** HTTP status the SPA shell should be served with (404 for unknown / unpublished slugs). */
  status: z.number().int(),
  title: z.string(),
  description: z.string(),
  canonical: z.string().nullable(),
  robots: z.string(),
  og: z.record(z.string()),
  jsonLd: z.array(z.record(z.unknown())),
});
export type HeadTags = z.infer<typeof HeadTags>;

// ─── Reviews (CAT-10) ───────────────────────────────────────────────────────────
export const REVIEW_LIMITS = { maxPhotos: 4, maxPhotoBytes: 8 * 1024 * 1024, titleMax: 120, bodyMax: 4000 } as const;
export const REVIEW_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** Multipart text fields of `POST /api/catalog/designs/:slug/reviews` (files go in `photos`). */
export const CreateReviewFields = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().max(REVIEW_LIMITS.titleMax).optional().transform((v) => v || undefined),
  body: z.string().trim().max(REVIEW_LIMITS.bodyMax).default(''),
});
export type CreateReviewFields = z.infer<typeof CreateReviewFields>;

export const ReviewDto = z.object({
  id: z.string(),
  rating: z.number().int(),
  title: z.string().nullable(),
  body: z.string(),
  /** First name + initial only. */
  authorName: z.string(),
  verifiedPurchase: z.boolean(),
  /** Short-lived signed URLs; present only once the review is approved. */
  photoUrls: z.array(z.string()),
  createdAt: z.string(),
});
export type ReviewDto = z.infer<typeof ReviewDto>;

export const ReviewSummary = z.object({
  average: z.number().nullable(),
  count: z.number().int(),
  /** Count per star, index 0 = 1 star. */
  distribution: z.array(z.number().int()).length(5),
});
export const ReviewListResponse = Page(ReviewDto).extend({
  summary: ReviewSummary,
  /** Whether the form may offer photos: false in production until the safety vendors are live, always false on kids designs. */
  photosEnabled: z.boolean().default(false),
});
export type ReviewListResponse = z.infer<typeof ReviewListResponse>;

export const SubmitReviewResponse = z.object({ id: z.string(), status: ReviewStatus });
export type SubmitReviewResponse = z.infer<typeof SubmitReviewResponse>;

export const ReviewModerationItem = ReviewDto.extend({
  status: ReviewStatus,
  designId: z.string(),
  designSlug: z.string(),
  designTitle: z.string(),
  caseId: z.string().nullable(),
  /** ContentClassifier output for the photos (scores / verdict), never the image itself. */
  signals: z.unknown().nullable(),
});
export type ReviewModerationItem = z.infer<typeof ReviewModerationItem>;

export const ReviewDecisionRequest = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(500).optional(),
});
export type ReviewDecisionRequest = z.infer<typeof ReviewDecisionRequest>;

// ─── Wishlists (CAT-9) ──────────────────────────────────────────────────────────
/** Kids and couples designs are returned as separate lists, never one mixed list (CAT-7). */
export const WishlistDto = z.object({
  id: z.string(),
  name: z.string(),
  shareToken: z.string().nullable(),
  couples: z.array(DesignSummary),
  kids: z.array(DesignSummary),
  /** Saved designs that are no longer published (retired etc.); never their titles. */
  unavailableCount: z.number().int(),
  designIds: z.array(z.string()),
});
export type WishlistDto = z.infer<typeof WishlistDto>;

export const SharedWishlistDto = z.object({
  name: z.string(),
  /** First name only, or null. */
  ownerName: z.string().nullable(),
  couples: z.array(DesignSummary),
  kids: z.array(DesignSummary),
});
export type SharedWishlistDto = z.infer<typeof SharedWishlistDto>;

export const WishlistShareResponse = z.object({ shareToken: z.string(), sharePath: z.string() });
export type WishlistShareResponse = z.infer<typeof WishlistShareResponse>;
