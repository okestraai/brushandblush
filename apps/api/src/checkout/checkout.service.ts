import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  isAdultRating,
  isChildLine,
  isParentLine,
  type CartLineType,
  type AddressInput,
  type CartDto,
  type CartLine,
  type CheckoutDestinationQuote,
  type CheckoutQuoteRequest,
  type CheckoutQuoteResponse,
  type CreateCheckoutRequest,
  type CreateCheckoutResponse,
  type DesignRating,
  type InkProfile,
  type PriceChange,
} from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApiException } from '../common/api-exception';
import { PAYMENT_PROVIDER, assertNoAdultLines, type CheckoutLine, type PaymentProvider } from '../providers/payment/payment-provider';
import { CartService, normaliseEmail, type CartIdentity } from '../cart/cart.service';
import type { Viewer } from '../pricing/pricing.service';
import { supplyFor } from '../pricing/pricing-engine';
import { checkAddress, shippableAddress } from './address';
import { shippingOptions, type ShippingSettings } from './shipping';
import { allocateCents } from './money';
import type { TaxCalculator } from './tax';

export const TAX_CALCULATOR = Symbol('TAX_CALCULATOR');
export const CHECKOUT_COOKIE = 'bb_checkout';

/** Everything the webhook needs to build the order (CHK-7): what the customer saw and agreed to pay. */
export interface SnapshotLine {
  cartItemId: string;
  lineType: CartLineType;
  parentCartItemId: string | null;
  /** BUN-1: the curated kit (null for build-your-own and plain lines) and the kit name shown on the order. */
  bundleId?: string | null;
  kitName?: string | null;
  headCount: number | null;
  destination: number;
  designId: string;
  designSlug: string;
  designTitle: string;
  rating: DesignRating;
  sizeId: string;
  sizeCode: string;
  sizeLabel: string;
  widthIn: number;
  heightIn: number;
  mediumId: string | null;
  mediumCode: string | null;
  mediumName: string | null;
  surface: string | null;
  inkProfile: InkProfile | null;
  kitType: 'outline_only' | 'full_kit' | 'download';
  supplySet: number | null;
  /** SKUs to pack, one entry per set (included sets are left out when this kit shares another line's set, CFG-5; extra sets never are). */
  supplySkus: string[];
  /** Extras with quantities (`qty` missing on snapshots from before 2026-12-13 means 1). */
  addOns: Array<{ id: string; sku: string; name: string; priceCents: number; qty?: number }>;
  /** Full kit: supply sets bought on top of the included ones (already counted in supplySkus). */
  extraSupplySets?: number;
  copies: number;
  lineTotalCents: number;
  sharesSupplySet: boolean;
}

export interface SnapshotDestination {
  index: number;
  address: AddressInput;
  methodCode: string;
  shippingCents: number;
  gift: { message: string; hidePrices: boolean } | null;
}

export interface CheckoutSnapshot {
  version: 1;
  cartId: string;
  userId: string | null;
  email: string;
  lines: SnapshotLine[];
  destinations: SnapshotDestination[];
  promo: { id: string; code: string } | null;
  supplySavingCents: number;
  promoDiscountCents: number;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  taxCalculationId: string | null;
  redirectUrl?: string;
}

interface Computed {
  quote: CheckoutQuoteResponse;
  snapshot: Omit<CheckoutSnapshot, 'email' | 'userId'> | null;
  cartId: string | null;
  priceChanges: PriceChange[];
  ratings: Map<string, DesignRating>;
}

const GIFT_TEXT_OK = /^[^<>]*$/;
const URL_LIKE = /(https?:\/\/|www\.)/i;

@Injectable()
export class CheckoutService {
  /** The admin kill switch, and no checkout at all while no payment account is connected (PAYMENT_DRIVER=none). */
  private async paymentsOpen(): Promise<boolean> {
    return this.payments.name !== 'none' && (await this.settings.get('PAYMENTS_ENABLED'));
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly carts: CartService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider,
    @Inject(TAX_CALCULATOR) private readonly tax: TaxCalculator,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async shippingSettings(): Promise<ShippingSettings> {
    const s = this.settings;
    const [standardCents, expeditedCents, freeThresholdCents, a, b, c, d] = await Promise.all([
      s.get('SHIPPING_STANDARD_CENTS'),
      s.get('SHIPPING_EXPEDITED_CENTS'),
      s.get('FREE_SHIPPING_THRESHOLD_CENTS'),
      s.get('SHIPPING_STANDARD_MIN_DAYS'),
      s.get('SHIPPING_STANDARD_MAX_DAYS'),
      s.get('SHIPPING_EXPEDITED_MIN_DAYS'),
      s.get('SHIPPING_EXPEDITED_MAX_DAYS'),
    ]);
    return { standardCents, expeditedCents, freeThresholdCents, standardDays: [a, b], expeditedDays: [c, d] };
  }

  /** CHK-4: shipping and tax before payment, per destination (CFG-8), with gift options (CHK-10). */
  async quote(id: CartIdentity, req: CheckoutQuoteRequest, viewer: Viewer | null, ip: string | null): Promise<CheckoutQuoteResponse> {
    return (await this.compute(id, req, viewer, ip)).quote;
  }

  private async compute(id: CartIdentity, req: CheckoutQuoteRequest, viewer: Viewer | null, ip: string | null): Promise<Computed> {
    const computed = await this.carts.get(id, { email: req.email, viewer });
    const cart: CartDto = computed.dto;
    const [paymentsEnabled, giftingEnabled, twoAddressEnabled, ship] = await Promise.all([
      this.paymentsOpen(),
      this.settings.get('GIFTING_ENABLED'),
      this.settings.get('TWO_ADDRESS_SHIPPING_ENABLED'),
      this.shippingSettings(),
    ]);
    const problems: string[] = [...cart.blockers];
    if (cart.lines.length === 0) problems.push('Your cart is empty.');
    const shippedLines = cart.lines.filter((l) => l.kitType !== 'download');
    const destOf = (l: CartLine) => (twoAddressEnabled ? l.destination : 0);
    const needed = [...new Set(shippedLines.map(destOf))].sort();
    const promo = cart.promo && cart.promo.status !== 'invalid' ? cart.promo : null;

    const destinations: CheckoutDestinationQuote[] = [];
    const snapDest: SnapshotDestination[] = [];
    for (const index of needed) {
      const input = req.destinations[index];
      const lines = shippedLines.filter((l) => destOf(l) === index);
      const itemsSubtotal = lines.reduce((n, l) => n + l.lineTotalCents, 0);
      const flat = lines.flatMap((l) => (isParentLine(l.lineType) ? [l, ...l.children] : [l]));
      const info = flat.map((l) => ({ sizeCode: l.sizeCode, mediumCode: computed.catalog.mediums.find((m) => m.id === l.mediumId)?.code ?? null, kitType: l.kitType as 'outline_only' | 'full_kit' }));
      if (!input) {
        destinations.push({ index, addressCheck: { status: 'invalid', message: 'Add a shipping address.', suggestion: null, poBoxOrMilitary: false }, methods: [], selectedMethod: null, shippingCents: 0, itemsSubtotalCents: itemsSubtotal, note: null });
        problems.push(index === 0 ? 'Add a shipping address.' : 'Add the second shipping address.');
        continue;
      }
      const check = checkAddress(input.address, input.acceptUnverifiedAddress);
      const { methods, note } = check.status === 'ok' ? shippingOptions(info, itemsSubtotal, check, ship, { freeShippingPromo: promo?.freeShipping }) : { methods: [], note: null };
      const selected = methods.find((m) => m.code === input.methodCode) ?? methods[0] ?? null;
      if (check.status !== 'ok') problems.push(check.message ?? 'Check the shipping address.');
      else if (!selected) problems.push(note ?? 'No delivery option reaches this address.');
      let gift: SnapshotDestination['gift'] = null;
      if (input.gift && giftingEnabled) {
        const message = input.gift.message.trim();
        if (!GIFT_TEXT_OK.test(message) || URL_LIKE.test(message)) problems.push('Gift messages are plain text, without links.');
        gift = { message, hidePrices: input.gift.hidePrices };
      }
      destinations.push({ index, addressCheck: check, methods, selectedMethod: selected?.code ?? null, shippingCents: selected?.amountCents ?? 0, itemsSubtotalCents: itemsSubtotal, note });
      if (check.status === 'ok' && selected) snapDest.push({ index, address: shippableAddress(input.address, check), methodCode: selected.code, shippingCents: selected.amountCents, gift });
    }

    const subtotal = cart.totals.subtotalCents;
    const promoDiscount = promo?.discountCents ?? 0;
    const discount = Math.min(subtotal, promoDiscount + cart.totals.supplySavingCents);
    const shipping = destinations.reduce((n, d) => n + d.shippingCents, 0);
    const ready = problems.length === 0 && cart.lines.length > 0;

    // Tax on post-discount amounts; the discount is spread over lines in whole cents (largest remainder).
    let taxCents = 0;
    let taxCalculationId: string | null = null;
    const topLines = cart.lines;
    if (ready) {
      const shares = allocateCents(discount, topLines.map((l) => l.lineTotalCents));
      const taxLines = topLines.map((l, i) => ({ reference: l.id, amountCents: l.lineTotalCents - shares[i], digital: l.kitType === 'download' }));
      const res = await this.tax.calculate({
        lines: taxLines,
        shipments: snapDest.map((d) => ({ address: d.address, shippingCents: d.shippingCents, lineRefs: topLines.filter((l) => l.kitType !== 'download' && destOf(l) === d.index).map((l) => l.id) })),
        ipAddress: ip,
      });
      taxCents = res.taxCents;
      taxCalculationId = res.calculationId;
    }
    const total = Math.max(0, subtotal - discount) + shipping + taxCents;
    const requiresDownloadAck = cart.hasDownload;

    const ratings = new Map<string, DesignRating>();
    for (const [designId, d] of computed.designs) ratings.set(designId, d.rating);
    const priceChanges: PriceChange[] = cart.lines
      .filter((l) => l.status === 'price_changed')
      .map((l) => ({ lineId: l.id, title: l.designTitle, fromCents: l.previousLineTotalCents, toCents: l.lineTotalCents, message: `${l.designTitle}: price updated` }));

    const quote: CheckoutQuoteResponse = {
      cart,
      needsShipping: shippedLines.length > 0,
      destinationsNeeded: needed.length,
      destinations,
      subtotalCents: subtotal,
      discountCents: discount,
      shippingCents: shipping,
      taxCents,
      totalCents: total,
      ready: ready && paymentsEnabled,
      problems: paymentsEnabled ? problems : [...problems, 'Checkout is closed right now. Your cart is saved.'],
      requiresDownloadAck,
      paymentsEnabled,
      giftingEnabled,
      twoAddressEnabled,
    };
    if (!ready || !computed.cart) return { quote, snapshot: null, cartId: computed.cart?.id ?? null, priceChanges, ratings };

    const cat = computed.catalog;
    const lines: SnapshotLine[] = [];
    const flatten = (l: CartLine): CartLine[] => (isParentLine(l.lineType) ? [l, ...l.children] : [l]);
    // CFG-5: within a "share" group only the first kit packs its set(s).
    const keepers = new Set<string>();
    for (const l of topLines) if (l.sharesSupplySet && ![...keepers].some((k) => topLines.find((x) => x.id === k)?.mediumId === l.mediumId)) keepers.add(l.id);
    for (const top of topLines) {
      for (const l of flatten(top)) {
        const design = computed.designs.get(l.designId)!;
        const size = cat.sizes.find((s) => s.id === l.sizeId)!;
        const medium = cat.mediums.find((m) => m.id === l.mediumId);
        let supplySkus: string[] = [];
        const set = l.kitType === 'full_kit' ? supplyFor(cat, design, l.mediumId, l.supplySet) : undefined;
        if (set && !(l.sharesSupplySet && !keepers.has(l.id))) {
          // A kit shares one set (BUN-1); a group pack one per N people; a single line one per N copies.
          const count = l.lineType === 'bundle' ? 1 : l.lineType === 'group_pack' ? Math.ceil((l.headCount ?? 2) / cat.settings.copiesPerSupplySet) : Math.ceil(l.copies / cat.settings.copiesPerSupplySet);
          supplySkus = Array.from({ length: count }, () => set.sku);
        }
        // Extra sets were asked for explicitly: always packed, even when the included set is shared (CFG-5).
        const extraSupplySets = set ? l.extraSupplySets : 0;
        if (set) for (let i = 0; i < extraSupplySets; i++) supplySkus.push(set.sku);
        lines.push({
          cartItemId: l.id,
          lineType: l.lineType,
          parentCartItemId: l.parentId,
          bundleId: (l.kit ?? top.kit)?.id ?? null,
          kitName: (l.kit ?? top.kit)?.name ?? null,
          headCount: l.headCount,
          destination: l.kitType === 'download' ? 0 : destOf(top),
          designId: l.designId,
          designSlug: l.designSlug,
          designTitle: l.designTitle,
          rating: design.rating,
          sizeId: l.sizeId,
          sizeCode: size.code,
          sizeLabel: size.label,
          widthIn: size.widthIn,
          heightIn: size.heightIn,
          mediumId: l.mediumId,
          mediumCode: medium?.code ?? null,
          mediumName: medium?.name ?? null,
          surface: medium?.surface ?? null,
          inkProfile: medium?.inkProfile ?? null,
          kitType: l.kitType,
          supplySet: l.supplySet,
          supplySkus,
          addOns: l.addOns.filter((a) => !!a.sku).map((a) => ({ id: a.id, sku: a.sku, name: a.name, priceCents: a.unitPriceCents, qty: a.qty })),
          extraSupplySets,
          copies: l.copies,
          lineTotalCents: isParentLine(l.lineType) ? (computed.currentPrices.get(l.id) ?? 0) : l.lineTotalCents,
          sharesSupplySet: l.sharesSupplySet,
        });
      }
    }
    return {
      quote,
      cartId: computed.cart.id,
      priceChanges,
      ratings,
      snapshot: {
        version: 1,
        cartId: computed.cart.id,
        lines,
        destinations: snapDest,
        promo: promo && computed.promoId ? { id: computed.promoId, code: promo.code } : null,
        supplySavingCents: cart.totals.supplySavingCents,
        promoDiscountCents: promoDiscount,
        subtotalCents: subtotal,
        discountCents: discount,
        shippingCents: shipping,
        taxCents,
        totalCents: total,
        taxCalculationId,
      },
    };
  }

  /**
   * Starts payment. One charge per double-click (EC-CHK-02): an identical request maps to the same idempotency key
   * and returns the same provider session. Prices and stock are rechecked here (CHK-8): any difference from what the
   * customer saw returns 409 `price_changed` with the changes, and nothing is charged until they accept.
   */
  async createSession(id: CartIdentity, req: CreateCheckoutRequest, viewer: Viewer | null, ip: string | null): Promise<CreateCheckoutResponse & { accessToken: string }> {
    if (!(await this.paymentsOpen())) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'payments_paused', 'Checkout is closed right now. Your cart is saved.');
    if (!viewer && !(await this.settings.get('GUEST_CHECKOUT_ENABLED'))) throw new ApiException(HttpStatus.UNAUTHORIZED, 'sign_in_required', 'Sign in to check out');
    const email = normaliseEmail(req.email);
    const c = await this.compute(id, { ...req, email }, viewer, ip);
    if (c.quote.cart.lines.length === 0) throw new ApiException(HttpStatus.CONFLICT, 'cart_empty', 'Your cart is empty.');
    if (c.quote.cart.checkoutBlocked) throw new ApiException(HttpStatus.CONFLICT, 'cart_blocked', 'Some items need your attention', { blockers: c.quote.cart.blockers });
    if (!c.snapshot) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'checkout_incomplete', c.quote.problems[0] ?? 'Some details need attention', { problems: c.quote.problems });
    if (c.quote.requiresDownloadAck && !req.acceptDownloadTerms) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'download_terms_required', "Please confirm that downloads can't be refunded once opened.");
    }
    if (c.snapshot.totalCents !== req.expectedTotalCents) {
      throw new ApiException(HttpStatus.CONFLICT, 'price_changed', 'Something changed', { changes: c.priceChanges, totalCents: c.snapshot.totalCents, previousTotalCents: req.expectedTotalCents });
    }
    // The customer has seen and accepted the current prices.
    if (c.priceChanges.length) await this.carts.acceptPrices(await this.carts.get(id, { viewer }));

    const providerLines = this.providerLines(c.snapshot.lines);
    // PAY-3: rebuilt from DB ratings, before anything reaches a provider (and again inside each provider).
    assertNoAdultLines(providerLines);

    const snapshot: CheckoutSnapshot = { ...c.snapshot, email, userId: viewer?.userId ?? null };
    const idempotencyKey = createHash('sha256')
      .update(JSON.stringify({ cart: snapshot.cartId, email, lines: snapshot.lines.map((l) => [l.cartItemId, l.copies, l.lineTotalCents, l.destination, l.addOns.map((a) => `${a.id}:${a.qty ?? 1}`).join(','), l.extraSupplySets ?? 0]), dest: snapshot.destinations, total: snapshot.totalCents }))
      .digest('hex');
    const accessToken = randomBytes(24).toString('base64url');
    const accessTokenHash = sha256(accessToken);

    const existing = await this.prisma.checkoutSession.findUnique({ where: { idempotencyKey } });
    if (existing && existing.status === 'open' && existing.providerSessionId) {
      await this.prisma.checkoutSession.update({ where: { id: existing.id }, data: { accessTokenHash } });
      return { sessionId: existing.id, redirectUrl: (existing.snapshot as unknown as CheckoutSnapshot).redirectUrl ?? '', totalCents: existing.totalCents, accessToken };
    }
    if (existing && existing.status === 'completed') throw new ApiException(HttpStatus.CONFLICT, 'already_paid', 'This order is already paid', { sessionId: existing.id });

    let session;
    try {
      session =
        existing ??
        (await this.prisma.checkoutSession.create({
          data: {
            storefront: 'main',
            cartId: snapshot.cartId,
            userId: snapshot.userId,
            email,
            provider: this.payments.name,
            idempotencyKey,
            accessTokenHash,
            snapshot: snapshot as unknown as Prisma.InputJsonValue,
            subtotalCents: snapshot.subtotalCents,
            discountCents: snapshot.discountCents,
            shippingCents: snapshot.shippingCents,
            taxCents: snapshot.taxCents,
            totalCents: snapshot.totalCents,
          },
        }));
    } catch (e) {
      // A concurrent identical click won the insert: answer with its session.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const won = await this.prisma.checkoutSession.findUniqueOrThrow({ where: { idempotencyKey } });
        return { sessionId: won.id, redirectUrl: (won.snapshot as unknown as CheckoutSnapshot).redirectUrl ?? '', totalCents: won.totalCents, accessToken };
      }
      throw e;
    }

    const web = this.env.PUBLIC_URL.replace(/\/$/, '');
    let redirectUrl: string;
    let providerSessionId: string;
    if (snapshot.totalCents === 0) {
      // P-R6: nothing to charge (100% promo). The PAY-3 guard above has run; the order is created right away.
      providerSessionId = `free_${session.id}`;
      redirectUrl = `${web}/order/confirmed?ref=${session.id}`;
    } else {
      const provider = await this.payments.createCheckout({
        reference: session.id,
        customerEmail: email,
        lines: providerLines,
        shippingCents: snapshot.shippingCents,
        taxCents: snapshot.taxCents,
        discountCents: snapshot.discountCents,
        idempotencyKey: `checkout:${idempotencyKey}`,
        successUrl: `${web}/order/confirmed?ref=${session.id}`,
        cancelUrl: `${web}/checkout?cancelled=1`,
      });
      providerSessionId = provider.sessionId;
      // The mock provider has no hosted page: send the browser to the dev payment page instead.
      redirectUrl = this.payments.name === 'mock' ? `${web}/checkout/test-payment?session=${encodeURIComponent(session.id)}` : provider.redirectUrl;
    }
    await this.prisma.checkoutSession.update({
      where: { id: session.id },
      data: { providerSessionId, accessTokenHash, snapshot: { ...snapshot, redirectUrl } as unknown as Prisma.InputJsonValue },
    });
    return { sessionId: session.id, redirectUrl, totalCents: snapshot.totalCents, accessToken };
  }

  /** One provider line per top-level cart line (a group pack is one line); the line price covers all copies. */
  providerLines(lines: SnapshotLine[]): CheckoutLine[] {
    const top = lines.filter((l) => !isChildLine(l.lineType));
    return top.map((l) => {
      const children = lines.filter((c) => c.parentCartItemId === l.cartItemId);
      const amount = l.lineTotalCents + children.reduce((n, c) => n + c.lineTotalCents, 0);
      const rating = [l, ...children].map((x) => x.rating).find((r) => isAdultRating(r)) ?? l.rating;
      const kitFormat = l.kitType === 'download' ? 'downloads' : l.kitType === 'full_kit' ? 'full kit' : 'prints';
      const name = l.lineType === 'bundle' ? `${l.kitName ?? 'Art bundle'}: ${children.length} designs, ${l.sizeLabel} ${kitFormat}` : l.lineType === 'group_pack' ? `${l.kitName ? `${l.kitName}, group` : 'Group pack'} for ${l.headCount}, ${l.sizeLabel}` : `${l.designTitle}, ${l.sizeLabel}${l.kitType === 'download' ? ', download' : `, ${l.copies} ${l.copies === 1 ? 'copy' : 'copies'}`}${l.addOns.length || (l.extraSupplySets ?? 0) > 0 ? ', with extras' : ''}`;
      return { name, rating, unitAmountCents: amount, quantity: 1 };
    });
  }
}

export function sha256(v: string): string {
  return createHash('sha256').update(v).digest('hex');
}
