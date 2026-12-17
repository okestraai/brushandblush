import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type Redis from 'ioredis';
import {
  formatCents,
  type AddCartItemRequest,
  type AddCartItemsRequest,
  type AddOnPick,
  type CartDto,
  type CartLine,
  type CartPreviewRequest,
  type CartPromo,
  type GroupPackRequest,
  type AddKitRequest,
  isChildLine,
  isParentLine,
  type SupplyChoice,
  type SupplyPrompt,
  type UpdateCartItemRequest,
} from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { REDIS } from '../redis/redis.module';
import { ApiException } from '../common/api-exception';
import { PricingService, type LoadedDesign, type Viewer } from '../pricing/pricing.service';
import { AssetService } from '../assets/asset.service';
import { KitsService } from '../kits/kits.service';
import {
  addOnById,
  addOnsOf,
  blocksFor,
  EXTRA_SETS_MAX,
  GroupPackError,
  BundleError,
  linePrice,
  priceBundle,
  priceGroupPack,
  scopeCatalog,
  supplyFor,
  supplySavingCents,
  supplySetsNeeded,
  supplySetsFor,
  type PricingCatalog,
  type Selection,
} from '../pricing/pricing-engine';

export const CART_COOKIE = 'bb_cart';

type CartRow = Prisma.CartGetPayload<{ include: { items: true } }>;
type ItemRow = CartRow['items'][number];

export interface CartIdentity {
  userId: string | null;
  guestToken: string | null;
}

interface ComputedCart {
  dto: CartDto;
  /** Line ids with their current price, for accepting prices. */
  currentPrices: Map<string, number>;
  catalog: PricingCatalog;
  designs: Map<string, LoadedDesign & { retiredAt: Date | null }>;
  cart: CartRow | null;
  promoId: string | null;
}

const EMPTY_TOTALS = { subtotalCents: 0, discountCents: 0, supplySavingCents: 0, totalBeforeShippingCents: 0, shippedSubtotalCents: 0, downloadSubtotalCents: 0 };
const PROMO_ATTEMPTS_PER_MINUTE = 10;

/**
 * CHK-1 cart: signed-in carts by user; guests by an opaque 30-day cookie. Every read recomputes prices and line
 * statuses on the server (CHK-8, EC-CART-07: last write wins per line, totals always fresh), applies the promo
 * (CHK-5) and the per-medium supply de-dup answer (CFG-5).
 */
@Injectable()
export class CartService {
  private readonly logger = new Logger('CartService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly settings: SettingsService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly assets: AssetService,
    private readonly kits: KitsService,
  ) {}

  // ── identity and persistence ────────────────────────────────────────────────

  async guestTtlDays(): Promise<number> {
    return this.settings.get('CART_GUEST_TTL_DAYS');
  }

  private async findCart(id: CartIdentity): Promise<CartRow | null> {
    if (id.userId) return this.prisma.cart.findFirst({ where: { storefront: 'main', userId: id.userId }, include: { items: true }, orderBy: { createdAt: 'asc' } });
    if (id.guestToken) {
      return this.prisma.cart.findFirst({
        where: { storefront: 'main', guestToken: id.guestToken, userId: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        include: { items: true },
      });
    }
    return null;
  }

  /** Returns the cart, creating it on first write. `newGuestToken` is set when the caller must set the cookie. */
  async ensureCart(id: CartIdentity): Promise<{ cart: CartRow; newGuestToken: string | null }> {
    const found = await this.findCart(id);
    if (found) {
      if (!id.userId) await this.touchGuest(found.id);
      return { cart: found, newGuestToken: null };
    }
    const token = id.userId ? null : randomBytes(24).toString('base64url');
    const cart = await this.prisma.cart.create({
      data: { storefront: 'main', userId: id.userId, guestToken: token, expiresAt: id.userId ? null : new Date(Date.now() + (await this.guestTtlDays()) * 86_400_000) },
      include: { items: true },
    });
    return { cart, newGuestToken: token };
  }

  private async touchGuest(cartId: string): Promise<void> {
    await this.prisma.cart.update({ where: { id: cartId }, data: { expiresAt: new Date(Date.now() + (await this.guestTtlDays()) * 86_400_000) } });
  }

  /**
   * EC-SS-06 / CHK-1: on a signed-in request that still carries a guest cookie, fold the guest cart into the
   * account cart (same configuration -> copies added) and drop the guest cart. Never crosses storefronts.
   */
  async mergeGuestIntoUser(userId: string, guestToken: string | null): Promise<boolean> {
    if (!guestToken) return false;
    const guest = await this.prisma.cart.findFirst({ where: { storefront: 'main', guestToken, userId: null }, include: { items: true } });
    if (!guest) return false;
    if (guest.items.length === 0) {
      await this.prisma.cart.delete({ where: { id: guest.id } });
      return false;
    }
    const { cart } = await this.ensureCart({ userId, guestToken: null });
    try {
      const catalog = await this.pricing.catalog();
      const viewer: Viewer = { userId, role: 'customer' };
      const designs = new Map<string, LoadedDesign | null>();
      const designOf = async (id: string) => {
        if (!designs.has(id)) designs.set(id, await this.pricing.loadDesign(id, viewer).catch(() => null));
        return designs.get(id) ?? null;
      };
      // S3-2: merge against a working copy, so two guest lines matching one account line both add up (nothing is
      // overwritten). S2-1: a merge that would break a limit (copies, extra sets 0..10, add-on limits, stock) keeps the
      // guest line as its own line instead, exactly as adding it would (plan()).
      const working = cart.items.map((i) => ({ ...i }));
      const updates = new Map<string, ItemRow>();
      const moves: string[] = [];
      const drops: string[] = [];
      for (const item of guest.items.filter((i) => i.lineType === 'single')) {
        const same = working.find((c) => c.lineType === 'single' && sameConfig(c, keyOfRow(item)));
        if (same && same.kitType === 'download') {
          drops.push(item.id); // one file is enough
          continue;
        }
        const design = same ? await designOf(same.designId) : null;
        if (same && design) {
          const merged: Selection = {
            ...selectionOf(same),
            copies: same.quantity + item.quantity,
            addOns: mergePicks(picksOf(same), picksOf(item)),
            extraSupplySets: (same.extraSupplySets ?? 0) + (item.extraSupplySets ?? 0),
          };
          if (merged.copies <= catalog.settings.maxCopies && merged.extraSupplySets <= EXTRA_SETS_MAX && blocksFor(catalog, design, merged).length === 0) {
            Object.assign(same, selectionRow(merged), { unitPriceCents: linePrice(catalog, design, merged).cents });
            updates.set(same.id, same);
            drops.push(item.id);
            continue;
          }
        }
        moves.push(item.id);
        working.push({ ...item, cartId: cart.id });
      }
      await this.prisma.$transaction(async (tx) => {
        for (const row of updates.values()) await tx.cartItem.update({ where: { id: row.id }, data: rowData(row) });
        if (moves.length) await tx.cartItem.updateMany({ where: { id: { in: moves } }, data: { cartId: cart.id } });
        if (drops.length) await tx.cartItem.deleteMany({ where: { id: { in: drops } } });
        // Group packs and kits move whole (parent + children).
        await tx.cartItem.updateMany({ where: { cartId: guest.id, lineType: { in: ['group_pack', 'group_pack_child', 'bundle', 'bundle_child'] } }, data: { cartId: cart.id } });
        await tx.cart.delete({ where: { id: guest.id } });
      });
      return true;
    } catch (e) {
      // Never fail a signed-in request over the merge: the guest cart stays as it was (it expires on its own).
      this.logger.warn(`guest cart merge failed for cart ${guest.id}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  // ── reads ───────────────────────────────────────────────────────────────────

  async get(id: CartIdentity, opts: { email?: string; viewer: Viewer | null }): Promise<ComputedCart> {
    return this.compute(await this.findCart(id), opts);
  }

  async compute(cart: CartRow | null, opts: { email?: string; viewer: Viewer | null; draftIds?: Set<string> }): Promise<ComputedCart> {
    // SIZE-2: kit lines may use kits-only sizes; single lines and builder group packs are priced without them.
    const catalog = await this.pricing.catalog('kits');
    const singleCat = scopeCatalog(catalog, 'single');
    const maxCopies = catalog.settings.maxCopies;
    if (!cart || cart.items.length === 0) {
      return {
        dto: { id: cart?.id ?? null, lines: [], supplyPrompts: [], promo: null, totals: { ...EMPTY_TOTALS }, itemCount: 0, hasShipped: false, hasDownload: false, checkoutBlocked: false, blockers: [], maxCopies, merged: false, updatedAt: cart?.updatedAt.toISOString() ?? null },
        currentPrices: new Map(),
        catalog,
        designs: new Map(),
        cart,
        promoId: null,
      };
    }
    const designRows = await this.prisma.design.findMany({ where: { id: { in: [...new Set(cart.items.map((i) => i.designId))] } }, include: { sizes: true, mediums: true, assets: { where: { kind: 'preview' }, orderBy: { createdAt: 'asc' }, take: 1 } } });
    const designs = new Map(designRows.map((d) => [d.id, { ...this.pricing.toPricingDesign(d), retiredAt: d.retiredAt }]));
    const purchasable = new Map(designRows.map((d) => [d.id, this.pricing.isPurchasable(d, opts.viewer ?? (d.ownerUserId ? { userId: cart.userId ?? '', role: 'customer' } : null))]));
    // Thumbnails: catalog previews are public; a custom design's preview is private, so only its owner's cart gets a
    // short-lived signed URL (never the public preview path).
    const thumbs = new Map<string, string | null>();
    for (const d of designRows) {
      const a = d.assets[0];
      if (!a) thumbs.set(d.id, null);
      else if (!d.isCustom) thumbs.set(d.id, a.container === 'previews' ? this.assets.publicPreviewPath(a.id) : null);
      else thumbs.set(d.id, purchasable.get(d.id) ? (await this.assets.signPrivate(a.container as Parameters<AssetService['signPrivate']>[0], a.storageKey, { ttlSeconds: 3600 })).url : null);
    }
    const currentPrices = new Map<string, number>();
    // BUN-1: kit names for kit and group-pack lines that came from a curated kit.
    const kitIds = [...new Set(cart.items.map((i) => i.bundleId).filter((x): x is string => !!x))];
    const kitRows = new Map((kitIds.length ? await this.prisma.bundle.findMany({ where: { id: { in: kitIds } } }) : []).map((b) => [b.id, b]));
    const kitOf = (item: ItemRow): CartLine['kit'] => {
      const k = item.bundleId ? kitRows.get(item.bundleId) : undefined;
      if (k) return { id: k.id, slug: k.slug, name: k.name };
      return item.lineType === 'bundle' ? { id: null, slug: null, name: 'Your art bundle' } : null;
    };

    const toLine = (
      item: ItemRow,
      price: number,
      status: CartLine['status'],
      statusMessage: string | null,
      alternatives: CartLine['alternatives'],
      breakdown: CartLine['breakdown'] = [],
    ): CartLine => {
      const design = designs.get(item.designId);
      const size = catalog.sizes.find((s) => s.id === item.sizeId);
      const medium = catalog.mediums.find((m) => m.id === item.mediumId);
      currentPrices.set(item.id, price);
      const addOns = picksOf(item).map((p) => {
        const a = addOnById(catalog, p.id);
        return {
          id: p.id,
          sku: a?.sku ?? '',
          name: a?.name ?? 'Unavailable extra',
          qty: p.qty,
          unitPriceCents: a?.priceCents ?? 0,
          totalCents: (a?.priceCents ?? 0) * p.qty,
          fitsSizeLabel: a?.fitsSizeId ? (catalog.sizes.find((z) => z.id === a.fitsSizeId)?.label ?? null) : null,
        };
      });
      return {
        id: item.id,
        lineType: item.lineType,
        parentId: item.parentItemId,
        headCount: item.headCount,
        destination: item.destination,
        designId: item.designId,
        designSlug: design?.slug ?? '',
        designTitle: design?.title ?? 'Unavailable design',
        thumbnailUrl: thumbs.get(item.designId) ?? null,
        audience: design?.audience ?? 'couples',
        isCustom: design?.isCustom ?? false,
        sizeId: item.sizeId,
        sizeCode: size?.code ?? '',
        sizeLabel: size?.label ?? '',
        mediumId: item.mediumId,
        mediumName: medium?.name ?? null,
        kitType: item.kitType,
        supplySet: (item.supplySet as 12 | 24 | null) ?? null,
        copies: item.quantity,
        addOnIds: addOns.map((a) => a.id),
        addOns,
        extraSupplySets: item.extraSupplySets ?? 0,
        breakdown,
        draft: opts.draftIds?.has(item.id) ?? false,
        lineTotalCents: price,
        previousLineTotalCents: status === 'price_changed' ? item.unitPriceCents : null,
        status,
        statusMessage,
        alternatives,
        promoEligible: null,
        sharesSupplySet: false,
        kit: kitOf(item),
        children: [],
      };
    };

    const statusFor = (item: ItemRow, price: number, blocks: ReturnType<typeof blocksFor>, design: (LoadedDesign & { retiredAt: Date | null }) | undefined) => {
      if (!design || !purchasable.get(item.designId)) {
        const retired = !design || design.status === 'retired' || !!design.retiredAt;
        return { status: retired ? ('retired' as const) : ('unavailable' as const), message: 'This design is no longer available.', alternatives: null };
      }
      const soldOut = blocks.find((b) => b.reasonCode === 'supply_sold_out' || b.reasonCode === 'supply_set_sold_out');
      if (soldOut) {
        const needed = Math.ceil(item.quantity / catalog.settings.copiesPerSupplySet);
        const sets = supplySetsFor(catalog, design, item.mediumId).filter((s) => s.stock >= needed && s.setSize !== item.supplySet);
        const label = item.supplySet ? `The ${item.supplySet}-colour set` : 'This supply set';
        return {
          status: 'supply_sold_out' as const,
          message: `${label} sold out. ${sets.length ? `Switch to ${sets[0].setSize} colours or Outline only.` : 'Switch to Outline only.'}`,
          alternatives: { supplySets: sets.map((s) => s.setSize as 12 | 24), outlineOnly: true },
        };
      }
      const extra = blocks.find((b) => b.field === 'addOns' || b.field === 'extraSupplySets');
      if (blocks.length && extra && blocks.every((b) => b.field === 'addOns' || b.field === 'extraSupplySets')) {
        // Only the extras are the problem (sold out since it was added): say which, and let the customer edit them.
        return { status: 'unavailable' as const, message: `${extra.reason}. Change the extras to continue.`, alternatives: null };
      }
      if (blocks.length) return { status: 'unavailable' as const, message: blocks[0].reason, alternatives: null };
      if (price !== item.unitPriceCents) return { status: 'price_changed' as const, message: 'Price updated since you added it.', alternatives: null };
      return { status: 'ok' as const, message: null, alternatives: null };
    };

    const lines: CartLine[] = [];
    const singles = cart.items.filter((i) => i.lineType === 'single').sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    // FUL-5 / CHK-8: extras are checked against stock across the whole cart, not line by line (two lines can
    // each fit the stock and still not both be packable).
    const addOnDemand = new Map<string, number>();
    for (const item of singles) if (item.kitType !== 'download') for (const p of picksOf(item)) addOnDemand.set(p.id, (addOnDemand.get(p.id) ?? 0) + p.qty);
    for (const item of singles) {
      const design = designs.get(item.designId);
      let price = item.unitPriceCents;
      let blocks: ReturnType<typeof blocksFor> = [];
      let breakdown: CartLine['breakdown'] = [];
      if (design) {
        const sel = selectionOf(item);
        blocks = blocksFor(singleCat, design, sel);
        for (const p of item.kitType === 'download' ? [] : picksOf(item)) {
          const a = addOnById(catalog, p.id);
          if (a && !blocks.some((b) => b.field === 'addOns') && (addOnDemand.get(p.id) ?? 0) > a.stock) {
            blocks.push({ field: 'addOns', reasonCode: 'add_on_sold_out', reason: `${a.name}: only ${Math.max(0, a.stock)} left across your cart`.slice(0, 60) });
          }
        }
        if (singleCat.sizes.some((s) => s.id === item.sizeId)) {
          const lp = linePrice(singleCat, design, sel);
          price = lp.cents;
          breakdown = lp.breakdown;
        }
      }
      const st = statusFor(item, price, blocks, design);
      lines.push(toLine(item, price, st.status, st.message, st.alternatives, breakdown));
    }
    // Group packs (CFG-7): parent carries the shared supplies, children the prints.
    for (const parent of cart.items.filter((i) => i.lineType === 'group_pack')) {
      const children = cart.items.filter((i) => i.parentItemId === parent.id);
      const childDesigns = children.map((c) => ({ c, design: designs.get(c.designId) }));
      let parentLine: CartLine;
      const ok = !childDesigns.some((x) => !x.design || !purchasable.get(x.c.designId)) && catalog.mediums.some((m) => m.id === parent.mediumId);
      let gp: ReturnType<typeof priceGroupPack> | null = null;
      let reason = 'A design in this pack is no longer available.';
      if (ok) {
        try {
          gp = priceGroupPack(parent.bundleId ? catalog : singleCat, {
            headCount: parent.headCount ?? 2,
            sizeId: parent.sizeId,
            mediumId: parent.mediumId!,
            kitType: parent.kitType === 'full_kit' ? 'full_kit' : 'outline_only',
            supplySet: (parent.supplySet as 12 | 24 | null) ?? null,
            designs: childDesigns.map((x) => ({ design: x.design!, copies: x.c.quantity })),
          });
        } catch (e) {
          if (!(e instanceof GroupPackError)) throw e;
          reason = e.reason;
        }
      }
      if (!gp) {
        parentLine = toLine(parent, parent.unitPriceCents, 'unavailable', reason, null);
        parentLine.children = children.map((c) => toLine(c, c.unitPriceCents, 'unavailable', null, null));
      } else {
        const changed = gp.parentCents !== parent.unitPriceCents || children.some((c, i) => gp.children[i].lineCents !== c.unitPriceCents);
        parentLine = toLine(parent, gp.parentCents, changed ? 'price_changed' : 'ok', changed ? 'Price updated since you added it.' : null, null);
        parentLine.children = children.map((c, i) => toLine(c, gp.children[i].lineCents, changed ? 'price_changed' : 'ok', null, null));
        parentLine.lineTotalCents = gp.totalCents;
        if (changed) parentLine.previousLineTotalCents = parent.unitPriceCents + children.reduce((n, c) => n + c.unitPriceCents, 0);
      }
      lines.push(parentLine);
    }
    // Kits (BUN-1): parent carries the one shared supply set (Full kit), children the art after the kit saving.
    for (const parent of cart.items.filter((i) => i.lineType === 'bundle')) {
      const children = cart.items.filter((i) => i.parentItemId === parent.id).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
      const childDesigns = children.map((c) => ({ c, design: designs.get(c.designId) }));
      let bp: ReturnType<typeof priceBundle> | null = null;
      let reason = 'A design in this kit is no longer available.';
      const kitType = parent.kitType;
      if (!childDesigns.some((x) => !x.design || !purchasable.get(x.c.designId)) && (kitType === 'download' || catalog.mediums.some((m) => m.id === parent.mediumId))) {
        try {
          const blocked = childDesigns
            .map((x) => blocksFor(catalog, x.design!, { designId: x.c.designId, sizeId: parent.sizeId, mediumId: parent.mediumId, kitType, supplySet: kitType === 'full_kit' ? ((parent.supplySet as 12 | 24 | null) ?? 12) : null, copies: x.c.quantity, addOnIds: [], addOns: [], extraSupplySets: 0 }))
            .find((b) => b.length);
          if (blocked) reason = blocked[0].reason;
          else
            bp = priceBundle(catalog, {
              designs: childDesigns.map((x) => x.design!),
              sizeId: parent.sizeId,
              mediumId: parent.mediumId,
              kitType,
              supplySet: kitType === 'full_kit' ? ((parent.supplySet as 12 | 24 | null) ?? 12) : null,
              copiesEach: children[0]?.quantity ?? 1,
              discountPct: parent.bundleId ? (kitRows.get(parent.bundleId)?.discountPct ?? null) : null,
            });
        } catch (e) {
          if (!(e instanceof BundleError)) throw e;
          reason = e.reason;
        }
      }
      let parentLine: CartLine;
      if (!bp) {
        parentLine = toLine(parent, parent.unitPriceCents, 'unavailable', reason, null);
        parentLine.children = children.map((c) => toLine(c, c.unitPriceCents, 'unavailable', null, null));
      } else {
        const changed = bp.parentCents !== parent.unitPriceCents || children.some((c, i) => bp.children[i].lineCents !== c.unitPriceCents);
        parentLine = toLine(parent, bp.parentCents, changed ? 'price_changed' : 'ok', changed ? 'Price updated since you added it.' : null, null);
        parentLine.children = children.map((c, i) => toLine(c, bp.children[i].lineCents, changed ? 'price_changed' : 'ok', null, null));
        parentLine.lineTotalCents = bp.totalCents;
        parentLine.kitSavingCents = bp.savingCents;
        if (changed) parentLine.previousLineTotalCents = parent.unitPriceCents + children.reduce((n, c) => n + c.unitPriceCents, 0);
      }
      lines.push(parentLine);
    }

    // CFG-5 supply de-dup across Full-kit lines of one medium.
    const choices = (cart.supplyChoices ?? {}) as Record<string, { choice: SupplyChoice; lineCount: number }>;
    const supplyPrompts: SupplyPrompt[] = [];
    const kitLines = lines.filter((l) => l.lineType === 'single' && l.kitType === 'full_kit' && l.mediumId && l.status !== 'retired' && l.status !== 'unavailable');
    let supplySaving = 0;
    for (const mediumId of [...new Set(kitLines.map((l) => l.mediumId!))]) {
      const group = kitLines.filter((l) => l.mediumId === mediumId);
      if (group.length < 2) continue;
      const setPrices = group.flatMap((l) => {
        const supply = supplyFor(catalog, designs.get(l.designId)!, mediumId, l.supplySet);
        return Array.from({ length: Math.ceil(l.copies / catalog.settings.copiesPerSupplySet) }, () => supply?.priceCents ?? 0);
      });
      const saving = supplySavingCents(setPrices);
      const stored = choices[mediumId];
      // Adding another kit of the same medium re-asks.
      const choice = stored && stored.lineCount >= group.length ? stored.choice : null;
      if (choice === 'share') {
        supplySaving += saving;
        group.forEach((l) => (l.sharesSupplySet = true));
      }
      supplyPrompts.push({ mediumId, mediumName: catalog.mediums.find((m) => m.id === mediumId)?.name ?? '', kitCount: group.length, choice, savingCents: saving });
    }

    // S2-2 (FUL-5 / CHK-8): supply sets are checked across the whole cart like add-ons. Each Full kit needs its
    // included sets (only the first kit of a "share" group packs them, CFG-5) plus any extra sets; a group pack needs
    // one set per N people. Lines that would oversell together block checkout.
    {
      const demand = new Map<string, number>();
      const users = new Map<string, CartLine[]>();
      const keptShare = new Set<string>();
      for (const l of lines) {
        if (l.kitType !== 'full_kit' || l.status === 'retired' || l.status === 'unavailable' || l.status === 'supply_sold_out') continue;
        const design = designs.get(l.designId);
        if (!design) continue;
        const set = supplyFor(catalog, design, l.mediumId, l.supplySet);
        if (!set) continue;
        let n: number;
        if (l.lineType === 'group_pack') n = supplySetsNeeded(catalog.settings, l.headCount ?? 2);
        else if (l.lineType === 'bundle') n = 1;
        else {
          const packsIncluded = !l.sharesSupplySet || !keptShare.has(l.mediumId ?? '');
          if (l.sharesSupplySet) keptShare.add(l.mediumId ?? '');
          n = (packsIncluded ? supplySetsNeeded(catalog.settings, l.copies) : 0) + l.extraSupplySets;
        }
        demand.set(set.id, (demand.get(set.id) ?? 0) + n);
        users.set(set.id, [...(users.get(set.id) ?? []), l]);
      }
      for (const [id, n] of demand) {
        const set = catalog.supplies.find((x) => x.id === id);
        if (!set || n <= set.stock) continue;
        for (const l of users.get(id) ?? []) {
          if (l.status !== 'ok' && l.status !== 'price_changed') continue;
          l.status = 'supply_sold_out';
          l.statusMessage = `${set.name}: only ${Math.max(0, set.stock)} left across your cart. Fewer extra sets, another set size or Outline only.`;
          l.alternatives = l.lineType === 'single' ? { supplySets: supplySetsFor(catalog, designs.get(l.designId)!, l.mediumId).filter((s) => s.id !== id && s.stock > 0).map((s) => s.setSize as 12 | 24), outlineOnly: true } : null;
        }
      }
    }

    const subtotal = lines.reduce((n, l) => n + l.lineTotalCents, 0);
    const promoResult = cart.promoCode ? await this.evaluatePromo(cart.promoCode, lines, designs, { email: opts.email ?? null, userId: opts.viewer?.userId ?? cart.userId }) : null;
    const discount = promoResult?.promo.discountCents ?? 0;
    const blockers = lines
      .filter((l) => l.status === 'retired' || l.status === 'unavailable' || l.status === 'supply_sold_out')
      .map((l) => `${l.designTitle}: ${l.statusMessage ?? 'unavailable'}`);
    const shippedSubtotal = lines.filter((l) => l.kitType !== 'download').reduce((n, l) => n + l.lineTotalCents, 0);
    const dto: CartDto = {
      id: cart.id,
      lines,
      supplyPrompts,
      promo: promoResult?.promo ?? null,
      totals: {
        subtotalCents: subtotal,
        discountCents: discount,
        supplySavingCents: supplySaving,
        totalBeforeShippingCents: Math.max(0, subtotal - discount - supplySaving),
        shippedSubtotalCents: shippedSubtotal,
        downloadSubtotalCents: subtotal - shippedSubtotal,
      },
      itemCount: lines.reduce((n, l) => n + (isParentLine(l.lineType) ? l.children.reduce((m, c) => m + c.copies, 0) : l.copies), 0),
      hasShipped: lines.some((l) => l.kitType !== 'download'),
      hasDownload: lines.some((l) => l.kitType === 'download'),
      checkoutBlocked: blockers.length > 0,
      blockers,
      maxCopies,
      merged: false,
      updatedAt: cart.updatedAt.toISOString(),
    };
    return { dto, currentPrices, catalog, designs, cart, promoId: promoResult?.promoId ?? null };
  }

  // ── promo codes (CHK-5, EC-CART-05, EC-GRO-02, EC-SS-07) ─────────────────────

  async evaluatePromo(
    code: string,
    lines: CartLine[],
    designs: Map<string, LoadedDesign>,
    customer: { email: string | null; userId: string | null },
  ): Promise<{ promo: CartPromo; promoId: string | null }> {
    const invalid = (message: string) => ({ promo: { code, status: 'invalid' as const, message, discountCents: 0, freeShipping: false }, promoId: null });
    const unknown = "We don't recognise that code.";
    // EC-SS-07: scoped to this storefront; a code from elsewhere gets the same message as an unknown one.
    const promo = await this.prisma.promoCode.findFirst({ where: { storefront: 'main', code: { equals: code, mode: 'insensitive' } } });
    if (!promo || !promo.active) return invalid(unknown);
    if (promo.expiresAt && promo.expiresAt <= new Date()) return invalid('That code has expired.');
    if (promo.maxUses !== null && promo.usesCount >= promo.maxUses) return invalid('That code has already been used.');
    // M34-F03: the per-customer cap keys on the account, or on the normalised email.
    const email = customer.email ? normaliseEmail(customer.email) : null;
    if (promo.singleUsePerCustomer && (email || customer.userId)) {
      const or: Prisma.PromoRedemptionWhereInput[] = [];
      if (email) or.push({ email });
      if (customer.userId) or.push({ userId: customer.userId });
      const used = await this.prisma.promoRedemption.findFirst({ where: { promoCodeId: promo.id, OR: or } });
      if (used) return invalid('That code has already been used.');
    }
    const top = lines.filter((l) => l.status !== 'retired' && l.status !== 'unavailable');
    const eligible = top.filter((l) => !promo.excludedCollectionIds.includes(designs.get(l.designId)?.collectionId ?? ''));
    for (const l of lines) {
      l.promoEligible = eligible.includes(l);
      l.children.forEach((c) => (c.promoEligible = l.promoEligible));
    }
    const eligibleSubtotal = eligible.reduce((n, l) => n + l.lineTotalCents, 0);
    if (eligible.length === 0) return invalid("That code doesn't cover anything in your cart.");
    if (eligibleSubtotal < promo.minimumCents) return invalid(`That code's minimum is ${formatCents(promo.minimumCents)}.`);
    const discount = promo.type === 'percent' ? Math.round((eligibleSubtotal * Math.min(100, promo.value)) / 100) : promo.type === 'fixed_amount' ? Math.min(promo.value, eligibleSubtotal) : 0;
    const partial = eligible.length < top.length;
    let message = `${promo.code} applied.`;
    if (partial) {
      const excluded = await this.prisma.collection.findMany({ where: { id: { in: promo.excludedCollectionIds } }, select: { name: true } });
      message = `${promo.code} applied to ${eligible.length} of ${top.length} items. It doesn't cover ${excluded.map((c) => `${c.name} designs`).join(' or ') || 'some items'}.`;
    }
    return { promo: { code: promo.code, status: partial ? 'partial' : 'applied', message, discountCents: discount, freeShipping: promo.type === 'free_shipping' }, promoId: promo.id };
  }

  /** NFR-6: promo guessing is rate limited per cart and per address. */
  async assertPromoRate(key: string): Promise<void> {
    const k = `bb:promo:${key}`;
    const n = await this.redis.incr(k);
    if (n === 1) await this.redis.expire(k, 60);
    if (n > PROMO_ATTEMPTS_PER_MINUTE) throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, 'promo_rate_limited', 'Too many tries. Wait a minute and try again.');
  }

  // ── writes ──────────────────────────────────────────────────────────────────

  /** Adds one line (same configuration as an existing line: one line with more copies). */
  async addItem(cart: CartRow, req: AddCartItemRequest, viewer: Viewer | null): Promise<void> {
    await this.addItems(cart, { lines: [req], supplyChoices: [] }, viewer);
  }

  /**
   * Order builder: several lines (this scene plus any "add another scene") checked first and written in one
   * transaction, so a refused line adds nothing. Supply answers given on the review step (CFG-5) apply afterwards.
   */
  async addItems(cart: CartRow, req: AddCartItemsRequest, viewer: Viewer | null): Promise<void> {
    const plan = await this.plan(cart.id, cart.items, req.lines, viewer);
    await this.prisma.$transaction(async (tx) => {
      for (const w of plan.writes) {
        if (w.kind === 'update') await tx.cartItem.update({ where: { id: w.row.id }, data: rowData(w.row) });
        else await tx.cartItem.create({ data: { cartId: cart.id, ...rowData(w.row), designId: w.row.designId, sizeId: w.row.sizeId, mediumId: w.row.mediumId, kitType: w.row.kitType } });
      }
      await tx.cart.update({ where: { id: cart.id }, data: { updatedAt: new Date() } });
    });
    if (req.supplyChoices.length) {
      const fresh = await this.prisma.cart.findUniqueOrThrow({ where: { id: cart.id }, include: { items: true } });
      const { dto } = await this.compute(fresh, { viewer });
      let row = fresh;
      for (const c of req.supplyChoices) {
        const prompt = dto.supplyPrompts.find((p) => p.mediumId === c.mediumId);
        if (!prompt) continue;
        await this.setSupplyChoice(row, c.mediumId, c.choice, prompt.kitCount);
        row = await this.prisma.cart.findUniqueOrThrow({ where: { id: cart.id }, include: { items: true } });
      }
    }
  }

  /**
   * What the cart would be with these lines added, priced by the server exactly as adding them would (same merge
   * rules, same de-dup prompts, same promo). Nothing is written. Lines new or changed by the preview are `draft`.
   */
  async preview(id: CartIdentity, req: CartPreviewRequest, viewer: Viewer | null): Promise<CartDto> {
    const existing = await this.findCart(id);
    const plan = await this.plan(existing?.id ?? 'preview', existing?.items ?? [], req.lines, viewer);
    const now = new Date();
    // The review step's CFG-5 answers apply to the preview as they will once added.
    const choices = { ...((existing?.supplyChoices ?? {}) as Record<string, unknown>) };
    for (const c of req.supplyChoices) choices[c.mediumId] = { choice: c.choice, lineCount: plan.rows.length };
    const cart: CartRow = existing
      ? { ...existing, supplyChoices: choices as Prisma.JsonValue, items: plan.rows }
      : { id: 'preview', storefront: 'main', userId: viewer?.userId ?? null, guestToken: null, promoCode: null, supplyChoices: choices as Prisma.JsonValue, expiresAt: null, createdAt: now, updatedAt: now, items: plan.rows };
    const { dto } = await this.compute(cart, { viewer, draftIds: new Set(plan.writes.map((w) => w.row.id)) });
    return { ...dto, id: existing?.id ?? null };
  }

  /**
   * Turns requests into cart rows against a working copy of the cart: every line is validated (CFG-2, CFG-6, stock,
   * extras) before anything is written, and a line with the same configuration as an existing one merges into it
   * (copies, extras and extra supply sets add up) unless the merged line would be invalid, then it stays separate.
   */
  private async plan(cartId: string, items: ItemRow[], reqs: AddCartItemRequest[], viewer: Viewer | null): Promise<{ rows: ItemRow[]; writes: Array<{ kind: 'create' | 'update'; row: ItemRow }> }> {
    const catalog = await this.pricing.catalog();
    const designCache = new Map<string, LoadedDesign>();
    const rows = items.map((i) => ({ ...i }));
    const writes = new Map<string, { kind: 'create' | 'update'; row: ItemRow }>();
    const now = Date.now();
    // S3-1: what this request asks for in total, checked against stock once every line is known (all or nothing).
    const addOnDemand = new Map<string, number>();
    const setDemand = new Map<string, number>();
    for (const [n, req] of reqs.entries()) {
      const design = designCache.get(req.designId) ?? (await this.pricing.loadDesign(req.designId, viewer));
      designCache.set(req.designId, design);
      const sel = this.pricing.resolveSelection(catalog, design, { ...req, touched: undefined });
      sel.kitType = req.kitType;
      sel.copies = req.kitType === 'download' ? 1 : req.copies;
      sel.supplySet = req.kitType === 'full_kit' ? (req.supplySet ?? sel.supplySet ?? 12) : null;
      const picks = req.kitType === 'download' ? [] : addOnsOf(sel);
      sel.addOns = picks;
      sel.addOnIds = picks.map((p) => p.id);
      sel.extraSupplySets = req.kitType === 'full_kit' ? (sel.extraSupplySets ?? 0) : 0;
      const destination = req.kitType === 'download' ? 0 : await this.destinationFor(req.destination);
      const wanted = { designId: design.id, sizeId: sel.sizeId, mediumId: sel.mediumId, kitType: sel.kitType, supplySet: sel.supplySet, destination, picks, extraSupplySets: sel.extraSupplySets };
      for (const p of picks) addOnDemand.set(p.id, (addOnDemand.get(p.id) ?? 0) + p.qty);
      if (sel.kitType === 'full_kit') {
        const set = supplyFor(catalog, design, sel.mediumId, sel.supplySet);
        if (set) setDemand.set(set.id, (setDemand.get(set.id) ?? 0) + supplySetsNeeded(catalog.settings, sel.copies) + (sel.extraSupplySets ?? 0));
      }
      const same = rows.find((i) => i.lineType === 'single' && sameConfig(i, wanted));
      if (same) {
        // Same configuration: one line with more copies (a download stays one file); extras add up.
        const merged: Selection =
          sel.kitType === 'download'
            ? { ...sel, copies: 1 }
            : { ...sel, copies: same.quantity + sel.copies, addOns: mergePicks(picksOf(same), picks), extraSupplySets: (same.extraSupplySets ?? 0) + sel.extraSupplySets };
        if (merged.copies > catalog.settings.maxCopies || blocksFor(catalog, design, merged).length === 0) {
          this.assertBuyable(catalog, design, merged);
          Object.assign(same, selectionRow(merged), { unitPriceCents: linePrice(catalog, design, merged).cents });
          if (!writes.has(same.id)) writes.set(same.id, { kind: same.id.startsWith('new:') ? 'create' : 'update', row: same });
          continue;
        }
      }
      this.assertBuyable(catalog, design, sel);
      const row: ItemRow = {
        id: `new:${n}`,
        cartId,
        lineType: 'single',
        parentItemId: null,
        headCount: null,
        bundleId: null,
        destination,
        designId: design.id,
        format: null,
        ...selectionRow(sel),
        unitPriceCents: linePrice(catalog, design, sel).cents,
        createdAt: new Date(now + n),
        updatedAt: new Date(now + n),
      };
      rows.push(row);
      writes.set(row.id, { kind: 'create', row });
    }
    for (const [id, qty] of addOnDemand) {
      const a = addOnById(catalog, id);
      if (a && qty > a.stock) {
        throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', `${a.name}: only ${Math.max(0, a.stock)} left for these scenes together`.slice(0, 60), { reasonCode: 'add_on_sold_out', field: 'addOns' });
      }
    }
    for (const [id, qty] of setDemand) {
      const set = catalog.supplies.find((x) => x.id === id);
      if (set && qty > set.stock) {
        throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', `${set.name}: not enough in stock for these scenes together`.slice(0, 80), { reasonCode: 'supply_set_sold_out', field: 'supplySet' });
      }
    }
    return { rows, writes: [...writes.values()] };
  }

  private async destinationFor(requested: number): Promise<number> {
    if (requested === 0) return 0;
    return (await this.settings.get('TWO_ADDRESS_SHIPPING_ENABLED')) ? 1 : 0;
  }

  private assertBuyable(catalog: PricingCatalog, design: LoadedDesign, sel: Selection): void {
    if (sel.copies > catalog.settings.maxCopies) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'events_form_required', `For more than ${catalog.settings.maxCopies} copies, tell us about your event`, {
        maxCopies: catalog.settings.maxCopies,
        eventsForm: '/events',
      });
    }
    const blocks = blocksFor(catalog, design, sel);
    if (blocks.length) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', blocks[0].reason, { reasonCode: blocks[0].reasonCode, field: blocks[0].field });
  }

  async updateItem(cart: CartRow, itemId: string, patch: UpdateCartItemRequest, viewer: Viewer | null): Promise<void> {
    const item = cart.items.find((i) => i.id === itemId);
    if (!item) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'That item is not in your cart');
    if (item.lineType !== 'single') {
      if (isParentLine(item.lineType) && patch.destination !== undefined && Object.keys(patch).length === 1) {
        const destination = await this.destinationFor(patch.destination);
        await this.prisma.cartItem.updateMany({ where: { OR: [{ id: item.id }, { parentItemId: item.id }] }, data: { destination } });
        return;
      }
      throw new ApiException(HttpStatus.CONFLICT, 'group_pack_line', item.lineType === 'bundle' || item.lineType === 'bundle_child' ? 'Change a kit by removing it and choosing it again' : 'Change a group pack by removing it and building it again');
    }
    const [design, catalog] = await Promise.all([this.pricing.loadDesign(item.designId, viewer), this.pricing.catalog()]);
    const sel = selectionOf(item);
    if (patch.kitType) sel.kitType = patch.kitType;
    if (patch.copies !== undefined) sel.copies = patch.copies;
    if (patch.supplySet !== undefined) sel.supplySet = patch.supplySet;
    if (patch.addOns !== undefined) {
      const picks = addOnsOf({ addOns: patch.addOns, addOnIds: [] });
      sel.addOns = picks;
      sel.addOnIds = picks.map((p) => p.id);
    }
    if (patch.extraSupplySets !== undefined) sel.extraSupplySets = patch.extraSupplySets;
    if (sel.kitType !== 'full_kit') {
      sel.supplySet = null;
      sel.extraSupplySets = 0;
    } else if (sel.supplySet === null) sel.supplySet = (supplySetsFor(catalog, design, sel.mediumId).find((s) => s.stock > 0)?.setSize ?? 12) as 12 | 24;
    if (sel.kitType === 'download') {
      sel.copies = 1;
      sel.addOns = [];
      sel.addOnIds = [];
    }
    // Fewer copies: frames follow (one per copy) instead of refusing the change.
    sel.addOns = sel.addOns.map((p) => {
      const a = addOnById(catalog, p.id);
      return a?.fitsSizeId ? { ...p, qty: Math.min(p.qty, sel.copies) } : p;
    });
    this.assertBuyable(catalog, design, sel);
    // Editing a line accepts its current price.
    await this.prisma.cartItem.update({
      where: { id: item.id },
      data: {
        kitType: sel.kitType,
        ...rowData({ ...item, ...selectionRow(sel), unitPriceCents: linePrice(catalog, design, sel).cents }),
        destination: patch.destination !== undefined ? await this.destinationFor(patch.destination) : item.destination,
      },
    });
  }

  async removeItem(cart: CartRow, itemId: string): Promise<void> {
    const item = cart.items.find((i) => i.id === itemId);
    if (!item) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'That item is not in your cart');
    if (isChildLine(item.lineType)) throw new ApiException(HttpStatus.CONFLICT, 'group_pack_line', item.lineType === 'bundle_child' ? 'Remove the whole kit instead' : 'Remove the whole group pack instead');
    await this.prisma.cartItem.delete({ where: { id: item.id } });
  }

  async setPromo(cart: CartRow, code: string | null): Promise<void> {
    await this.prisma.cart.update({ where: { id: cart.id }, data: { promoCode: code ? code.trim().toUpperCase() : null } });
  }

  async setSupplyChoice(cart: CartRow, mediumId: string, choice: SupplyChoice | null, kitCount: number): Promise<void> {
    const choices = { ...((cart.supplyChoices ?? {}) as Record<string, unknown>) };
    if (choice) choices[mediumId] = { choice, lineCount: kitCount };
    else delete choices[mediumId];
    await this.prisma.cart.update({ where: { id: cart.id }, data: { supplyChoices: choices as Prisma.InputJsonValue } });
  }

  /** CHK-8: the customer saw the new prices; store them as accepted. */
  async acceptPrices(computed: ComputedCart): Promise<void> {
    const cart = computed.cart;
    if (!cart) return;
    await this.prisma.$transaction(
      cart.items.filter((i) => computed.currentPrices.has(i.id) && computed.currentPrices.get(i.id) !== i.unitPriceCents).map((i) => this.prisma.cartItem.update({ where: { id: i.id }, data: { unitPriceCents: computed.currentPrices.get(i.id)! } })),
    );
  }

  /** CFG-7 group pack: head count, one design or a mix, shared supplies sized to the head count. */
  async addGroupPack(cart: CartRow, req: GroupPackRequest, viewer: Viewer | null, bundleId: string | null = null): Promise<void> {
    if (!(await this.settings.get('GROUP_PACKS_ENABLED'))) throw new ApiException(HttpStatus.FORBIDDEN, 'group_packs_disabled', 'Group packs are not available right now');
    const catalog = await this.pricing.catalog(bundleId ? 'kits' : 'single');
    const copies = req.designs.reduce((n, d) => n + d.copies, 0);
    if (req.headCount > catalog.settings.maxCopies || copies > catalog.settings.maxCopies) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'events_form_required', `For more than ${catalog.settings.maxCopies} people, tell us about your event`, {
        maxCopies: catalog.settings.maxCopies,
        eventsForm: '/events',
      });
    }
    if (copies !== req.headCount) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Copies must add up to the head count', { headCount: req.headCount, copies });
    const designs = await Promise.all(req.designs.map(async (d) => ({ design: await this.pricing.loadDesign(d.designId, viewer), copies: d.copies })));
    const size = catalog.sizes.find((s) => s.id === req.sizeId || s.code === req.sizeId);
    const medium = catalog.mediums.find((m) => m.id === req.mediumId || m.code === req.mediumId);
    if (!size || !medium) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Unknown size or medium');
    const supplySet = req.kitType === 'full_kit' ? (req.supplySet ?? 12) : null;
    for (const { design } of designs) {
      const blocks = blocksFor(catalog, design, { designId: design.id, sizeId: size.id, mediumId: medium.id, kitType: 'outline_only', supplySet: null, copies: 1, addOnIds: [], addOns: [], extraSupplySets: 0 });
      if (blocks.length) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', `${design.title}: ${blocks[0].reason}`, { reasonCode: blocks[0].reasonCode });
    }
    let gp: ReturnType<typeof priceGroupPack>;
    try {
      gp = priceGroupPack(catalog, { headCount: req.headCount, sizeId: size.id, mediumId: medium.id, kitType: req.kitType, supplySet, designs });
    } catch (e) {
      if (e instanceof GroupPackError) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', e.reason, { reasonCode: e.reasonCode });
      throw e;
    }
    if (req.kitType === 'full_kit') {
      const strictest = designs.find((d) => d.design.audience === 'kids')?.design ?? designs[0].design;
      const set = supplyFor(catalog, strictest, medium.id, supplySet);
      if (!set || set.stock < gp.supplySets) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', 'Sold out right now. Try Outline only', { reasonCode: 'supply_sold_out' });
    }
    const destination = await this.destinationFor(req.destination);
    await this.prisma.$transaction(async (tx) => {
      const parent = await tx.cartItem.create({
        data: { cartId: cart.id, lineType: 'group_pack', bundleId, headCount: req.headCount, designId: designs[0].design.id, sizeId: size.id, mediumId: medium.id, kitType: req.kitType, supplySet, quantity: 1, unitPriceCents: gp.parentCents, destination },
      });
      for (const [i, d] of designs.entries()) {
        await tx.cartItem.create({
          data: { cartId: cart.id, lineType: 'group_pack_child', bundleId, parentItemId: parent.id, designId: d.design.id, sizeId: size.id, mediumId: medium.id, kitType: 'outline_only', quantity: d.copies, unitPriceCents: gp.children[i].lineCents, destination },
        });
      }
    });
  }

  /**
   * BUN-1..6: add a kit (curated or build-your-own) as one parent line and a child line per design. Group kits are
   * group packs (shared supplies per head count). The request must resolve exactly: anything the quote had to change
   * (a size not offered by every design, a sold-out set) is refused with its reason instead of bought silently.
   */
  async addKit(cart: CartRow, req: AddKitRequest, viewer: Viewer | null): Promise<void> {
    const { quote, resolved, picked } = await this.kits.quote(req, viewer);
    const changed = quote.adjustments.find((a) => a.field !== 'kitSize' || req.kitSize !== undefined);
    if (changed) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', changed.message, { field: changed.field });
    if (resolved.kind === 'group') {
      if (picked.kitType === 'download' || !picked.mediumId) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'option_unavailable', 'Group kits are printed and shipped');
      return this.addGroupPack(
        cart,
        {
          headCount: resolved.headCount ?? 2,
          sizeId: picked.sizeId,
          mediumId: picked.mediumId,
          kitType: picked.kitType,
          supplySet: picked.kitType === 'full_kit' ? picked.supplySet : null,
          designs: resolved.designs.map((d, i) => ({ designId: d.id, copies: resolved.copies[i] })),
          destination: req.destination,
        },
        viewer,
        resolved.kit?.id ?? null,
      );
    }
    const kitType = quote.selection.kitType;
    const destination = kitType === 'download' ? 0 : await this.destinationFor(req.destination);
    const supplySet = kitType === 'full_kit' ? quote.selection.supplySet : null;
    const parentCents = quote.supplies ? quote.supplies.count * quote.supplies.unitCents : 0;
    await this.prisma.$transaction(async (tx) => {
      const parent = await tx.cartItem.create({
        data: { cartId: cart.id, lineType: 'bundle', bundleId: resolved.kit?.id ?? null, designId: quote.designs[0].design.id, sizeId: picked.sizeId, mediumId: kitType === 'download' ? null : picked.mediumId, kitType, supplySet, quantity: 1, unitPriceCents: parentCents, destination },
      });
      // createdAt can tie inside one transaction: stamp increasing times so the kit keeps its curator order.
      const t0 = Date.now();
      for (const [i, d] of quote.designs.entries()) {
        await tx.cartItem.create({
          data: {
            cartId: cart.id,
            lineType: 'bundle_child',
            bundleId: resolved.kit?.id ?? null,
            parentItemId: parent.id,
            designId: d.design.id,
            sizeId: picked.sizeId,
            mediumId: kitType === 'download' ? null : picked.mediumId,
            kitType: kitType === 'download' ? 'download' : 'outline_only',
            quantity: d.copies,
            unitPriceCents: d.lineCents,
            destination,
            createdAt: new Date(t0 + i),
          },
        });
      }
    });
  }

  /** After a paid order: remove the lines that were bought (CHK-7), keep anything added since. */
  async removePurchased(cartId: string, itemIds: string[], tx: Prisma.TransactionClient): Promise<void> {
    await tx.cartItem.deleteMany({ where: { cartId, id: { in: itemIds } } });
    await tx.cart.updateMany({ where: { id: cartId }, data: { promoCode: null, supplyChoices: {} } });
  }
}

/** A cart row's extras: `add_on_ids` lists them, `add_on_qty` holds quantities (a missing id means 1). */
export function picksOf(item: Pick<ItemRow, 'addOnIds' | 'addOnQty'>): AddOnPick[] {
  const qty = (item.addOnQty ?? {}) as Record<string, unknown>;
  return addOnsOf({ addOns: item.addOnIds.map((id) => ({ id, qty: Math.max(1, Math.floor(Number(qty[id]) || 1)) })), addOnIds: [] });
}

export function selectionOf(item: Pick<ItemRow, 'designId' | 'sizeId' | 'mediumId' | 'kitType' | 'supplySet' | 'quantity' | 'addOnIds' | 'addOnQty' | 'extraSupplySets'>): Selection {
  const picks = picksOf(item);
  return {
    designId: item.designId,
    sizeId: item.sizeId,
    mediumId: item.mediumId,
    kitType: item.kitType,
    supplySet: (item.supplySet as 12 | 24 | null) ?? null,
    copies: item.quantity,
    addOnIds: picks.map((p) => p.id),
    addOns: picks,
    extraSupplySets: item.extraSupplySets ?? 0,
  };
}

/** The row columns a selection sets. */
function selectionRow(sel: Selection): Pick<ItemRow, 'sizeId' | 'mediumId' | 'kitType' | 'supplySet' | 'quantity' | 'addOnIds' | 'addOnQty' | 'extraSupplySets'> {
  const picks = addOnsOf(sel);
  return {
    sizeId: sel.sizeId,
    mediumId: sel.mediumId,
    kitType: sel.kitType,
    supplySet: sel.supplySet,
    quantity: sel.copies,
    addOnIds: picks.map((p) => p.id),
    addOnQty: Object.fromEntries(picks.map((p) => [p.id, p.qty])),
    extraSupplySets: sel.extraSupplySets ?? 0,
  };
}

/** Writable columns of a planned row (ids and relations are set by the caller). */
function rowData(row: ItemRow) {
  return {
    supplySet: row.supplySet,
    quantity: row.quantity,
    addOnIds: row.addOnIds,
    addOnQty: (row.addOnQty ?? {}) as Prisma.InputJsonValue,
    extraSupplySets: row.extraSupplySets ?? 0,
    unitPriceCents: row.unitPriceCents,
    destination: row.destination,
  };
}

function mergePicks(a: AddOnPick[], b: AddOnPick[]): AddOnPick[] {
  const out = a.map((p) => ({ ...p }));
  for (const p of b) {
    const hit = out.find((x) => x.id === p.id);
    if (hit) hit.qty += p.qty;
    else out.push({ ...p });
  }
  return out;
}

type ConfigKey = { designId: string; sizeId: string; mediumId: string | null; kitType: ItemRow['kitType']; supplySet: number | null; destination: number; picks: AddOnPick[]; extraSupplySets: number };

const keyOfRow = (i: ItemRow): ConfigKey => ({ designId: i.designId, sizeId: i.sizeId, mediumId: i.mediumId, kitType: i.kitType, supplySet: i.supplySet, destination: i.destination, picks: picksOf(i), extraSupplySets: i.extraSupplySets ?? 0 });

/** Same line: same design, options, destination and the same extras (ids and quantities). */
function sameConfig(row: ItemRow, b: ConfigKey): boolean {
  const a = keyOfRow(row);
  const extras = (p: AddOnPick[]) =>
    [...p]
      .sort((x, y) => x.id.localeCompare(y.id))
      .map((x) => `${x.id}:${x.qty}`)
      .join(',');
  return (
    a.designId === b.designId &&
    a.sizeId === b.sizeId &&
    a.mediumId === b.mediumId &&
    a.kitType === b.kitType &&
    (a.supplySet ?? null) === (b.supplySet ?? null) &&
    a.destination === b.destination &&
    a.extraSupplySets === b.extraSupplySets &&
    extras(a.picks) === extras(b.picks)
  );
}

/** Lower-case and trim; promo caps and order lookups compare emails in this form. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}
