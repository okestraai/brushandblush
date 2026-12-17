import { HttpStatus, Injectable } from '@nestjs/common';
import { canReadDesign, isAdultRating, type CollectionAudience, type DesignRating, type QuoteRequest, type QuoteResponse, type UserRole } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApiException } from '../common/api-exception';
import { buildQuote, defaultSelection, scopeCatalog, type PricingCatalog, type PricingDesign, type Selection, type SizeScope } from './pricing-engine';

export interface LoadedDesign extends PricingDesign {
  slug: string;
  title: string;
  rating: DesignRating;
  status: string;
  collectionId: string | null;
  storefront: string;
  ownerUserId: string | null;
}

export interface Viewer {
  userId: string;
  role: UserRole;
}

/**
 * Loads the price list (sizes, mediums, supplies, rules from the DB; surcharges and tiers from settings) and the
 * design, then runs the pure engine. Every amount is ADM-6 editable; nothing here is a hard-coded price.
 */
@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** SIZE-2: `single` (default) leaves out kits-only sizes; kits and art bundles ask for `kits`. */
  async catalog(scope: SizeScope = 'single'): Promise<PricingCatalog> {
    const [sizes, mediums, supplies, rules, s] = await Promise.all([
      this.prisma.sizeOption.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.medium.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.supplyItem.findMany({ where: { active: true } }),
      this.prisma.compatibilityRule.findMany(),
      this.pricingSettings(),
    ]);
    return scopeCatalog({
      sizes: sizes.map((z) => ({
        id: z.id,
        code: z.code,
        label: z.label,
        widthIn: Number(z.widthIn),
        heightIn: Number(z.heightIn),
        basePriceCents: z.basePriceCents,
        downloadPriceCents: z.downloadPriceCents,
        additionalCopyCents: z.additionalCopyCents,
        isDefault: z.isDefault,
        sortOrder: z.sortOrder,
        kitsOnly: z.kitsOnly,
      })),
      mediums: mediums.map((m) => ({ id: m.id, code: m.code, name: m.name, surface: m.surface, inkProfile: m.inkProfile, kidsSafe: m.kidsSafe, surchargeCents: m.surchargeCents, sortOrder: m.sortOrder })),
      supplies: supplies.map((x) => ({ id: x.id, mediumId: x.mediumId, kind: x.kind, name: x.name, sku: x.sku, setSize: x.setSize, stock: x.stock, priceCents: x.priceCents, kidsSafe: x.kidsSafe, fitsSizeId: x.fitsSizeId })),
      rules: rules.map((r) => ({ sizeId: r.sizeId, mediumId: r.mediumId, detailLevel: r.detailLevel, audience: r.audience, format: r.format, kitType: r.kitType, allowed: r.allowed, reasonCode: r.reasonCode, reason: r.reason })),
      settings: s,
    }, scope);
  }

  async pricingSettings(): Promise<PricingCatalog['settings']> {
    const g = <K extends Parameters<SettingsService['get']>[0]>(k: K) => this.settings.get(k);
    const [customSurchargeCents, customDownloadCents, t1, p1, t2, p2, t3, p3, copiesPerSupplySet, maxCopies] = await Promise.all([
      g('CUSTOM_SURCHARGE_CENTS'),
      g('CUSTOM_DOWNLOAD_CENTS'),
      g('GROUP_TIER1_COPIES'),
      g('GROUP_TIER1_PCT'),
      g('GROUP_TIER2_COPIES'),
      g('GROUP_TIER2_PCT'),
      g('GROUP_TIER3_COPIES'),
      g('GROUP_TIER3_PCT'),
      g('COPIES_PER_SUPPLY_SET'),
      g('MAX_COPIES'),
    ]);
    const [b1, bp1, b2, bp2, b3, bp3, bundleMax] = await Promise.all([
      g('BUNDLE_TIER1_DESIGNS'),
      g('BUNDLE_TIER1_PCT'),
      g('BUNDLE_TIER2_DESIGNS'),
      g('BUNDLE_TIER2_PCT'),
      g('BUNDLE_TIER3_DESIGNS'),
      g('BUNDLE_TIER3_PCT'),
      g('BUNDLE_MAX_DESIGNS'),
    ]);
    const tiers = [
      { minCopies: t1 as number, pct: p1 as number },
      { minCopies: t2 as number, pct: p2 as number },
      { minCopies: t3 as number, pct: p3 as number },
    ].sort((a, b) => a.minCopies - b.minCopies);
    return {
      customSurchargeCents: customSurchargeCents as number,
      customDownloadCents: customDownloadCents as number,
      groupTiers: tiers,
      bundleTiers: [
        { minDesigns: b1 as number, pct: bp1 as number },
        { minDesigns: b2 as number, pct: bp2 as number },
        { minDesigns: b3 as number, pct: bp3 as number },
      ].sort((a, b) => a.minDesigns - b.minDesigns),
      bundleMaxDesigns: bundleMax as number,
      copiesPerSupplySet: copiesPerSupplySet as number,
      maxCopies: maxCopies as number,
    };
  }

  /**
   * A design the viewer may buy: published catalog designs on `main`, or the viewer's own custom design.
   * Adult ratings are never purchasable (PAY-3), even though the DB can't hold them in the MVP.
   * Anything else is a plain 404.
   */
  async loadDesign(idOrSlug: string, viewer: Viewer | null): Promise<LoadedDesign> {
    const design = await this.prisma.design.findFirst({
      where: { OR: [{ id: idOrSlug }, { storefront: 'main', slug: idOrSlug }] },
      include: { sizes: true, mediums: true },
    });
    if (!design || !this.isPurchasable(design, viewer)) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', "We can't find that design");
    return this.toPricingDesign(design);
  }

  isPurchasable(
    design: { storefront: string; status: string; isCustom: boolean; ownerUserId: string | null; rating: DesignRating; publishedAt: Date | null; scheduledAt: Date | null; retiredAt: Date | null },
    viewer: Viewer | null,
  ): boolean {
    if (design.storefront !== 'main' || isAdultRating(design.rating)) return false;
    // canReadDesign checks status and the publish/schedule/retire timestamps; a custom design is bought only by its owner.
    if (!canReadDesign(design as Parameters<typeof canReadDesign>[0], viewer)) return false;
    return !design.isCustom || (viewer?.userId === design.ownerUserId && design.status !== 'retired');
  }

  toPricingDesign(design: {
    id: string;
    slug: string;
    title: string;
    rating: DesignRating;
    status: string;
    audience: CollectionAudience;
    detailLevel: PricingDesign['detailLevel'];
    isCustom: boolean;
    collectionId: string | null;
    storefront: string;
    ownerUserId: string | null;
    sizes: Array<{ sizeId: string }>;
    mediums: Array<{ mediumId: string }>;
  }): LoadedDesign {
    return {
      id: design.id,
      slug: design.slug,
      title: design.title,
      rating: design.rating,
      status: design.status,
      audience: design.audience,
      detailLevel: design.detailLevel,
      isCustom: design.isCustom,
      collectionId: design.collectionId,
      storefront: design.storefront,
      ownerUserId: design.ownerUserId,
      sizeIds: design.sizes.map((s) => s.sizeId),
      recommendedMediumIds: design.mediums.map((m) => m.mediumId),
    };
  }

  /** Resolve request fields (ids or codes) onto the design's defaults. */
  resolveSelection(cat: PricingCatalog, design: PricingDesign, req: QuoteRequest): Selection {
    const size = req.sizeId ? cat.sizes.find((s) => s.id === req.sizeId || s.code === req.sizeId) : undefined;
    const medium = req.mediumId ? cat.mediums.find((m) => m.id === req.mediumId || m.code === req.mediumId) : undefined;
    return defaultSelection(cat, design, {
      sizeId: size?.id,
      mediumId: medium?.id,
      kitType: req.kitType,
      supplySet: req.supplySet ?? undefined,
      copies: req.copies,
      addOnIds: req.addOnIds,
      addOns: req.addOns,
      extraSupplySets: req.extraSupplySets,
    });
  }

  async quote(idOrSlug: string, req: QuoteRequest, viewer: Viewer | null): Promise<QuoteResponse> {
    const [design, cat] = await Promise.all([this.loadDesign(idOrSlug, viewer), this.catalog()]);
    return buildQuote(cat, design, this.resolveSelection(cat, design, req), req.touched);
  }
}
