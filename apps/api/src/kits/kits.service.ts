import { HttpStatus, Injectable } from '@nestjs/common';
import type { Bundle, Pairing } from '@prisma/client';
import type { BundleKitType, DesignSummary, KitDetail, KitListQuery, KitOption, KitQuote, KitQuoteRequest, KitSummary, PriceBreakdownLine } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { CatalogService } from '../catalog/catalog.service';
import { ApiException } from '../common/api-exception';
import { PricingService, type LoadedDesign, type Viewer } from '../pricing/pricing.service';
import {
  BundleError,
  GroupPackError,
  blocksFor,
  bundleTierPct,
  groupTierPct,
  linePrice,
  priceBundle,
  priceGroupPack,
  spreadCopies,
  supplyFor,
  supplySetsNeeded,
  type PricingCatalog,
  type Selection,
} from '../pricing/pricing-engine';

const DEFAULT_HEAD_COUNT = 8;
const kitTypeLabel: Record<BundleKitType, string> = { full_kit: 'Full kit', outline_only: 'Prints only', download: 'Download' };

/** A resolved kit request: which designs, how many of each, and the kit the request came from. */
export interface ResolvedKit {
  kit: (Bundle & { designIds: string[] }) | null;
  kind: 'couples' | 'group';
  designs: LoadedDesign[];
  copies: number[];
  kitSize: number | null;
  kitSizes: number[];
  headCount: number | null;
  adjustments: KitQuote['adjustments'];
}

interface Picked {
  kitType: BundleKitType;
  sizeId: string;
  mediumId: string | null;
  supplySet: 12 | 24 | null;
  copiesEach: number;
}

/** BUN-2: couples kits come in even sizes, from 2 up to the kit's design count (capped by the kit maximum). */
export function evenKitSizes(designCount: number, max: number): number[] {
  const top = Math.min(designCount, max);
  const sizes: number[] = [];
  for (let n = 2; n <= top; n += 2) sizes.push(n);
  return sizes;
}

/**
 * Kits and bundles (BUN-1..8). Curated kits are read from `bundles`; a build-your-own bundle is a list of designs.
 * Every design is re-checked with PricingService.loadDesign (published, main storefront, never adult) and must be a
 * couples catalog design (BUN-8, CAT-7). Prices come from the pure engine (priceBundle, priceGroupPack).
 */
@Injectable()
export class KitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
    private readonly pricing: PricingService,
  ) {}

  async assertEnabled(): Promise<void> {
    if (!(await this.settings.get('KITS_ENABLED'))) throw new ApiException(HttpStatus.FORBIDDEN, 'kits_disabled', 'Kits are not available right now');
  }

  // ── reads ─────────────────────────────────────────────────────────────────

  private async publishedKits(where: { slug?: string; designId?: string } = {}) {
    return this.prisma.bundle.findMany({
      where: { storefront: 'main', status: 'published', ...(where.slug ? { slug: where.slug } : {}), ...(where.designId ? { designs: { some: { designId: where.designId } } } : {}) },
      include: { designs: { orderBy: { sortOrder: 'asc' }, select: { designId: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  private async summarise(kit: Bundle & { designs: Array<{ designId: string }> }, cat: PricingCatalog, all = false): Promise<KitDetail | null> {
    const designs = await this.catalog.summariesByIds(
      kit.designs.map((d) => d.designId),
      'couples',
    );
    if (kit.kind === 'couples' ? designs.length < 2 : designs.length < 1) return null;
    const kitSizes = kit.kind === 'couples' ? evenKitSizes(designs.length, cat.settings.bundleMaxDesigns) : [];
    let fromPriceCents = 0;
    if (kit.kind === 'couples' && kitSizes.length) {
      // Cheapest way in: the smallest kit size as a download bundle, at a canvas size every one of those designs offers
      // (a sum of each design's own cheapest size could be a price nobody can pay).
      try {
        const first = await Promise.all(designs.slice(0, kitSizes[0]).map((d) => this.pricing.loadDesign(d.id, null)));
        const prices = cat.sizes
          .filter((s) => first.every((d) => d.sizeIds.includes(s.id)))
          .flatMap((s) => {
            try {
              return [priceBundle(cat, { designs: first, sizeId: s.id, mediumId: null, kitType: 'download', supplySet: null, copiesEach: 1, discountPct: kit.discountPct }).totalCents];
            } catch {
              return [];
            }
          });
        fromPriceCents = prices.length ? Math.min(...prices) : 0;
      } catch {
        fromPriceCents = 0;
      }
    } else if (cat.sizes.length) {
      // Group kits: 2 people, prints only, at the cheapest size.
      fromPriceCents = Math.min(...cat.sizes.map((s) => s.basePriceCents)) * 2;
    }
    const maxSavingPct =
      kit.kind === 'couples'
        ? (kit.discountPct ?? bundleTierPct(cat.settings, kitSizes[kitSizes.length - 1] ?? 2))
        : groupTierPct(cat.settings, cat.settings.maxCopies);
    return {
      id: kit.id,
      slug: kit.slug,
      name: kit.name,
      description: kit.description,
      kind: kit.kind,
      pairing: kit.pairing,
      designCount: designs.length,
      kitSizes,
      categorySlugs: [...new Set(designs.map((d) => d.categorySlug))],
      designs: all ? designs : designs.slice(0, 4),
      fromPriceCents,
      maxSavingPct,
    };
  }

  async list(q: KitListQuery): Promise<KitSummary[]> {
    await this.assertEnabled();
    const cat = await this.pricing.catalog('kits');
    const kits = (await this.publishedKits()).filter((k) => (!q.kind || k.kind === q.kind) && (!q.pairing || k.pairing === q.pairing));
    const out: KitSummary[] = [];
    for (const k of kits) {
      const s = await this.summarise(k, cat);
      if (s && (!q.category || s.categorySlugs.includes(q.category))) out.push(s);
    }
    return out;
  }

  async detail(slug: string): Promise<KitDetail> {
    await this.assertEnabled();
    const [kit] = await this.publishedKits({ slug });
    const s = kit ? await this.summarise(kit, await this.pricing.catalog('kits'), true) : null;
    if (!s) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', "We can't find that kit");
    return s;
  }

  /** "Part of these kits" on the design page. */
  async forDesign(designId: string): Promise<KitSummary[]> {
    if (!(await this.settings.get('KITS_ENABLED'))) return [];
    // CAT-7: only for a public couples design. A design moved to kids (or unpublished) lists no kits, whatever rows remain.
    if (!(await this.catalog.summariesByIds([designId], 'couples')).length) return [];
    const cat = await this.pricing.catalog('kits');
    const out: KitSummary[] = [];
    for (const k of await this.publishedKits({ designId })) {
      const s = await this.summarise(k, cat);
      if (s) out.push(s);
    }
    return out;
  }

  // ── resolve + quote ───────────────────────────────────────────────────────

  async resolve(req: KitQuoteRequest, viewer: Viewer | null, cat: PricingCatalog): Promise<ResolvedKit> {
    const adjustments: KitQuote['adjustments'] = [];
    const load = async (id: string) => {
      const d = await this.pricing.loadDesign(id, viewer);
      if (d.audience !== 'couples' || d.isCustom) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'couples_only', 'Kits hold couples designs only');
      return d;
    };
    if (!req.kitSlug) {
      const ids = [...new Set(req.designIds ?? [])];
      if (ids.length < 2) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'bundle_too_small', 'Choose at least 2 designs');
      if (ids.length > cat.settings.bundleMaxDesigns) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'bundle_too_large', `A bundle holds up to ${cat.settings.bundleMaxDesigns} designs`);
      // Ids and slugs both resolve, so de-duplicate on the loaded design.
      const designs = [...new Map((await Promise.all(ids.map(load))).map((d) => [d.id, d] as const)).values()];
      if (designs.length < 2) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'bundle_too_small', 'Choose at least 2 different designs');
      return { kit: null, kind: 'couples', designs, copies: designs.map(() => 1), kitSize: designs.length, kitSizes: [designs.length], headCount: null, adjustments };
    }
    const [row] = await this.publishedKits({ slug: req.kitSlug });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', "We can't find that kit");
    // A design retired since the kit was curated drops out of the kit quietly; the rest stay in curator order.
    const designs: LoadedDesign[] = [];
    for (const { designId } of row.designs) {
      try {
        designs.push(await load(designId));
      } catch {
        /* not purchasable any more */
      }
    }
    const kit = { ...row, designIds: row.designs.map((d) => d.designId) };
    if (row.kind === 'group') {
      if (!designs.length) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', "We can't find that kit");
      let headCount = req.headCount ?? DEFAULT_HEAD_COUNT;
      if (headCount > cat.settings.maxCopies) {
        throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'events_form_required', `For more than ${cat.settings.maxCopies} people, tell us about your event`, {
          maxCopies: cat.settings.maxCopies,
          eventsForm: '/groups/events',
        });
      }
      headCount = Math.max(2, headCount);
      const copies = spreadCopies(headCount, designs.length);
      return { kit, kind: 'group', designs: designs.slice(0, copies.length), copies, kitSize: null, kitSizes: [], headCount, adjustments };
    }
    const kitSizes = evenKitSizes(designs.length, cat.settings.bundleMaxDesigns);
    if (!kitSizes.length) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', "We can't find that kit");
    let kitSize = req.kitSize ?? kitSizes[0];
    if (!kitSizes.includes(kitSize)) {
      const snapped = [...kitSizes].reverse().find((n) => n <= kitSize) ?? kitSizes[0];
      adjustments.push({ field: 'kitSize', message: `This kit comes in ${kitSizes.join(', ')} designs; showing ${snapped}.` });
      kitSize = snapped;
    }
    const chosen = designs.slice(0, kitSize);
    return { kit, kind: 'couples', designs: chosen, copies: chosen.map(() => 1), kitSize, kitSizes, headCount: null, adjustments };
  }

  /** Blocks for every design of the kit with one selection (same size, medium, format for all). */
  private blocked(cat: PricingCatalog, r: ResolvedKit, p: Picked): string | null {
    for (const [i, d] of r.designs.entries()) {
      const sel: Selection = {
        designId: d.id,
        sizeId: p.sizeId,
        mediumId: p.kitType === 'download' ? null : p.mediumId,
        // Group kit prints are outline prints with shared supplies on the parent (as group packs).
        kitType: r.kind === 'group' ? 'outline_only' : p.kitType,
        supplySet: r.kind === 'couples' && p.kitType === 'full_kit' ? p.supplySet : null,
        copies: r.kind === 'group' ? r.copies[i] : p.kitType === 'download' ? 1 : p.copiesEach,
        addOnIds: [],
        addOns: [],
        extraSupplySets: 0,
      };
      const blocks = blocksFor(cat, d, sel);
      if (blocks.length) return r.designs.length > 1 ? `${d.title}: ${blocks[0].reason}` : blocks[0].reason;
    }
    if (p.kitType === 'full_kit') {
      const set = supplyFor(cat, r.designs[0], p.mediumId, p.supplySet);
      if (!set) return 'No supply set for this medium';
      const needed = r.kind === 'group' ? supplySetsNeeded(cat.settings, r.headCount ?? 2) : 1;
      if (set.stock < needed) return 'Supply set sold out. Try Prints only';
    }
    return null;
  }

  private priceOf(cat: PricingCatalog, r: ResolvedKit, p: Picked) {
    if (r.kind === 'group') {
      if (p.kitType === 'download') throw new BundleError('group_no_download', 'Group kits are printed');
      return {
        kind: 'group' as const,
        gp: priceGroupPack(cat, {
          headCount: r.headCount ?? 2,
          sizeId: p.sizeId,
          mediumId: p.mediumId!,
          kitType: p.kitType,
          supplySet: p.kitType === 'full_kit' ? (p.supplySet ?? 12) : null,
          designs: r.designs.map((design, i) => ({ design, copies: r.copies[i] })),
        }),
      };
    }
    return {
      kind: 'couples' as const,
      bp: priceBundle(cat, {
        designs: r.designs,
        sizeId: p.sizeId,
        mediumId: p.kitType === 'download' ? null : p.mediumId,
        kitType: p.kitType,
        supplySet: p.kitType === 'full_kit' ? (p.supplySet ?? 12) : null,
        copiesEach: p.copiesEach,
        discountPct: r.kit?.discountPct ?? null,
      }),
    };
  }

  private totalOf(cat: PricingCatalog, r: ResolvedKit, p: Picked): number | null {
    if (this.blocked(cat, r, p)) return null;
    try {
      const x = this.priceOf(cat, r, p);
      return x.kind === 'group' ? x.gp.totalCents : x.bp.totalCents;
    } catch (e) {
      if (e instanceof BundleError || e instanceof GroupPackError) return null;
      throw e;
    }
  }

  async quote(req: KitQuoteRequest, viewer: Viewer | null): Promise<{ quote: KitQuote; resolved: ResolvedKit; picked: Picked }> {
    await this.assertEnabled();
    const cat = await this.pricing.catalog('kits');
    const r = await this.resolve(req, viewer, cat);
    const adjustments = [...r.adjustments];
    // BUN-4/BUN-5: build-your-own bundles are art only (prints or downloads); group kits are printed.
    const kitTypes: BundleKitType[] = r.kind === 'group' ? ['full_kit', 'outline_only'] : r.kit ? ['full_kit', 'outline_only', 'download'] : ['outline_only', 'download'];
    let kitType: BundleKitType = req.kitType;
    if (!kitTypes.includes(kitType)) {
      adjustments.push({ field: 'kitType', message: r.kind === 'group' ? 'Group kits are printed and shipped.' : 'Build-your-own bundles are art only: prints or downloads.' });
      kitType = kitTypes[0];
    }
    const offered = cat.sizes.filter((s) => r.designs.every((d) => d.sizeIds.includes(s.id)));
    const requestedSize = cat.sizes.find((s) => s.id === req.sizeId || s.code === req.sizeId);
    const defaultSize = offered.find((s) => s.isDefault) ?? offered[0];
    if (!defaultSize) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', 'These designs have no canvas size in common');
    const requestedMedium = cat.mediums.find((m) => m.id === req.mediumId || m.code === req.mediumId);
    const recommended = r.designs.flatMap((d) => d.recommendedMediumIds);
    const mediumOrder = [...cat.mediums].sort((a, b) => Number(recommended.includes(b.id)) - Number(recommended.includes(a.id)) || a.sortOrder - b.sortOrder);
    const base = (over: Partial<Picked>): Picked => ({
      kitType,
      sizeId: requestedSize?.id ?? defaultSize.id,
      mediumId: kitType === 'download' ? null : (requestedMedium?.id ?? mediumOrder[0]?.id ?? null),
      supplySet: req.supplySet ?? 12,
      copiesEach: r.kind === 'couples' && kitType !== 'download' ? req.copiesEach : 1,
      ...over,
    });

    // Resolve one field at a time, keeping the request where it is allowed (CFG-2: disabled with a reason).
    const fixSet = (p: Picked): Picked => (p.kitType === 'full_kit' && !supplyFor(cat, r.designs[0], p.mediumId, p.supplySet) ? { ...p, supplySet: 12 } : p);
    const ok = (p: Picked) => !this.blocked(cat, r, fixSet(p));
    const withMedium = (p: Picked): Picked | null => {
      if (p.kitType === 'download') return ok(p) ? p : null;
      const order = [...(requestedMedium ? [requestedMedium] : []), ...mediumOrder.filter((m) => m.id !== requestedMedium?.id)];
      const m = order.find((x) => ok({ ...p, mediumId: x.id }));
      return m ? fixSet({ ...p, mediumId: m.id }) : null;
    };
    let picked = base({});
    if (requestedSize && !offered.some((s) => s.id === requestedSize.id)) {
      adjustments.push({ field: 'size', message: `${requestedSize.label} isn't offered for every design in this kit.` });
      picked.sizeId = defaultSize.id;
    }
    const first = withMedium(picked);
    if (first) picked = first;
    else {
      // The size doesn't work for some design with any medium: try the other sizes, then the art-only format.
      const tries = [...offered.map((s) => ({ ...picked, sizeId: s.id })), ...offered.map((s) => ({ ...picked, sizeId: s.id, kitType: 'outline_only' as const }))];
      const fixed = tries.map(withMedium).find((x): x is Picked => x !== null);
      if (!fixed) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', this.blocked(cat, r, picked) ?? 'This kit is not available right now');
      adjustments.push({
        field: fixed.kitType !== picked.kitType ? 'kitType' : 'size',
        message: `${this.blocked(cat, r, fixSet(picked))}. Changed to ${fixed.kitType !== picked.kitType ? 'Prints only' : cat.sizes.find((s) => s.id === fixed.sizeId)?.label}.`,
      });
      picked = fixed;
    }
    if (req.supplySet && picked.kitType === 'full_kit' && picked.supplySet !== req.supplySet) {
      adjustments.push({ field: 'supplySet', message: `A ${req.supplySet}-colour set isn't available for this medium.` });
    }
    if (requestedMedium && picked.mediumId && picked.mediumId !== requestedMedium.id && picked.kitType !== 'download') {
      adjustments.push({ field: 'medium', message: `${requestedMedium.name} isn't available here for every design.` });
    }

    const option = (value: string, label: string, p: Picked): KitOption => {
      const reason = this.blocked(cat, r, p);
      const price = reason ? null : this.totalOf(cat, r, p);
      return { value, label, allowed: price !== null, reason: reason ?? (price === null ? 'Not available' : null), priceCents: price };
    };
    const options: KitQuote['options'] = {
      kitType: kitTypes.map((k) => option(k, kitTypeLabel[k], fixSet({ ...picked, kitType: k, mediumId: k === 'download' ? null : (picked.mediumId ?? mediumOrder[0]?.id ?? null), copiesEach: k === 'download' ? 1 : req.copiesEach }))),
      kitSize: r.kitSizes.length > 1 || r.kit ? r.kitSizes.map((n) => ({ value: String(n), label: `${n} designs`, allowed: true, reason: null, priceCents: null })) : [],
      size: cat.sizes.map((s) =>
        offered.some((o) => o.id === s.id) ? option(s.id, s.label, { ...picked, sizeId: s.id }) : { value: s.id, label: s.label, allowed: false, reason: 'Not offered for every design in this kit', priceCents: null },
      ),
      medium: picked.kitType === 'download' ? [] : cat.mediums.map((m) => option(m.id, m.name, fixSet({ ...picked, mediumId: m.id }))),
      supplySet: picked.kitType === 'full_kit' ? ([12, 24] as const).filter((n) => supplyFor(cat, r.designs[0], picked.mediumId, n)?.setSize === n).map((n) => option(String(n), `${n} colours`, { ...picked, supplySet: n })) : [],
    };

    let priced: ReturnType<KitsService['priceOf']>;
    try {
      priced = this.priceOf(cat, r, picked);
    } catch (e) {
      if (e instanceof BundleError || e instanceof GroupPackError) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', e.message);
      throw e;
    }
    const summaries = new Map((await this.catalog.summariesByIds(r.designs.map((d) => d.id), 'couples')).map((s) => [s.id, s]));
    const size = cat.sizes.find((s) => s.id === picked.sizeId)!;
    const medium = cat.mediums.find((m) => m.id === picked.mediumId);
    const set = picked.kitType === 'full_kit' ? supplyFor(cat, r.designs[0], picked.mediumId, picked.supplySet) : undefined;
    const breakdown: PriceBreakdownLine[] = [];
    let designs: KitQuote['designs'];
    let totalCents: number;
    let separateCents: number;
    let savingPct: number;
    let nextTier: KitQuote['nextTier'] = null;
    let supplies: KitQuote['supplies'] = null;
    if (priced.kind === 'couples') {
      const bp = priced.bp;
      designs = bp.children.map((c) => ({ design: summaries.get(c.designId)!, copies: c.copies, artCents: c.artCents, lineCents: c.lineCents }));
      const art = bp.children.reduce((n, c) => n + c.artCents, 0);
      const fmt = picked.kitType === 'download' ? 'downloads' : `prints${picked.copiesEach > 1 ? `, ${picked.copiesEach} of each` : ''}`;
      breakdown.push({ label: `${bp.designCount} designs, ${size.label} ${fmt}`, cents: art });
      if (bp.tierPct > 0) breakdown.push({ label: `Kit saving (${bp.tierPct}% off the art)`, cents: bp.children.reduce((n, c) => n + c.lineCents, 0) - art });
      if (bp.supplySets && set) {
        breakdown.push({ label: `${set.name} (shared)`, cents: bp.parentCents });
        supplies = { name: set.name, count: bp.supplySets, unitCents: bp.supplySetUnitCents };
      }
      ({ totalCents, separateCents, tierPct: savingPct, nextTier } = bp);
    } else {
      const gp = priced.gp;
      designs = gp.children.map((c, i) => {
        const artCents = linePrice(cat, r.designs[i], { designId: r.designs[i].id, sizeId: size.id, mediumId: picked.mediumId, kitType: 'outline_only', supplySet: null, copies: c.copies, addOnIds: [], addOns: [], extraSupplySets: 0 }, c.copies).cents;
        return { design: summaries.get(c.designId)!, copies: c.copies, artCents, lineCents: c.lineCents };
      });
      const art = designs.reduce((n, d) => n + d.artCents, 0);
      breakdown.push({ label: `Prints for ${r.headCount} people, ${size.label}`, cents: art });
      const kids = designs.reduce((n, d) => n + d.lineCents, 0);
      if (kids !== art) breakdown.push({ label: `Group saving (${gp.tierPct}% off the prints)`, cents: kids - art });
      if (gp.supplySets && set) {
        breakdown.push({ label: `${set.name} x ${gp.supplySets} (one per ${cat.settings.copiesPerSupplySet} people)`, cents: gp.parentCents });
        supplies = { name: set.name, count: gp.supplySets, unitCents: gp.supplySetUnitCents };
      }
      totalCents = gp.totalCents;
      savingPct = gp.tierPct;
      separateCents = r.designs.reduce(
        (n, d, i) =>
          n +
          linePrice(cat, d, { designId: d.id, sizeId: size.id, mediumId: picked.mediumId, kitType: picked.kitType, supplySet: picked.kitType === 'full_kit' ? (picked.supplySet ?? 12) : null, copies: r.copies[i], addOnIds: [], addOns: [], extraSupplySets: 0 }).cents,
        0,
      );
    }
    const quote: KitQuote = {
      kitSlug: r.kit?.slug ?? null,
      kind: r.kind,
      selection: { kitType: picked.kitType, kitSize: r.kitSize, headCount: r.headCount, sizeId: picked.sizeId, mediumId: picked.mediumId, supplySet: picked.kitType === 'full_kit' ? picked.supplySet : null, copiesEach: picked.copiesEach },
      adjustments,
      options,
      designs,
      supplies,
      breakdown,
      savingPct,
      totalCents,
      separateCents,
      savingCents: Math.max(0, separateCents - totalCents),
      nextTier: r.kit ? null : nextTier,
      surface: medium && picked.kitType !== 'download' ? medium.surface : null,
      maxHeadCount: cat.settings.maxCopies,
      maxDesigns: cat.settings.bundleMaxDesigns,
    };
    return { quote, resolved: r, picked };
  }

  /** BUN-7 helper for admin and tests: the pairing shared by every design, or null for a mix. */
  static sharedPairing(pairings: Pairing[]): Pairing | null {
    const set = new Set(pairings);
    return set.size === 1 ? [...set][0] : null;
  }
}

export type { DesignSummary };
