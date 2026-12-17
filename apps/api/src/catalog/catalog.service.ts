import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type CollectionAudience } from '@prisma/client';
import type {
  CatalogNav,
  DesignDetail,
  DesignListQuery,
  DesignListResponse,
  DesignSummary,
  FilterOptions,
  HomeResponse,
  ListScope,
} from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApiException } from '../common/api-exception';
import { AssetService } from '../assets/asset.service';
import { PUBLIC_DESIGN_SQL, publicDesignWhere } from './visibility';

const NEW_FOR_MS = 30 * 24 * 3600_000;
const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Not found');

/** What toSummary needs from a design row. */
export const SUMMARY_INCLUDE = {
  collection: { select: { slug: true } },
  category: { select: { slug: true } },
  assets: { where: { kind: { in: ['preview', 'coloured_example'] }, container: 'previews' }, select: { id: true, kind: true }, orderBy: { createdAt: 'asc' } },
  sizes: { select: { size: { select: { downloadPriceCents: true, basePriceCents: true, active: true, kitsOnly: true } } } },
} satisfies Prisma.DesignInclude;
export type SummaryRow = Prisma.DesignGetPayload<{ include: typeof SUMMARY_INCLUDE }>;

interface ResolvedScope {
  scope: ListScope;
  collectionId: string | null;
  categoryId: string | null;
  viewId: string | null;
}

/**
 * CatalogModule (M2): collections, categories, merchandising views, listings with filters / sort / pagination,
 * full-text search, design detail, "more like this" and the home page. Every query applies publicDesignWhere() and
 * exactly one audience, so kids and couples designs never share a result set (CAT-7).
 */
@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly assets: AssetService,
  ) {}

  // ─── mapping ─────────────────────────────────────────────────────────────────
  fromPrice(row: Pick<SummaryRow, 'sizes'>): number {
    // SIZE-2: kits-only sizes are not sold for a design on its own, so they never set its from-price.
    const prices = row.sizes.filter((s) => s.size.active && !s.size.kitsOnly).map((s) => s.size.downloadPriceCents);
    return prices.length ? Math.min(...prices) : 0;
  }

  toSummary(row: SummaryRow): DesignSummary {
    const preview = row.assets.find((a) => a.kind === 'preview');
    return {
      id: row.id,
      slug: row.slug,
      storefront: row.storefront,
      title: row.title,
      collectionSlug: row.collection?.slug ?? '',
      categorySlug: row.category?.slug ?? '',
      audience: row.audience,
      rating: row.rating,
      detailLevel: row.detailLevel,
      orientation: row.orientation,
      pairing: row.pairing,
      ageBand: row.ageBand,
      fromPriceCents: this.fromPrice(row),
      previewUrl: preview ? this.assets.publicPreviewPath(preview.id) : null,
      isNew: row.publishedAt ? Date.now() - row.publishedAt.getTime() < NEW_FOR_MS : false,
    };
  }

  /** Loads summaries for ids, keeping the given order, re-checking visibility and the expected audience. */
  async summariesByIds(ids: string[], audience?: CollectionAudience): Promise<DesignSummary[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.design.findMany({
      where: { ...publicDesignWhere(), id: { in: ids }, ...(audience ? { audience } : {}) },
      include: SUMMARY_INCLUDE,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => {
      const r = byId.get(id);
      return r ? [this.toSummary(r)] : [];
    });
  }

  // ─── navigation ──────────────────────────────────────────────────────────────
  async nav(): Promise<CatalogNav> {
    const [collections, views] = await Promise.all([
      this.prisma.collection.findMany({ where: { storefront: 'main' }, orderBy: { sortOrder: 'asc' }, include: { categories: { orderBy: { sortOrder: 'asc' } } } }),
      this.prisma.merchView.findMany({ where: { storefront: 'main' }, orderBy: { sortOrder: 'asc' } }),
    ]);
    return {
      collections: collections.map((c) => ({
        slug: c.slug,
        name: c.name,
        audience: c.audience,
        description: c.description,
        categories: c.categories.map((k) => ({ slug: k.slug, name: k.name, description: k.description })),
      })),
      views: views.map((v) => ({ slug: v.slug, name: v.name, audience: v.audience, description: v.description })),
    };
  }

  async filters(): Promise<FilterOptions> {
    const [sizes, mediums] = await Promise.all([
      this.prisma.sizeOption.findMany({ where: { active: true, kitsOnly: false }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.medium.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    return {
      sizes: sizes.map((s) => ({ code: s.code, label: s.label })),
      mediums: mediums.map((m) => ({ code: m.code, name: m.name, kidsSafe: m.kidsSafe })),
    };
  }

  // ─── listing + search ────────────────────────────────────────────────────────
  private async resolveScope(q: DesignListQuery): Promise<ResolvedScope> {
    if (q.view) {
      const view = await this.prisma.merchView.findUnique({ where: { storefront_slug: { storefront: 'main', slug: q.view } } });
      if (!view) throw notFound();
      return {
        scope: { audience: view.audience, collection: null, category: null, view: { slug: view.slug, name: view.name, description: view.description } },
        collectionId: null,
        categoryId: null,
        viewId: view.id,
      };
    }
    if (q.collection) {
      const col = await this.prisma.collection.findUnique({ where: { storefront_slug: { storefront: 'main', slug: q.collection } } });
      if (!col) throw notFound();
      let category: ListScope['category'] = null;
      let categoryId: string | null = null;
      if (q.category) {
        const cat = await this.prisma.category.findUnique({ where: { storefront_collectionId_slug: { storefront: 'main', collectionId: col.id, slug: q.category } } });
        if (!cat) throw notFound();
        category = { slug: cat.slug, name: cat.name, description: cat.description };
        categoryId = cat.id;
      }
      return {
        scope: { audience: col.audience, collection: { slug: col.slug, name: col.name, description: col.description }, category, view: null },
        collectionId: col.id,
        categoryId,
        viewId: null,
      };
    }
    if (q.category) throw new ApiException(HttpStatus.BAD_REQUEST, 'collection_required', 'A category needs its collection');
    return { scope: { audience: q.audience ?? 'couples', collection: null, category: null, view: null }, collectionId: null, categoryId: null, viewId: null };
  }

  /** WHERE fragments shared by the page query and the other-audience count. Audience is added by the caller. */
  private filterSql(q: DesignListQuery, s: ResolvedScope, audience: CollectionAudience): Prisma.Sql[] {
    const parts: Prisma.Sql[] = [PUBLIC_DESIGN_SQL, Prisma.sql`d.audience::text = ${audience}`];
    if (s.collectionId) parts.push(Prisma.sql`d.collection_id = ${s.collectionId}`);
    if (s.categoryId) parts.push(Prisma.sql`d.category_id = ${s.categoryId}`);
    if (s.viewId) parts.push(Prisma.sql`EXISTS (SELECT 1 FROM merch_view_designs mv WHERE mv.design_id = d.id AND mv.view_id = ${s.viewId})`);
    if (q.orientation?.length) parts.push(Prisma.sql`d.orientation::text = ANY(${q.orientation}::text[])`);
    if (q.detailLevel?.length) parts.push(Prisma.sql`d.detail_level::text = ANY(${q.detailLevel}::text[])`);
    // Pairing is a couples attribute; age band a kids one. Each is ignored in the other audience.
    if (q.pairing?.length && audience === 'couples') parts.push(Prisma.sql`d.pairing::text = ANY(${q.pairing}::text[])`);
    if (q.ageBand?.length && audience === 'kids') parts.push(Prisma.sql`d.age_band::text = ANY(${q.ageBand}::text[])`);
    if (q.size?.length) {
      parts.push(Prisma.sql`EXISTS (SELECT 1 FROM design_sizes ds JOIN size_options so ON so.id = ds.size_id WHERE ds.design_id = d.id AND so.active AND NOT so.kits_only AND so.code = ANY(${q.size}::text[]))`);
    }
    if (q.medium?.length) {
      parts.push(Prisma.sql`EXISTS (SELECT 1 FROM design_mediums dm JOIN mediums m ON m.id = dm.medium_id WHERE dm.design_id = d.id AND m.active AND m.code = ANY(${q.medium}::text[]))`);
    }
    if (q.q) parts.push(Prisma.sql`bb_design_tsv(d.title, d.description, d.tags) @@ websearch_to_tsquery('english', ${q.q})`);
    return parts;
  }

  async list(q: DesignListQuery): Promise<DesignListResponse> {
    const s = await this.resolveScope(q);
    const audience = s.scope.audience;
    const where = Prisma.join(this.filterSql(q, s, audience), ' AND ');
    const rank = q.q ? Prisma.sql`ts_rank(bb_design_tsv(d.title, d.description, d.tags), websearch_to_tsquery('english', ${q.q}))` : Prisma.sql`0`;
    const order = {
      popular: q.q ? Prisma.sql`rank DESC, popularity DESC, published_at DESC NULLS LAST, id` : Prisma.sql`popularity DESC, published_at DESC NULLS LAST, id`,
      newest: Prisma.sql`published_at DESC NULLS LAST, id`,
      price_asc: Prisma.sql`from_price ASC NULLS LAST, popularity DESC, id`,
      price_desc: Prisma.sql`from_price DESC NULLS LAST, popularity DESC, id`,
    }[q.sort];
    const offset = (q.page - 1) * q.pageSize;

    const rows = await this.prisma.$queryRaw<Array<{ id: string; total: bigint }>>`
      WITH base AS (
        SELECT d.id, d.popularity, d.published_at, ${rank} AS rank,
          (SELECT MIN(so.download_price_cents) FROM design_sizes ds JOIN size_options so ON so.id = ds.size_id AND so.active AND NOT so.kits_only WHERE ds.design_id = d.id) AS from_price
        FROM designs d
        WHERE ${where}
      )
      SELECT id, COUNT(*) OVER () AS total FROM base ORDER BY ${order} LIMIT ${q.pageSize} OFFSET ${offset}`;

    let total = rows.length ? Number(rows[0].total) : 0;
    if (!rows.length && q.page > 1) {
      const [{ n }] = await this.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(*) AS n FROM designs d WHERE ${where}`;
      total = Number(n);
    }

    let otherAudienceTotal: number | null = null;
    if (q.q && !s.collectionId && !s.viewId) {
      const other: CollectionAudience = audience === 'kids' ? 'couples' : 'kids';
      const otherWhere = Prisma.join(this.filterSql(q, s, other), ' AND ');
      const [{ n }] = await this.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(*) AS n FROM designs d WHERE ${otherWhere}`;
      otherAudienceTotal = Number(n);
    }

    return {
      items: await this.summariesByIds(rows.map((r) => r.id), audience),
      page: q.page,
      pageSize: q.pageSize,
      total,
      scope: s.scope,
      otherAudienceTotal,
    };
  }

  // ─── detail ──────────────────────────────────────────────────────────────────
  async detail(slug: string): Promise<DesignDetail> {
    const row = await this.prisma.design.findFirst({
      where: { ...publicDesignWhere(), slug },
      include: {
        ...SUMMARY_INCLUDE,
        collection: { select: { slug: true, name: true } },
        category: { select: { slug: true, name: true } },
        sizes: { include: { size: true } },
        mediums: { include: { medium: true } },
      },
    });
    if (!row) throw notFound();
    const summary = this.toSummary(row);
    const coloured = row.assets.find((a) => a.kind === 'coloured_example');
    const sizes = row.sizes
      .map((s) => s.size)
      .filter((s) => s.active && !s.kitsOnly)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    // CFG-6: kids designs only recommend kids-safe media (the configurator still shows others disabled with a reason).
    const mediums = row.mediums
      .map((m) => m.medium)
      .filter((m) => m.active && (row.audience !== 'kids' || m.kidsSafe))
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const agg = await this.prisma.review.aggregate({ where: { designId: row.id, status: 'approved' }, _avg: { rating: true }, _count: { _all: true } });
    return {
      ...summary,
      description: row.description,
      tags: row.tags,
      status: row.status,
      sizeIds: sizes.map((s) => s.id),
      recommendedMediumIds: mediums.map((m) => m.id),
      colouredExampleUrl: coloured ? this.assets.publicPreviewPath(coloured.id) : null,
      collectionName: row.collection?.name ?? '',
      categoryName: row.category?.name ?? '',
      representation: row.representation,
      sizes: sizes.map((s) => ({
        id: s.id,
        code: s.code,
        label: s.label,
        widthIn: Number(s.widthIn),
        heightIn: Number(s.heightIn),
        aspectRatio: s.aspectRatio,
        basePriceCents: s.basePriceCents,
        downloadPriceCents: s.downloadPriceCents,
        isDefault: s.isDefault,
      })),
      recommendedMediums: mediums.map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        surface: m.surface,
        inkProfile: m.inkProfile,
        kidsSafe: m.kidsSafe,
        surchargeCents: m.surchargeCents,
      })),
      reviewSummary: { average: agg._avg.rating === null ? null : Math.round(agg._avg.rating * 10) / 10, count: agg._count._all },
    };
  }

  /** CAT-8 "more like this": same audience only, same category first, then the rest of the collection. */
  async similar(slug: string, limit = 8): Promise<DesignSummary[]> {
    const d = await this.prisma.design.findFirst({ where: { ...publicDesignWhere(), slug }, select: { id: true, audience: true, categoryId: true, collectionId: true, detailLevel: true } });
    if (!d) throw notFound();
    const base = { ...publicDesignWhere(), audience: d.audience, collectionId: d.collectionId, id: { not: d.id } } satisfies Prisma.DesignWhereInput;
    const sameCat = await this.prisma.design.findMany({ where: { ...base, categoryId: d.categoryId }, orderBy: [{ popularity: 'desc' }, { id: 'asc' }], take: limit, select: { id: true } });
    let ids = sameCat.map((r) => r.id);
    if (ids.length < limit) {
      const more = await this.prisma.design.findMany({ where: { ...base, id: { notIn: [d.id, ...ids] } }, orderBy: [{ popularity: 'desc' }, { id: 'asc' }], take: limit - ids.length, select: { id: true } });
      ids = ids.concat(more.map((r) => r.id));
    }
    return this.summariesByIds(ids, d.audience);
  }

  // ─── home (STO-1) ────────────────────────────────────────────────────────────
  async home(): Promise<HomeResponse> {
    const [banner, customEnabled, featured] = await Promise.all([
      this.settings.get('HOME_BANNER_TEXT'),
      this.settings.get('CUSTOM_OUTLINES_ENABLED'),
      this.prisma.design.findMany({ where: { ...publicDesignWhere(), audience: 'couples' }, orderBy: [{ popularity: 'desc' }, { id: 'asc' }], take: 8, select: { id: true } }),
    ]);
    return {
      banner: banner || null,
      tiles: [
        { key: 'couples', title: 'For two', href: '/couples', available: true },
        { key: 'groups', title: 'For the group', href: '/groups', available: true },
        { key: 'kids', title: 'For little artists', href: '/kids', available: true },
        { key: 'custom', title: 'From your photo', href: '/custom', available: customEnabled },
      ],
      featured: await this.summariesByIds(featured.map((f) => f.id), 'couples'),
    };
  }
}
