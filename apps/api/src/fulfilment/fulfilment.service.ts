import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FulfilmentJob, PartnerStatusWebhook } from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApiException } from '../common/api-exception';
import { FULFILMENT_PROVIDER, type FulfilmentOrder, type FulfilmentProvider, type ShipToAddress } from '../providers/fulfilment/fulfilment-provider';
import { EmailService } from '../orders/email.service';
import { JobsService } from '../orders/jobs.service';
import { OrderStateService } from '../orders/order-state.service';
import { ORDER_INCLUDE, OrdersService, extrasLabels, trackingUrl } from '../orders/orders.service';
import type { JobOutcome } from './print-files.service';

interface ItemOptions {
  sizeCode?: string;
  supplySkus?: string[];
  addOns?: Array<{ sku: string; qty?: number }>;
}

/** One SKU entry per unit to pack (an add-on with qty 2 is two entries). */
const addOnSkus = (opts: ItemOptions) => (opts.addOns ?? []).flatMap((a) => Array.from({ length: Math.max(1, a.qty ?? 1) }, () => a.sku));

export function partnerSignature(secret: string, rawBody: Buffer | string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

/**
 * M8 fulfilment against the partner interface (mock for MVP).
 * FUL-2 submission per shipment with retries and a dead-letter queue; FUL-3 partner status webhooks mapped onto
 * shipments and the order state machine (ORD-1); EC-FUL-01/02/06 problem handling.
 */
@Injectable()
export class FulfilmentService {
  private readonly logger = new Logger('Fulfilment');

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly email: EmailService,
    private readonly jobs: JobsService,
    private readonly state: OrderStateService,
    private readonly orders: OrdersService,
    @Inject(FULFILMENT_PROVIDER) private readonly provider: FulfilmentProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async handleJob(raw: unknown): Promise<JobOutcome> {
    const job = FulfilmentJob.parse(raw);
    if (job.action === 'submit') {
      const shipments = await this.prisma.shipment.findMany({ where: { orderId: job.orderId, status: 'pending', deadLetteredAt: null, ...(job.shipmentId ? { id: job.shipmentId } : {}) } });
      let retry = false;
      for (const s of shipments) retry = (await this.submit(s.id)).retry || retry;
      return { retry };
    }
    if (job.action === 'sync_status') {
      for (const s of await this.prisma.shipment.findMany({ where: { orderId: job.orderId, partnerRef: { not: null } } })) {
        const st = await this.provider.getStatus(s.partnerRef!);
        await this.applyStatus({ eventId: `sync:${s.id}:${st.status}`, partnerRef: s.partnerRef!, status: st.status, carrier: st.carrier, trackingNumber: st.trackingNumber });
      }
      return { retry: false };
    }
    return { retry: false, detail: 'cancel is handled by OrdersService.cancel' };
  }

  /** Builds the partner order for one shipment. Gift parcels: message card, no prices on the slip (CHK-10). */
  async buildPartnerOrder(shipmentId: string): Promise<FulfilmentOrder> {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { order: true, items: { include: { orderItem: true } } } });
    const address = s.addressSnapshot as unknown as ShipToAddress;
    const showPrices = !(s.isGift && s.hidePrices);
    const parents = await this.prisma.orderItem.findMany({ where: { orderId: s.orderId, lineType: { in: ['group_pack', 'bundle'] } } });
    const lines: FulfilmentOrder['lines'] = [];
    for (const si of s.items) {
      const i = si.orderItem;
      const opts = i.options as ItemOptions;
      const parent = i.parentItemId ? parents.find((p) => p.id === i.parentItemId) : undefined;
      // Group-pack and kit (BUN-1) shared supplies are packed with the first child of the pack.
      const firstChild = parent ? s.items.find((x) => x.orderItem.parentItemId === parent.id)?.orderItemId === i.id : false;
      const parentOpts = (parent?.options ?? {}) as ItemOptions;
      lines.push({
        sizeCode: opts.sizeCode ?? '8x10',
        kit: i.kitType === 'full_kit' || (parent && firstChild && (parentOpts.supplySkus ?? []).length > 0) ? 'full_kit' : 'outline_only',
        quantity: si.quantity,
        supplySkus: [...(opts.supplySkus ?? []), ...addOnSkus(opts), ...(firstChild ? [...(parentOpts.supplySkus ?? []), ...addOnSkus(parentOpts)] : [])],
        printFileKey: i.printFileKey ?? '',
      });
    }
    return {
      orderId: s.orderId,
      orderNumber: s.order.number,
      address,
      methodCode: (s.methodCode as FulfilmentOrder['methodCode']) ?? 'standard',
      lines,
      packingSlip: {
        shipmentRef: `${s.order.number}-${s.destination + 1}`,
        gift: s.isGift,
        giftMessage: s.isGift ? s.giftMessage : null,
        showPrices,
        lines: s.items.map((si) => ({
          title: si.orderItem.designTitle,
          // FUL: the packer sees every extra on the slip (frames, brush sets, extra supply sets).
          detail: [si.orderItem.sizeLabel, si.orderItem.mediumName, ...extrasLabels(si.orderItem.options)].filter(Boolean).join(', '),
          quantity: si.quantity,
          ...(showPrices ? { lineTotalCents: si.orderItem.lineTotalCents } : {}),
        })),
      },
    };
  }

  /** FUL-2: one attempt. On failure count it; at the limit dead-letter, alert support and hold the order. */
  async submit(shipmentId: string): Promise<JobOutcome> {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { order: true } });
    if (s.status !== 'pending' || s.deadLetteredAt) return { retry: false, detail: 'not pending' };
    if (['cancelled', 'refunded'].includes(s.order.status)) return { retry: false, detail: 'order closed' };
    if (!(await this.settings.get('FULFILMENT_SUBMISSION_ENABLED'))) {
      if (s.order.status === 'paid') await this.state.transition(s.orderId, 'on_hold', { reason: 'fulfilment_submission_disabled' });
      return { retry: false, detail: 'submission disabled' };
    }
    try {
      const order = await this.buildPartnerOrder(shipmentId);
      if (order.lines.some((l) => !l.printFileKey)) throw new Error('print file missing');
      const { partnerRef } = await this.provider.submitOrder(order);
      await this.prisma.shipment.update({ where: { id: shipmentId }, data: { status: 'submitted', partnerRef, submitAttempts: { increment: 1 }, lastError: null } });
      return { retry: false, detail: partnerRef };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const updated = await this.prisma.shipment.update({ where: { id: shipmentId }, data: { submitAttempts: { increment: 1 }, lastError: message.slice(0, 500) } });
      const max = Number(await this.settings.get('FULFILMENT_MAX_SUBMIT_ATTEMPTS'));
      if (updated.submitAttempts < max) return { retry: true, detail: message };
      await this.deadLetter(shipmentId, s.order.number, message, updated.submitAttempts);
      return { retry: false, detail: `dead-lettered: ${message}` };
    }
  }

  private async deadLetter(shipmentId: string, orderNumber: string, error: string, attempts: number): Promise<void> {
    const s = await this.prisma.shipment.update({ where: { id: shipmentId }, data: { deadLetteredAt: new Date() } });
    await this.prisma.deadLetterJob.create({ data: { queue: 'fulfilment', payload: { orderId: s.orderId, action: 'submit', shipmentId }, error: error.slice(0, 1000), attempts } });
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: s.orderId } });
    if (order.status === 'paid') await this.state.transition(order.id, 'on_hold', { reason: 'fulfilment_dead_letter' });
    await this.email.queue('support.alert', this.env.SUPPORT_EMAIL, { title: `Fulfilment submission failed for ${orderNumber}`, detail: `Shipment ${shipmentId} failed ${attempts} times: ${error}. It is in the dead-letter queue.` });
  }

  /** FUL-3: verified, idempotent partner status webhook. */
  async handleWebhook(rawBody: Buffer | undefined, signature: string | undefined): Promise<{ received: true; duplicate?: boolean }> {
    if (!rawBody || !signature) throw new ApiException(HttpStatus.BAD_REQUEST, 'invalid_signature', 'Missing signature');
    const expected = Buffer.from(partnerSignature(this.env.FULFILMENT_WEBHOOK_SECRET, rawBody), 'hex');
    const given = Buffer.from(signature, 'hex');
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new ApiException(HttpStatus.BAD_REQUEST, 'invalid_signature', 'Invalid signature');
    let body: PartnerStatusWebhook;
    try {
      body = PartnerStatusWebhook.parse(JSON.parse(rawBody.toString('utf8')));
    } catch {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Malformed partner event');
    }
    try {
      await this.prisma.webhookEvent.create({ data: { source: `fulfilment:${this.provider.name}`, eventId: body.eventId, type: body.status } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { received: true, duplicate: true };
      throw e;
    }
    await this.applyStatus(body);
    await this.prisma.webhookEvent.update({ where: { source_eventId: { source: `fulfilment:${this.provider.name}`, eventId: body.eventId } }, data: { processedAt: new Date() } });
    return { received: true };
  }

  async applyStatus(ev: PartnerStatusWebhook): Promise<void> {
    const s = await this.prisma.shipment.findFirst({ where: { partnerRef: ev.partnerRef }, include: { order: true } });
    if (!s) {
      this.logger.warn(`partner event for unknown ref ${ev.partnerRef}`);
      return;
    }
    const order = s.order;
    if (['cancelled', 'refunded'].includes(order.status) && ev.status !== 'cancelled') return;
    const ctx = { reason: `partner:${ev.status}${ev.reason ? `:${ev.reason}` : ''}` };
    switch (ev.status) {
      case 'submitted':
        return;
      case 'in_production':
        await this.prisma.shipment.update({ where: { id: s.id }, data: { status: 'in_production' } });
        if (order.status === 'paid') await this.state.advanceTo(order.id, 'in_production', ctx);
        return;
      case 'shipped': {
        await this.prisma.shipment.update({ where: { id: s.id }, data: { status: 'shipped', carrier: ev.carrier ?? null, trackingNumber: ev.trackingNumber ?? null } });
        const address = s.addressSnapshot as { name?: string } | null;
        const all = await this.prisma.shipment.findMany({ where: { orderId: order.id, status: { not: 'cancelled' } } });
        await this.email.queue('order.shipped', order.email, {
          number: order.number,
          destinationName: all.length > 1 ? (address?.name ?? '') : '',
          carrier: ev.carrier ?? '',
          trackingNumber: ev.trackingNumber ?? '',
          trackingUrl: trackingUrl(ev.carrier ?? null, ev.trackingNumber ?? null) ?? '',
        });
        if (all.every((x) => x.status === 'shipped' || x.status === 'delivered')) await this.state.advanceTo(order.id, 'shipped', ctx);
        else if (order.status === 'paid') await this.state.advanceTo(order.id, 'in_production', ctx);
        return;
      }
      case 'delivered': {
        await this.prisma.shipment.update({ where: { id: s.id }, data: { status: 'delivered', ...(ev.trackingNumber ? { trackingNumber: ev.trackingNumber } : {}) } });
        const all = await this.prisma.shipment.findMany({ where: { orderId: order.id, status: { not: 'cancelled' } } });
        await this.email.queue('order.delivered', order.email, { number: order.number, orderUrl: this.orders.orderUrl(order) });
        if (all.every((x) => x.status === 'delivered')) await this.state.advanceTo(order.id, 'delivered', ctx);
        else if (all.every((x) => x.status === 'shipped' || x.status === 'delivered')) await this.state.advanceTo(order.id, 'shipped', ctx);
        return;
      }
      case 'problem':
        return this.problem(s.id, order.id, order.number, order.email, ev.reason ?? 'unknown');
      case 'cancelled':
        return this.partnerCancelled(s.id, order.id, ev.reason ?? 'unknown');
    }
  }

  private async problem(shipmentId: string, orderId: string, number: string, email: string, reason: string): Promise<void> {
    await this.prisma.shipment.update({ where: { id: shipmentId }, data: { status: 'problem', problemReason: reason } });
    if (reason === 'address_undeliverable') {
      // EC-FUL-06 / EC-GRO-05: only this parcel waits for a corrected address; the buyer is asked to fix it.
      await this.email.queue('shipment.address_problem', email, { number, orderUrl: this.orders.orderUrl({ id: orderId, number }) });
      return;
    }
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.status !== 'on_hold' && order.status !== 'delivered') await this.state.transition(orderId, 'on_hold', { reason: `partner_problem:${reason}` });
    await this.email.queue('support.alert', this.env.SUPPORT_EMAIL, { title: `Partner problem on ${number}: ${reason}`, detail: `Shipment ${shipmentId}.` });
    if (reason === 'print_file_rejected') {
      // EC-FUL-01: regenerate the print files once, then resubmit; a second rejection stays with support.
      const items = await this.prisma.shipmentItem.findMany({ where: { shipmentId }, include: { orderItem: true } });
      if (items.some((i) => i.orderItem.printRegenerations >= 1)) return;
      for (const i of items) {
        await this.prisma.orderItem.update({ where: { id: i.orderItemId }, data: { printRegenerations: { increment: 1 }, fileStatus: 'pending' } });
        await this.prisma.shipment.update({ where: { id: shipmentId }, data: { status: 'pending', partnerRef: null, submitAttempts: 0 } });
        await this.jobs.enqueue('print-files', { orderId, orderItemId: i.orderItemId, step: 'render' });
      }
    }
  }

  /** EC-FUL-02: the partner refused the content. Refund the shipment's items, open a moderation case. */
  private async partnerCancelled(shipmentId: string, orderId: string, reason: string): Promise<void> {
    await this.prisma.shipment.update({ where: { id: shipmentId }, data: { status: 'cancelled', problemReason: reason } });
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_INCLUDE });
    const items = await this.prisma.shipmentItem.findMany({ where: { shipmentId }, include: { orderItem: true } });
    if (reason === 'content_refused') {
      for (const designId of new Set(items.map((i) => i.orderItem.designId).filter((d): d is string => !!d))) {
        await this.prisma.moderationCase.create({ data: { queue: 'catalog', subjectType: 'design', subjectId: designId, reason: `Print partner refused content on order ${order.number}`, signals: { source: 'fulfilment', orderId } } });
      }
    }
    const allCancelled = order.shipments.every((s) => s.id === shipmentId || s.status === 'cancelled');
    const shipmentCents = items.reduce((n, i) => n + i.orderItem.lineTotalCents, 0) + order.shipments.find((s) => s.id === shipmentId)!.shippingCents;
    const amount = allCancelled ? order.totalCents - this.orders.openedDownloadsCents(order) : shipmentCents;
    const refunded = await this.orders.refund(order, amount, `refund:partner:${shipmentId}`);
    if (allCancelled && order.status !== 'refunded' && order.status !== 'cancelled') await this.state.transition(orderId, 'refunded', { reason: `partner_cancelled:${reason}` });
    await this.email.queue('order.refunded', order.email, { number: order.number, refundCents: refunded, reason: "Our print partner couldn't produce part of your order, so we've refunded it." });
    await this.email.queue('support.alert', this.env.SUPPORT_EMAIL, { title: `Partner cancelled a shipment on ${order.number}`, detail: `Reason: ${reason}. Refunded ${refunded} cents.` });
  }
}
