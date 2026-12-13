import { Prisma } from '@prisma/client';

/**
 * THE public-visibility rule. Every storefront read (lists, search, detail, carousels, recommendations,
 * sitemap, SEO head, wishlists, reviews, public previews) goes through one of these two forms.
 *
 *  - storefront `main` (the only one in the MVP)
 *  - status `published` (never draft / in_review / approved-but-unpublished / retired)
 *  - published_at is null or in the past (a future published_at = scheduled), scheduled_at likewise,
 *    and retired_at is null (QA M2-F03: belt and braces whatever the admin writers do with the timestamps)
 *  - not a custom photo outline (PRD §12: those are owner + moderators only, CUS-7)
 *  - rating general or kids (adult values exist in the enum as a hook but are rejected on write; belt and braces)
 *  - placed in a collection (custom designs have none; CHECK designs_catalog_has_collection)
 *
 * A function, not a constant, because "now" changes.
 */
export const PUBLIC_RATINGS = ['general', 'kids'] as const;

export function publicDesignWhere(now: Date = new Date()) {
  return {
    storefront: 'main',
    status: 'published',
    isCustom: false,
    rating: { in: [...PUBLIC_RATINGS] },
    collectionId: { not: null },
    categoryId: { not: null },
    retiredAt: null,
    AND: [{ OR: [{ publishedAt: null }, { publishedAt: { lte: now } }] }, { OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] }],
  } satisfies Prisma.DesignWhereInput;
}

/** SQL form of publicDesignWhere for raw queries; `d` is the designs alias. Keep both in step (tested). */
export const PUBLIC_DESIGN_SQL = Prisma.sql`d.storefront = 'main' AND d.status = 'published' AND d.is_custom = false AND d.rating::text IN ('general', 'kids') AND d.collection_id IS NOT NULL AND d.category_id IS NOT NULL AND d.retired_at IS NULL AND (d.published_at IS NULL OR d.published_at <= now()) AND (d.scheduled_at IS NULL OR d.scheduled_at <= now())`;
