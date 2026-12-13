import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { canTransitionOrder, ORDER_TRANSITIONS, type OrderStatus } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { ApiException } from '../common/api-exception';

/**
 * ORD-1 order state machine. The table is the contract (`ORDER_TRANSITIONS`); this service is the only writer of
 * `orders.status`, rejects illegal transitions and logs every one in `order_status_events`.
 */
@Injectable()
export class OrderStateService {
  constructor(private readonly prisma: PrismaService) {}

  async transition(orderId: string, to: OrderStatus, ctx: { actorId?: string | null; reason?: string | null }, tx?: Prisma.TransactionClient): Promise<void> {
    const run = async (db: Prisma.TransactionClient) => {
      // Row lock so two webhooks can't move the same order from the same state at once.
      const rows = await db.$queryRaw<Array<{ status: OrderStatus }>>`SELECT status FROM orders WHERE id = ${orderId} FOR UPDATE`;
      if (rows.length === 0) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Order not found');
      const from = rows[0].status;
      if (from === to) return;
      if (!canTransitionOrder(from, to)) {
        throw new ApiException(HttpStatus.CONFLICT, 'illegal_transition', `An order can't go from ${from} to ${to}`, { from, to, allowed: ORDER_TRANSITIONS[from] });
      }
      // paid -> delivered is only for download-only orders (DIG-6); anything shipped goes through production.
      if (from === 'paid' && to === 'delivered' && (await db.orderItem.count({ where: { orderId, kitType: { not: 'download' } } })) > 0) {
        throw new ApiException(HttpStatus.CONFLICT, 'illegal_transition', 'A shipped order is delivered only after it ships', { from, to, allowed: ORDER_TRANSITIONS[from] });
      }
      await db.order.update({ where: { id: orderId }, data: { status: to } });
      await db.orderStatusEvent.create({ data: { orderId, fromStatus: from, toStatus: to, actorId: ctx.actorId ?? null, reason: ctx.reason ?? null } });
    };
    if (tx) await run(tx);
    else await this.prisma.$transaction(run);
  }

  /** Walk through intermediate states when a partner jumps ahead (e.g. paid -> shipped logs paid -> in_production -> shipped). */
  async advanceTo(orderId: string, target: 'in_production' | 'shipped' | 'delivered', ctx: { actorId?: string | null; reason?: string | null }): Promise<void> {
    const path: OrderStatus[] = ['paid', 'in_production', 'shipped', 'delivered'];
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
      let current = order.status;
      if (current === 'on_hold') {
        await this.transition(orderId, 'in_production', ctx, tx);
        current = 'in_production';
      }
      const from = path.indexOf(current);
      const to = path.indexOf(target);
      if (from === -1 || from >= to) return;
      for (let i = from + 1; i <= to; i++) await this.transition(orderId, path[i], ctx, tx);
    });
  }
}
