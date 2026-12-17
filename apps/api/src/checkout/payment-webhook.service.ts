import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ApiException } from '../common/api-exception';
import { PAYMENT_PROVIDER, type PaymentEvent, type PaymentProvider } from '../providers/payment/payment-provider';
import { OrdersService } from '../orders/orders.service';
import { OrderStateService } from '../orders/order-state.service';
import { IgnoredWebhookEvent, StripePaymentProvider } from './stripe-payment-provider';
import type { CheckoutSnapshot } from './checkout.service';

export interface WebhookResult {
  received: true;
  duplicate?: boolean;
  ignored?: string;
  orderId?: string;
}

/**
 * CHK-7 / PAY-1 / NFR-10: the payment webhook is the source of truth. Signature first; then each provider event id
 * is processed at most once (`webhook_events` row written in the same transaction as the order), and each
 * checkout session yields at most one order (EC-CHK-02). Closing the browser changes nothing (EC-CHK-01).
 */
@Injectable()
export class PaymentWebhookService {
  private readonly logger = new Logger('PaymentWebhook');

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly state: OrderStateService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider,
  ) {}

  async handle(providerName: string, rawBody: Buffer | undefined, signature: string | undefined): Promise<WebhookResult> {
    if (providerName !== this.payments.name || this.payments.name === 'none') throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Unknown payment provider');
    if (!rawBody) throw new ApiException(HttpStatus.BAD_REQUEST, 'invalid_signature', 'Missing body');
    let event: PaymentEvent;
    try {
      event = this.payments.parseWebhook(rawBody, signature);
    } catch (e) {
      if (e instanceof IgnoredWebhookEvent) return { received: true, ignored: e.eventType };
      throw e;
    }
    return this.process(event);
  }

  async process(event: PaymentEvent): Promise<WebhookResult> {
    const source = `payment:${this.payments.name}`;
    try {
      const outcome = await this.prisma.$transaction(
        async (tx) => {
          await tx.webhookEvent.create({ data: { source, eventId: event.eventId, type: event.type, processedAt: new Date() } });
          switch (event.type) {
            case 'payment.succeeded': {
              const session = await this.findSession(tx, event.reference, event.sessionId);
              if (!session) return { ignored: 'unknown_session' } as const;
              const created = await this.orders.createFromSession(tx, session.id, { provider: this.payments.name, paymentRef: event.paymentRef, amountCents: event.amountCents });
              return created ? ({ created } as const) : ({ duplicate: true } as const);
            }
            case 'payment.failed': {
              const session = await this.findSession(tx, event.reference, event.sessionId);
              // EC-CHK-03: the cart is untouched; the session is marked so the confirmation page can say so.
              if (session && session.status === 'open') await tx.checkoutSession.update({ where: { id: session.id }, data: { status: event.reason === 'expired' ? 'expired' : 'failed', failureReason: event.reason } });
              return { ignored: session ? undefined : 'unknown_session' } as const;
            }
            case 'refund.succeeded': {
              const payment = await tx.payment.findUnique({ where: { providerRef: event.paymentRef }, include: { order: true } });
              if (!payment) return { ignored: 'unknown_payment' } as const;
              const refunded = Math.max(payment.refundedCents, event.amountCents);
              await tx.payment.update({ where: { id: payment.id }, data: { refundedCents: refunded, status: refunded >= payment.amountCents ? 'refunded' : 'partially_refunded' } });
              if (refunded >= payment.amountCents && !['refunded', 'cancelled'].includes(payment.order.status)) {
                await this.state.transition(payment.orderId, 'refunded', { reason: 'refund.succeeded (provider)' }, tx);
              }
              return {} as const;
            }
          }
        },
        { timeout: 20_000 },
      );
      if ('created' in outcome && outcome.created) {
        await this.afterOrder(outcome.created.orderId, outcome.created.amountMismatch);
        return { received: true, orderId: outcome.created.orderId };
      }
      if ('duplicate' in outcome) return { received: true, duplicate: true };
      return { received: true, ...('ignored' in outcome && outcome.ignored ? { ignored: outcome.ignored } : {}) };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { received: true, duplicate: true };
      throw e;
    }
  }

  private async afterOrder(orderId: string, amountMismatch: boolean): Promise<void> {
    try {
      await this.orders.afterCreate(orderId, amountMismatch);
      if (this.payments instanceof StripePaymentProvider) await this.recordStripeTax(orderId);
    } catch (e) {
      // The order exists; side effects are retried by support tooling rather than failing the webhook.
      this.logger.error(`after-order side effects failed for ${orderId}: ${String(e)}`);
    }
  }

  /** Stripe Tax: turn the pre-payment calculation into a tax transaction for reporting. */
  private async recordStripeTax(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const session = order.checkoutSessionId ? await this.prisma.checkoutSession.findUnique({ where: { id: order.checkoutSessionId } }) : null;
    const calc = (session?.snapshot as unknown as CheckoutSnapshot | undefined)?.taxCalculationId;
    if (calc && this.payments instanceof StripePaymentProvider) {
      await this.payments.client.tax.transactions.createFromCalculation({ calculation: calc, reference: order.number }, { idempotencyKey: `tax:${order.id}` });
    }
  }

  private findSession(tx: Prisma.TransactionClient, reference: string, providerSessionId: string) {
    return tx.checkoutSession.findFirst({ where: { OR: [{ id: reference || '-' }, { providerSessionId: providerSessionId || '-' }] } });
  }

  /** P-R6: a $0 checkout has nothing to charge; the order is created at once, exactly once. */
  async completeFree(sessionId: string): Promise<WebhookResult> {
    const session = await this.prisma.checkoutSession.findUniqueOrThrow({ where: { id: sessionId } });
    if (session.totalCents !== 0) throw new ApiException(HttpStatus.CONFLICT, 'payment_required', 'Payment is required');
    const outcome = await this.prisma.$transaction((tx) => this.orders.createFromSession(tx, session.id, { provider: 'free', paymentRef: `free_${session.id}`, amountCents: 0 }));
    if (outcome) await this.afterOrder(outcome.orderId, outcome.amountMismatch);
    return { received: true, orderId: outcome?.orderId, duplicate: outcome ? undefined : true };
  }
}
