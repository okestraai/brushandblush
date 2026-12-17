import { HttpStatus } from '@nestjs/common';
import Stripe from 'stripe';
import { ApiException } from '../common/api-exception';
import {
  assertNoAdultLines,
  assertValidAmounts,
  assertValidRefundAmount,
  checkoutTotal,
  type CheckoutSession,
  type CreateCheckoutInput,
  type PaymentEvent,
  type PaymentProvider,
} from '../providers/payment/payment-provider';

/** A verified webhook the store doesn't act on (e.g. `payment_intent.created`). The controller answers 200. */
export class IgnoredWebhookEvent extends Error {
  constructor(
    readonly eventId: string,
    readonly eventType: string,
  ) {
    super(`ignored ${eventType}`);
  }
}

/** Cents sent to a provider are positive integers (M1-F12). */
/**
 * PAY-1: Stripe Checkout (hosted page, so card data never touches us: NFR-4), idempotency keys on every write,
 * signature-verified webhooks (`stripe.webhooks.constructEvent`). Tax was already calculated with Stripe Tax and is
 * charged as its own line, so the amount charged is exactly the total the customer saw (CHK-4, CHK-8).
 * PAY-3: `assertNoAdultLines` runs before any call to Stripe. Only the stripe driver constructs this class.
 */
export class StripePaymentProvider implements PaymentProvider {
  readonly name = 'stripe';

  constructor(
    private readonly stripe: Stripe,
    private readonly webhookSecret: string,
  ) {}

  static fromKeys(secretKey: string, webhookSecret: string): StripePaymentProvider {
    if (!secretKey || !webhookSecret) throw new Error('PAYMENT_DRIVER=stripe needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET');
    return new StripePaymentProvider(new Stripe(secretKey, { apiVersion: '2025-02-24.acacia', maxNetworkRetries: 2, appInfo: { name: 'Brush and Blush' } }), webhookSecret);
  }

  get client(): Stripe {
    return this.stripe;
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession> {
    assertNoAdultLines(input.lines);
    // M1-F12: the shared validators (positive integer cents, non-negative extras, positive total).
    assertValidAmounts(input);
    const total = checkoutTotal(input);

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = input.lines.map((l) => ({
      quantity: l.quantity,
      price_data: { currency: 'usd', unit_amount: l.unitAmountCents, product_data: { name: l.name.slice(0, 250) } },
    }));
    if (input.taxCents > 0) lineItems.push({ quantity: 1, price_data: { currency: 'usd', unit_amount: input.taxCents, product_data: { name: 'Sales tax' } } });

    let discounts: Stripe.Checkout.SessionCreateParams.Discount[] | undefined;
    if (input.discountCents > 0) {
      const coupon = await this.stripe.coupons.create(
        { amount_off: input.discountCents, currency: 'usd', duration: 'once', max_redemptions: 1, name: 'Promo' },
        { idempotencyKey: `${input.idempotencyKey}:coupon` },
      );
      discounts = [{ coupon: coupon.id }];
    }
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: 'payment',
        client_reference_id: input.reference,
        customer_email: input.customerEmail,
        line_items: lineItems,
        discounts,
        shipping_options:
          input.shippingCents > 0
            ? [{ shipping_rate_data: { display_name: 'Shipping', type: 'fixed_amount', fixed_amount: { amount: input.shippingCents, currency: 'usd' } } }]
            : undefined,
        // The Stripe account is shared with another Okestra product (DECISIONS 2026-12-16): tag every payment with the
        // store and put Brush & Blush on the card statement.
        metadata: { reference: input.reference, store: "brushblush" },
        payment_intent_data: {
          // Shows in the Description column of the Stripe payments list, next to DocuIntelli's own payments.
          description: `Brush & Blush order (checkout ${input.reference})`,
          metadata: { reference: input.reference, store: "brushblush" },
          statement_descriptor_suffix: "BRUSHBLUSH",
        },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
      },
      { idempotencyKey: input.idempotencyKey },
    );
    if (!session.url) throw new ApiException(HttpStatus.BAD_GATEWAY, 'payment_unavailable', "We couldn't reach the payment service. You haven't been charged. Try again.");
    return { sessionId: session.id, redirectUrl: session.url, amountCents: session.amount_total ?? total };
  }

  /** CHK-7: throws `invalid_signature` on a bad signature, `IgnoredWebhookEvent` for events the store doesn't use. */
  parseWebhook(rawBody: Buffer, signature: string | undefined): PaymentEvent {
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signature ?? '', this.webhookSecret);
    } catch {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'invalid_signature', 'Webhook signature mismatch');
    }
    return mapStripeEvent(event);
  }

  async refund(paymentRef: string, amountCents: number, idempotencyKey: string): Promise<{ refundId: string }> {
    assertValidRefundAmount(amountCents);
    const refund = await this.stripe.refunds.create({ payment_intent: paymentRef, amount: amountCents }, { idempotencyKey });
    return { refundId: refund.id };
  }
}

const ref = (v: string | { id: string } | null | undefined): string => (typeof v === 'string' ? v : (v?.id ?? ''));

export function mapStripeEvent(event: Stripe.Event): PaymentEvent {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const s = event.data.object;
      // Delayed methods complete the session unpaid; their async_payment_succeeded event carries the money.
      if (s.payment_status !== 'paid') throw new IgnoredWebhookEvent(event.id, `${event.type}:${s.payment_status}`);
      return {
        type: 'payment.succeeded',
        eventId: event.id,
        sessionId: s.id,
        reference: s.client_reference_id ?? s.metadata?.reference ?? '',
        paymentRef: ref(s.payment_intent) || s.id,
        amountCents: s.amount_total ?? 0,
      };
    }
    case 'checkout.session.async_payment_failed':
    case 'checkout.session.expired': {
      const s = event.data.object;
      return { type: 'payment.failed', eventId: event.id, sessionId: s.id, reference: s.client_reference_id ?? s.metadata?.reference ?? '', reason: event.type === 'checkout.session.expired' ? 'expired' : 'async_payment_failed' };
    }
    case 'charge.refunded': {
      const c = event.data.object;
      return { type: 'refund.succeeded', eventId: event.id, paymentRef: ref(c.payment_intent), amountCents: c.amount_refunded };
    }
    default:
      throw new IgnoredWebhookEvent(event.id, event.type);
  }
}
