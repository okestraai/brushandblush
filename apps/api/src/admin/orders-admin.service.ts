import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AdminOrderQuery, OrderDto, OrderStatus, PromoCodeBody, RefundBody, ReprintBody } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import { ORDER_INCLUDE, OrdersService } from '../orders/orders.service';
import { OrderStateService } from '../orders/order-state.service';
import { EmailService } from '../orders/email.service';
import { JobsService } from '../orders/jobs.service';

interface Actor {
  userId: string;
  ip?: string | null;
}

export interface AdminOrderRow {
  id: string;
  number: string;
  email: string;
  status: OrderStatus;
  totalCents: number;
  itemCount: number;
  createdAt: string;
}

export interface AdminOrderDetail {
  order: OrderDto;
  refundableCents: number;
  refundedCents: number;
  notes: Array<{ id: string; body: string; authorEmail: string | null; at: string }>;
  problems: Array<{ id: string; kind: string; description: string; status: string; at: string }>;
  events: Array<{ from: string | null; to: string; reason: string | null; at: string }>;
}

const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Order not found');

/**
 * ADM-7 orders for support, built on commerce's services (OrdersService.refund, OrderStateService.transition,
 * JobsService): search, view, internal notes, hold / release, refund, reprint. ADM-6 promo codes. Every action is
 * audit-logged (ADM-10).
 */
@Injectable()
export class OrdersAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly orders: OrdersService,
    private readonly state: OrderStateService,
    private readonly email: EmailService,
    private readonly jobs: JobsService,
  ) {}

  async list(q: AdminOrderQuery): Promise<{ items: AdminOrderRow[]; total: number; page: number; pageSize: number }> {
    const term = q.q?.trim();
    const where: Prisma.OrderWhereInput = {
      ...(q.status ? { status: q.status as OrderStatus } : {}),
      ...(term ? { OR: [{ number: { contains: term, mode: 'insensitive' } }, { email: { contains: term, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, include: { _count: { select: { items: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.order.count({ where }),
    ]);
    return {
      items: rows.map((o) => ({ id: o.id, number: o.number, email: o.email, status: o.status, totalCents: o.totalCents, itemCount: o._count.items, createdAt: o.createdAt.toISOString() })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  private async load(number: string) {
    const order = await this.orders.findByNumber(number);
    if (!order) throw notFound();
    return order;
  }

  async detail(number: string, viewer: Actor): Promise<AdminOrderDetail> {
    const order = await this.load(number);
    const [notes, problems] = await Promise.all([
      this.prisma.orderNote.findMany({ where: { orderId: order.id }, include: { author: { select: { email: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.orderProblem.findMany({ where: { orderId: order.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const payment = order.payments.find((p) => p.status === 'succeeded' || p.status === 'partially_refunded' || p.status === 'refunded');
    // Support reads customer PII here: log the view (ADM-10).
    await this.audit.record({ actorId: viewer.userId, action: 'order.view', subjectType: 'order', subjectId: order.id, ip: viewer.ip });
    return {
      order: await this.orders.toDto(order, false),
      refundableCents: payment ? payment.amountCents - payment.refundedCents : 0,
      refundedCents: payment?.refundedCents ?? 0,
      notes: notes.map((n) => ({ id: n.id, body: n.body, authorEmail: n.author?.email ?? null, at: n.createdAt.toISOString() })),
      problems: problems.map((p) => ({ id: p.id, kind: p.kind, description: p.description, status: p.status, at: p.createdAt.toISOString() })),
      events: order.events.map((e) => ({ from: e.fromStatus, to: e.toStatus, reason: e.reason, at: e.createdAt.toISOString() })),
    };
  }

  async addNote(number: string, body: string, actor: Actor): Promise<{ id: string }> {
    const order = await this.load(number);
    return this.prisma.$transaction(async (tx) => {
      const note = await tx.orderNote.create({ data: { orderId: order.id, authorId: actor.userId, body } });
      await this.audit.record({ actorId: actor.userId, action: 'order.note', subjectType: 'order', subjectId: order.id, after: { noteId: note.id }, ip: actor.ip }, tx);
      return { id: note.id };
    });
  }

  /** Hold stops production (paid / in_production -> on_hold); release returns it to paid. Illegal moves are 409 (ORD-1). */
  async hold(number: string, reason: string, actor: Actor): Promise<void> {
    const order = await this.load(number);
    await this.prisma.$transaction(async (tx) => {
      await this.state.transition(order.id, 'on_hold', { actorId: actor.userId, reason }, tx);
      await this.audit.record({ actorId: actor.userId, action: 'order.hold', subjectType: 'order', subjectId: order.id, before: { status: order.status }, after: { status: 'on_hold', reason }, ip: actor.ip }, tx);
    });
  }

  async release(number: string, reason: string, actor: Actor): Promise<void> {
    const order = await this.load(number);
    if (order.status !== 'on_hold') throw new ApiException(HttpStatus.CONFLICT, 'illegal_transition', 'Only orders on hold can be released');
    await this.prisma.$transaction(async (tx) => {
      await this.state.transition(order.id, 'paid', { actorId: actor.userId, reason }, tx);
      await this.audit.record({ actorId: actor.userId, action: 'order.release', subjectType: 'order', subjectId: order.id, before: { status: 'on_hold' }, after: { status: 'paid', reason }, ip: actor.ip }, tx);
    });
  }

  /**
   * ORD-3 refund through the payment provider (commerce's OrdersService.refund). Omitted amount = everything left.
   * The idempotency key includes what was already refunded, so a double-click cannot refund twice.
   */
  async refund(number: string, body: RefundBody, actor: Actor): Promise<{ refundedCents: number; status: OrderStatus }> {
    const order = await this.load(number);
    const payment = order.payments.find((p) => p.status === 'succeeded' || p.status === 'partially_refunded');
    const refundable = payment ? payment.amountCents - payment.refundedCents : 0;
    if (refundable <= 0) throw new ApiException(HttpStatus.CONFLICT, 'nothing_to_refund', 'Nothing is left to refund on this order');
    const amount = body.amountCents ?? refundable;
    if (amount > refundable) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'invalid_amount', `At most ${refundable} cents can be refunded`);
    const refunded = await this.orders.refund(order, amount, `refund:admin:${order.id}:${payment!.refundedCents}:${amount}`);
    let status = order.status;
    if (refunded >= refundable && order.status !== 'refunded' && order.status !== 'cancelled') {
      await this.state.transition(order.id, 'refunded', { actorId: actor.userId, reason: body.reason });
      status = 'refunded';
    }
    await this.audit.record({ actorId: actor.userId, action: 'order.refund', subjectType: 'order', subjectId: order.id, before: { refundable }, after: { refundedCents: refunded, reason: body.reason, status }, ip: actor.ip });
    await this.email.queue('order.refunded', order.email, { number: order.number, refundCents: refunded, reason: body.reason });
    return { refundedCents: refunded, status };
  }

  /** Reprint chosen items: files are rendered again; shipped items go out in a new shipment to the original address. */
  async reprint(number: string, body: ReprintBody, actor: Actor): Promise<{ shipmentId: string | null; files: number }> {
    const order = await this.prisma.order.findUnique({ where: { number }, include: ORDER_INCLUDE });
    if (!order) throw notFound();
    if (['cancelled', 'refunded'].includes(order.status)) throw new ApiException(HttpStatus.CONFLICT, 'illegal_transition', 'Cancelled or refunded orders are not reprinted');
    const items = order.items.filter((i) => body.itemIds.includes(i.id) && i.lineType !== 'group_pack' && i.lineType !== 'bundle');
    if (items.length !== body.itemIds.length) throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Some items are not on this order');
    for (const item of items) {
      if (item.kitType === 'download') await this.prisma.orderItem.update({ where: { id: item.id }, data: { fileStatus: 'pending' } });
      await this.jobs.enqueue('print-files', { orderId: order.id, orderItemId: item.id, step: 'render' });
    }
    let shipmentId: string | null = null;
    const shipped = items.filter((i) => i.kitType !== 'download').map((i) => i.id);
    const original = order.shipments.find((s) => s.items.some((si) => shipped.includes(si.orderItemId)));
    if (shipped.length && original) {
      const reprint = await this.prisma.shipment.create({
        data: {
          orderId: order.id,
          destination: original.destination,
          addressSnapshot: original.addressSnapshot ?? Prisma.JsonNull,
          methodCode: original.methodCode,
          isGift: original.isGift,
          giftMessage: original.giftMessage,
          hidePrices: original.hidePrices,
          items: { create: original.items.filter((si) => shipped.includes(si.orderItemId)).map((si) => ({ orderItemId: si.orderItemId, quantity: si.quantity })) },
        },
      });
      shipmentId = reprint.id;
      await this.jobs.enqueue('fulfilment', { orderId: order.id, action: 'submit', shipmentId });
    }
    await this.audit.record({ actorId: actor.userId, action: 'order.reprint', subjectType: 'order', subjectId: order.id, after: { itemIds: body.itemIds, shipmentId, reason: body.reason }, ip: actor.ip });
    return { shipmentId, files: items.length };
  }

  // ── promo codes (ADM-6) ─────────────────────────────────────────────────────

  async promos() {
    return this.prisma.promoCode.findMany({ where: { storefront: 'main' }, orderBy: { createdAt: 'desc' } });
  }

  async createPromo(body: PromoCodeBody, actor: Actor) {
    const exists = await this.prisma.promoCode.findUnique({ where: { storefront_code: { storefront: 'main', code: body.code } } });
    if (exists) throw new ApiException(HttpStatus.CONFLICT, 'conflict', 'A promo code with this code already exists');
    return this.prisma.$transaction(async (tx) => {
      const promo = await tx.promoCode.create({ data: { ...body, storefront: 'main', expiresAt: body.expiresAt ? new Date(body.expiresAt) : null } });
      await this.audit.record({ actorId: actor.userId, action: 'promo.create', subjectType: 'promo_code', subjectId: promo.id, after: body, ip: actor.ip }, tx);
      return promo;
    });
  }

  async setPromoActive(id: string, active: boolean, actor: Actor) {
    const promo = await this.prisma.promoCode.findUnique({ where: { id } });
    if (!promo) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Promo code not found');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.promoCode.update({ where: { id }, data: { active } });
      await this.audit.record({ actorId: actor.userId, action: active ? 'promo.activate' : 'promo.deactivate', subjectType: 'promo_code', subjectId: id, before: { active: promo.active }, after: { active }, ip: actor.ip }, tx);
      return updated;
    });
  }
}
