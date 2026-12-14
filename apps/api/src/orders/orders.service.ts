import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isAdultRating, isChildLine, isParentLine, type AddressInput, type OrderDto, type OrderStatus, type ProblemReportRequest, type ShipmentDto } from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../providers/payment/payment-provider';
import { FULFILMENT_PROVIDER, type FulfilmentProvider } from '../providers/fulfilment/fulfilment-provider';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import { DownloadsService } from '../downloads/downloads.service';
import { CartService } from '../cart/cart.service';
import type { CheckoutSnapshot } from '../checkout/checkout.service';
import { checkAddress, shippableAddress } from '../checkout/address';
import { OrderStateService } from './order-state.service';
import { EmailService } from './email.service';
import { JobsService } from './jobs.service';
import { newOrderNumber, orderViewToken, verifyOrderViewToken } from './order-tokens';

export const ORDER_INCLUDE = {
  items: { orderBy: { id: 'asc' } },
  shipments: { include: { items: true }, orderBy: { destination: 'asc' } },
  events: { orderBy: { createdAt: 'asc' } },
  payments: true,
} as const satisfies Prisma.OrderInclude;
export type FullOrder = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

export interface OrderAccess {
  userId?: string | null;
  role?: string | null;
  viewToken?: string | null;
}

const CANCELLABLE: OrderStatus[] = ['paid', 'on_hold'];

export function trackingUrl(carrier: string | null, tracking: string | null): string | null {
  if (!tracking) return null;
  const c = (carrier ?? '').toLowerCase();
  if (c.includes('ups')) return `https://www.ups.com/track?tracknum=${encodeURIComponent(tracking)}`;
  if (c.includes('fedex')) return `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(tracking)}`;
  return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(tracking)}`;
}

/** Image types accepted for problem photos, sniffed from content, never from a name (NFR-7). */
function sniffImage(buf: Buffer): { ext: string; contentType: string } | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', contentType: 'image/jpeg' };
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', contentType: 'image/png' };
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', contentType: 'image/webp' };
  return null;
}

/** Extras snapshot on an order item (`options.addOns` with qty, `options.extraSupplySets`). Old orders have no qty: 1. */
export function orderItemExtras(options: unknown): { addOns: Array<{ name: string; qty: number }>; extraSupplySets: number; kitName: string | null } {
  const o = (options ?? {}) as { addOns?: Array<{ name?: string; qty?: number }>; extraSupplySets?: number; kitName?: string | null };
  return { addOns: (o.addOns ?? []).map((a) => ({ name: a.name ?? 'Extra', qty: a.qty ?? 1 })), extraSupplySets: o.extraSupplySets ?? 0, kitName: o.kitName ?? null };
}

/** "Frame, 8 x 10 x 2", "2 extra supply sets": for emails and packing slips. */
export function extrasLabels(options: unknown): string[] {
  const { addOns, extraSupplySets } = orderItemExtras(options);
  return [
    ...(extraSupplySets > 0 ? [`${extraSupplySets} extra supply ${extraSupplySets === 1 ? 'set' : 'sets'}`] : []),
    ...addOns.map((a) => `${a.name}${a.qty > 1 ? ` x ${a.qty}` : ''}`),
  ];
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger('OrdersService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly state: OrderStateService,
    private readonly email: EmailService,
    private readonly jobs: JobsService,
    private readonly downloads: DownloadsService,
    private readonly carts: CartService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider,
    @Inject(FULFILMENT_PROVIDER) private readonly fulfilment: FulfilmentProvider,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  viewToken(orderId: string): string {
    return orderViewToken(this.env.STORAGE_SIGNING_SECRET, orderId);
  }

  orderUrl(order: { id: string; number: string }): string {
    return `${this.env.PUBLIC_URL.replace(/\/$/, '')}/order/${order.number}?t=${this.viewToken(order.id)}`;
  }

  // ── creation (CHK-7: only from a verified payment) ─────────────────────────────

  /**
   * Builds the order from the checkout snapshot inside the caller's transaction. Returns null when the session
   * already has an order (a second event for the same payment). Item snapshots copy design, options and price
   * so later catalog edits never change an order (PRD §12).
   */
  async createFromSession(
    tx: Prisma.TransactionClient,
    sessionId: string,
    payment: { provider: string; paymentRef: string; amountCents: number },
  ): Promise<{ orderId: string; amountMismatch: boolean } | null> {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM checkout_sessions WHERE id = ${sessionId} FOR UPDATE`;
    if (locked.length === 0) return null;
    const session = await tx.checkoutSession.findUniqueOrThrow({ where: { id: sessionId } });
    if (session.orderId) return null;
    const snap = session.snapshot as unknown as CheckoutSnapshot;
    // PAY-3, once more at the last step: an adult-rated snapshot line is never turned into a paid order silently.
    if (snap.lines.some((l) => isAdultRating(l.rating))) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'adult_item_blocked', 'This item cannot be purchased');

    const limit = await this.settings.get('DOWNLOAD_LIMIT_PER_ITEM');
    let number = newOrderNumber();
    while (await tx.order.findUnique({ where: { number }, select: { id: true } })) number = newOrderNumber();
    const gift = snap.destinations.find((d) => d.gift);
    const order = await tx.order.create({
      data: {
        storefront: 'main',
        number,
        userId: snap.userId,
        email: snap.email,
        status: 'paid',
        subtotalCents: snap.subtotalCents,
        discountCents: snap.discountCents,
        shippingCents: snap.shippingCents,
        taxCents: snap.taxCents,
        totalCents: snap.totalCents,
        promoCodeId: snap.promo?.id ?? null,
        isGift: !!gift,
        giftMessage: gift?.gift?.message ?? null,
        hidePricesOnSlip: gift?.gift?.hidePrices ?? false,
        shippingAddress: (snap.destinations[0]?.address as unknown as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        checkoutSessionId: session.id,
      },
    });
    await tx.order.update({ where: { id: order.id }, data: { accessTokenHash: createHash('sha256').update(this.viewToken(order.id)).digest('hex') } });
    await tx.orderStatusEvent.create({ data: { orderId: order.id, fromStatus: null, toStatus: 'paid', reason: `payment.succeeded via ${payment.provider}` } });

    const idByCartItem = new Map<string, string>();
    for (const l of snap.lines) {
      const item = await tx.orderItem.create({
        data: {
          orderId: order.id,
          lineType: l.lineType,
          parentItemId: l.parentCartItemId ? (idByCartItem.get(l.parentCartItemId) ?? null) : null,
          headCount: l.lineType === 'group_pack' ? l.headCount : null,
          bundleId: l.bundleId ?? null,
          designId: l.designId,
          designTitle: l.designTitle,
          rating: l.rating,
          sizeLabel: l.sizeLabel,
          mediumName: l.mediumName,
          kitType: l.kitType,
          format: null,
          quantity: l.copies,
          unitPriceCents: l.lineTotalCents,
          lineTotalCents: l.lineTotalCents,
          options: {
            designSlug: l.designSlug,
            sizeCode: l.sizeCode,
            widthIn: l.widthIn,
            heightIn: l.heightIn,
            mediumCode: l.mediumCode,
            surface: l.surface,
            inkProfile: l.inkProfile,
            supplySet: l.supplySet,
            supplySkus: l.supplySkus,
            addOns: l.addOns.map((a) => ({ ...a, qty: a.qty ?? 1 })),
            extraSupplySets: l.extraSupplySets ?? 0,
            sharesSupplySet: l.sharesSupplySet,
            destination: l.destination,
            kitName: l.kitName ?? null,
          },
          // BUN-4: a download kit's parent records the format only; its files are the child lines.
          downloadLimit: l.kitType === 'download' && !isParentLine(l.lineType) ? limit : null,
        },
      });
      idByCartItem.set(l.cartItemId, item.id);
    }
    // CFG-8 / FUL-11: one shipment per destination, each with its own address, method, gift options and tracking.
    for (const d of snap.destinations) {
      const shipLines = snap.lines.filter((l) => l.kitType !== 'download' && l.destination === d.index && !isParentLine(l.lineType));
      if (shipLines.length === 0) continue;
      await tx.shipment.create({
        data: {
          orderId: order.id,
          destination: d.index,
          addressSnapshot: d.address as unknown as Prisma.InputJsonValue,
          methodCode: d.methodCode,
          shippingCents: d.shippingCents,
          isGift: !!d.gift,
          giftMessage: d.gift?.message || null,
          hidePrices: d.gift?.hidePrices ?? false,
          items: { create: shipLines.map((l) => ({ orderItemId: idByCartItem.get(l.cartItemId)!, quantity: l.copies })) },
        },
      });
    }
    await tx.payment.create({
      data: { orderId: order.id, provider: payment.provider, providerRef: payment.paymentRef, amountCents: payment.amountCents, status: 'succeeded', idempotencyKey: `payment:${session.id}` },
    });
    // Supply inventory (FUL-5): one unit per packed set and per add-on.
    const skuCounts = new Map<string, number>();
    for (const l of snap.lines) {
      for (const sku of l.supplySkus) skuCounts.set(sku, (skuCounts.get(sku) ?? 0) + 1);
      for (const a of l.addOns) skuCounts.set(a.sku, (skuCounts.get(a.sku) ?? 0) + (a.qty ?? 1));
    }
    // S2-2: never below zero. The decrement only applies where the stock covers it (atomic under concurrent orders);
    // the money is already taken, so a short SKU holds the order for support instead of refusing it.
    const short: string[] = [];
    for (const [sku, n] of skuCounts) {
      const { count } = await tx.supplyItem.updateMany({ where: { sku, stock: { gte: n } }, data: { stock: { decrement: n } } });
      if (count === 0) short.push(sku);
    }
    // CHK-5: count the redemption; single-use codes are keyed on the normalised email and the account (M34-F03).
    if (snap.promo) {
      await tx.promoCode.update({ where: { id: snap.promo.id }, data: { usesCount: { increment: 1 } } });
      await tx.promoRedemption.createMany({ data: [{ promoCodeId: snap.promo.id, orderId: order.id, email: snap.email, userId: snap.userId }], skipDuplicates: true });
    }
    await tx.checkoutSession.update({ where: { id: session.id }, data: { status: 'completed', orderId: order.id } });
    await this.carts.removePurchased(snap.cartId, snap.lines.map((l) => l.cartItemId), tx);

    const amountMismatch = payment.amountCents !== snap.totalCents;
    if (amountMismatch) await this.state.transition(order.id, 'on_hold', { reason: `amount_mismatch: paid ${payment.amountCents}, expected ${snap.totalCents}` }, tx);
    else if (short.length) await this.state.transition(order.id, 'on_hold', { reason: `stock_short: ${short.join(',')}` }, tx);
    return { orderId: order.id, amountMismatch };
  }

  /** Side effects after the order commits: confirmation email (ORD-2), file rendering (FUL-1, DIG-2), alerts. */
  async afterCreate(orderId: string, amountMismatch: boolean): Promise<void> {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_INCLUDE });
    const hasShipped = order.items.some((i) => i.kitType !== 'download');
    await this.email.queue('order.confirmation', order.email, {
      number: order.number,
      hasShipped,
      lines: order.items
        .filter((i) => !isChildLine(i.lineType))
        .map((i) => ({
          title:
            i.lineType === 'bundle'
              ? `${orderItemExtras(i.options).kitName ?? 'Art bundle'}: ${order.items.filter((c) => c.parentItemId === i.id).length} designs`
              : i.lineType === 'group_pack'
                ? `${orderItemExtras(i.options).kitName ?? 'Group pack'} for ${i.headCount}`
                : i.designTitle,
          detail: [i.sizeLabel, i.mediumName, i.kitType === 'download' ? 'Download' : `${i.quantity} ${i.quantity === 1 ? 'copy' : 'copies'}`, ...extrasLabels(i.options)].filter(Boolean).join(', '),
          totalCents: i.lineTotalCents + order.items.filter((c) => c.parentItemId === i.id).reduce((n, c) => n + c.lineTotalCents, 0),
        })),
      subtotalCents: order.subtotalCents,
      discountCents: order.discountCents,
      shippingCents: order.shippingCents,
      taxCents: order.taxCents,
      totalCents: order.totalCents,
      orderUrl: this.orderUrl(order),
    });
    // Files: every download, and the printed outline of every shipped line (group-pack parents print nothing).
    for (const item of order.items.filter((i) => !isParentLine(i.lineType))) {
      await this.jobs.enqueue('print-files', { orderId: order.id, orderItemId: item.id, step: 'render' });
    }
    const stockShort = order.events.find((e) => e.reason?.startsWith('stock_short:'));
    if (stockShort) {
      await this.email.queue('support.alert', this.env.SUPPORT_EMAIL, { title: `Order ${order.number} on hold: supplies short`, detail: `Not enough stock to pack ${stockShort.reason!.slice('stock_short: '.length)}. Restock or contact the buyer before production.` });
    }
    if (amountMismatch) {
      await this.email.queue('support.alert', this.env.SUPPORT_EMAIL, { title: `Order ${order.number} on hold: amount mismatch`, detail: 'The amount paid differs from the checkout total. Check the payment before production.' });
    }
  }

  // ── reads ───────────────────────────────────────────────────────────────────

  async findByNumber(number: string): Promise<FullOrder | null> {
    return this.prisma.order.findUnique({ where: { number }, include: ORDER_INCLUDE });
  }

  canAccess(order: { id: string; userId: string | null }, access: OrderAccess): boolean {
    if (access.userId && order.userId === access.userId) return true;
    if (access.role === 'owner' || access.role === 'support') return true;
    return verifyOrderViewToken(this.env.STORAGE_SIGNING_SECRET, order.id, access.viewToken);
  }

  async getForAccess(number: string, access: OrderAccess): Promise<FullOrder> {
    const order = await this.findByNumber(number);
    // Same 404 whether the order is missing or not yours: order numbers are not an oracle.
    if (!order || !this.canAccess(order, access)) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', "We can't find that order");
    return order;
  }

  async toDto(order: FullOrder, withDownloads = true): Promise<OrderDto> {
    const shipments: ShipmentDto[] = order.shipments.map((s) => ({
      id: s.id,
      destination: s.destination,
      status: s.status,
      methodCode: s.methodCode,
      carrier: s.carrier,
      trackingNumber: s.trackingNumber,
      trackingUrl: trackingUrl(s.carrier, s.trackingNumber),
      address: (s.addressSnapshot as AddressInput | null) ?? null,
      isGift: s.isGift,
      problemReason: s.problemReason,
    }));
    return {
      number: order.number,
      status: order.status,
      email: order.email,
      createdAt: order.createdAt.toISOString(),
      items: order.items.map((i) => ({
        id: i.id,
        lineType: i.lineType,
        parentId: i.parentItemId,
        designId: i.designId,
        designTitle: i.designTitle,
        sizeLabel: i.sizeLabel,
        mediumName: i.mediumName,
        kitType: i.kitType,
        copies: i.quantity,
        lineTotalCents: i.lineTotalCents,
        ...orderItemExtras(i.options),
      })),
      shipments,
      subtotalCents: order.subtotalCents,
      discountCents: order.discountCents,
      shippingCents: order.shippingCents,
      taxCents: order.taxCents,
      totalCents: order.totalCents,
      isGift: order.isGift,
      canCancel: CANCELLABLE.includes(order.status),
      timeline: order.events.map((e) => ({ from: e.fromStatus, to: e.toStatus, at: e.createdAt.toISOString(), reason: e.reason })),
      downloads: withDownloads ? await this.downloads.filesFor(order.id) : [],
    };
  }

  async listForUser(userId: string): Promise<OrderDto[]> {
    const orders = await this.prisma.order.findMany({ where: { userId, storefront: 'main' }, include: ORDER_INCLUDE, orderBy: { createdAt: 'desc' }, take: 50 });
    return Promise.all(orders.map((o) => this.toDto(o, false)));
  }

  // ── refunds and cancellation (ORD-3, DIG-9, EC-FUL-07) ─────────────────────────

  /** Refund through the provider; idempotent per key. Opened downloads are excluded unless `includeOpenedDownloads`. */
  async refund(order: FullOrder, amountCents: number, key: string): Promise<number> {
    const payment = order.payments.find((p) => p.status === 'succeeded' || p.status === 'partially_refunded');
    const refundable = payment ? payment.amountCents - payment.refundedCents : 0;
    const amount = Math.min(amountCents, refundable);
    if (!payment || amount <= 0) return 0;
    if (payment.provider !== 'free') await this.payments.refund(payment.providerRef!, amount, key);
    const refunded = payment.refundedCents + amount;
    await this.prisma.payment.update({ where: { id: payment.id }, data: { refundedCents: refunded, status: refunded >= payment.amountCents ? 'refunded' : 'partially_refunded' } });
    return amount;
  }

  openedDownloadsCents(order: FullOrder): number {
    return order.items.filter((i) => i.kitType === 'download' && i.firstDownloadedAt).reduce((n, i) => n + i.lineTotalCents, 0);
  }

  async cancel(number: string, access: OrderAccess): Promise<OrderDto> {
    const order = await this.getForAccess(number, access);
    if (!CANCELLABLE.includes(order.status)) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        'cancel_not_allowed',
        order.status === 'cancelled' || order.status === 'refunded'
          ? 'This order is already cancelled.'
          : "Production has started, so this order can't be cancelled. If something's wrong when it arrives, report a problem.",
      );
    }
    // A shipment already with the partner must be cancelled there first.
    for (const s of order.shipments.filter((x) => x.partnerRef && x.status !== 'cancelled')) {
      const res = await this.fulfilment.cancel(s.partnerRef!);
      if (!res.cancelled) throw new ApiException(HttpStatus.CONFLICT, 'cancel_not_allowed', "Production has started, so this order can't be cancelled. If something's wrong when it arrives, report a problem.");
    }
    const amount = order.totalCents - this.openedDownloadsCents(order);
    const refunded = await this.refund(order, amount, `refund:cancel:${order.id}`);
    await this.prisma.$transaction(async (tx) => {
      await this.state.transition(order.id, 'cancelled', { actorId: access.userId ?? null, reason: 'customer_cancelled' }, tx);
      await tx.shipment.updateMany({ where: { orderId: order.id }, data: { status: 'cancelled' } });
      for (const item of order.items) {
        const opts = item.options as { supplySkus?: string[]; addOns?: Array<{ sku: string; qty?: number }> };
        for (const sku of opts.supplySkus ?? []) await tx.supplyItem.updateMany({ where: { sku }, data: { stock: { increment: 1 } } });
        for (const a of opts.addOns ?? []) await tx.supplyItem.updateMany({ where: { sku: a.sku }, data: { stock: { increment: a.qty ?? 1 } } });
      }
    });
    await this.email.queue('order.cancelled', order.email, { number: order.number, refundCents: refunded });
    return this.toDto((await this.findByNumber(number))!);
  }

  // ── problems (ORD-4) ───────────────────────────────────────────────────────

  async reportProblem(number: string, access: OrderAccess, req: ProblemReportRequest): Promise<{ id: string }> {
    const order = await this.getForAccess(number, access);
    if (req.kind === 'faulty_file' && !order.items.some((i) => i.kitType === 'download')) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'This order has no files');
    const keys: string[] = [];
    for (const p of req.photos) {
      const buf = Buffer.from(p.dataBase64.replace(/^data:[^,]*,/, ''), 'base64');
      if (buf.length === 0 || buf.length > 3 * 1024 * 1024) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Each photo must be under 3 MB');
      const type = sniffImage(buf);
      if (!type) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Photos must be JPEG, PNG or WebP');
      const key = `problems/${order.id}/${randomUUID()}.${type.ext}`;
      await this.storage.put({ container: 'uploads', key, body: buf, contentType: type.contentType });
      keys.push(key);
    }
    const problem = await this.prisma.orderProblem.create({ data: { orderId: order.id, kind: req.kind, description: req.description, photoKeys: keys } });
    await this.email.queue('order.problem_received', order.email, { number: order.number });
    await this.email.queue('support.alert', this.env.SUPPORT_EMAIL, { title: `Problem reported on ${order.number}: ${req.kind}`, detail: `${req.description}\nPhotos: ${keys.length}` });
    return { id: problem.id };
  }

  /** Support decides the outcome: a reprint (new shipment of the same items) or a refund. Audited (ADM-10). */
  async resolveProblem(problemId: string, outcome: 'reprint' | 'refund', actorId: string, ip: string | null): Promise<void> {
    const problem = await this.prisma.orderProblem.findUnique({ where: { id: problemId } });
    if (!problem || problem.status !== 'open') throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Problem not found or already resolved');
    const order = (await this.prisma.order.findUnique({ where: { id: problem.orderId }, include: ORDER_INCLUDE }))!;
    if (outcome === 'refund') {
      const amount = await this.refund(order, order.totalCents, `refund:problem:${problem.id}`);
      if (amount > 0 && order.status !== 'refunded' && order.status !== 'cancelled') await this.state.transition(order.id, 'refunded', { actorId, reason: `problem:${problem.kind}` });
      await this.email.queue('order.refunded', order.email, { number: order.number, refundCents: amount, reason: 'Sorry about the trouble with your order.' });
    } else if (problem.kind === 'faulty_file') {
      for (const item of order.items.filter((i) => i.kitType === 'download' && !isParentLine(i.lineType))) {
        await this.prisma.orderItem.update({ where: { id: item.id }, data: { fileStatus: 'pending', downloadCount: 0 } });
        await this.jobs.enqueue('print-files', { orderId: order.id, orderItemId: item.id, step: 'render' });
      }
    } else {
      const original = order.shipments[0];
      if (original) {
        const reprint = await this.prisma.shipment.create({
          data: {
            orderId: order.id,
            destination: original.destination,
            addressSnapshot: original.addressSnapshot ?? Prisma.JsonNull,
            methodCode: original.methodCode,
            isGift: original.isGift,
            giftMessage: original.giftMessage,
            hidePrices: original.hidePrices,
            items: { create: original.items.map((i) => ({ orderItemId: i.orderItemId, quantity: i.quantity })) },
          },
        });
        await this.jobs.enqueue('fulfilment', { orderId: order.id, action: 'submit', shipmentId: reprint.id });
      }
    }
    await this.prisma.orderProblem.update({ where: { id: problem.id }, data: { status: 'resolved', outcome, resolvedById: actorId, resolvedAt: new Date() } });
    await this.audit.record({ actorId, action: `order.problem.${outcome}`, subjectType: 'order', subjectId: order.id, before: { problem: problem.id }, after: { outcome }, ip });
  }

  // ── downloads (DIG-5) ──────────────────────────────────────────────────────

  /** EC-DIG-01: new links from order history (signed-in) or emailed to the order address (guest link). */
  async reissueDownloads(number: string, access: OrderAccess): Promise<OrderDto> {
    const order = await this.getForAccess(number, access);
    const files = await this.downloads.filesFor(order.id);
    if (files.length === 0) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'This order has no files');
    await this.email.queue('order.files_ready', order.email, { number: order.number, files, ttlHours: await this.settings.get('DOWNLOAD_LINK_TTL_HOURS'), orderUrl: this.orderUrl(order) });
    return { ...(await this.toDto(order, false)), downloads: files };
  }

  /** EC-DIG-02: support resets an item's download count after a check. Audited. */
  async resetDownloads(number: string, itemId: string, actorId: string, ip: string | null): Promise<void> {
    const order = await this.findByNumber(number);
    const item = order?.items.find((i) => i.id === itemId && i.kitType === 'download' && !isParentLine(i.lineType));
    if (!order || !item) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Item not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.orderItem.update({ where: { id: item.id }, data: { downloadCount: 0 } });
      await this.audit.record({ actorId, action: 'order.download_limit_reset', subjectType: 'order_item', subjectId: item.id, before: { downloadCount: item.downloadCount }, after: { downloadCount: 0 }, ip }, tx);
    });
  }

  // ── shipments (EC-FUL-06) ──────────────────────────────────────────────────

  /** The customer fixes an undeliverable address; that shipment alone goes back to the partner. */
  async correctShipmentAddress(number: string, shipmentId: string, access: OrderAccess, address: AddressInput): Promise<OrderDto> {
    const order = await this.getForAccess(number, access);
    const shipment = order.shipments.find((s) => s.id === shipmentId);
    if (!shipment) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Shipment not found');
    if (shipment.status !== 'problem' && shipment.status !== 'pending') throw new ApiException(HttpStatus.CONFLICT, 'shipment_in_progress', 'This parcel is already on its way');
    const check = checkAddress(address);
    if (check.status !== 'ok' && check.status !== 'suggested') throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'address_invalid', check.message ?? 'Check the address');
    await this.prisma.shipment.update({
      where: { id: shipment.id },
      data: { addressSnapshot: shippableAddress(address, check) as unknown as Prisma.InputJsonValue, status: 'pending', partnerRef: null, problemReason: null, submitAttempts: 0, deadLetteredAt: null },
    });
    await this.jobs.enqueue('fulfilment', { orderId: order.id, action: 'submit', shipmentId: shipment.id });
    return this.toDto((await this.findByNumber(number))!);
  }
}
