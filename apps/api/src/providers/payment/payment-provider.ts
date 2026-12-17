import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { isAdultRating, type DesignRating } from '@bb/contracts';
import { ApiException } from '../../common/api-exception';

/** PAY-1: Stripe is the first implementation; the store never sees card data (NFR-4). */
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export interface CheckoutLine {
  name: string;
  /** Snapshot rating; used by the PAY-3 guard. */
  rating: DesignRating;
  unitAmountCents: number;
  quantity: number;
}

export interface CreateCheckoutInput {
  /** Reference the webhook will carry back (cart or draft-order id). */
  reference: string;
  customerEmail?: string;
  lines: CheckoutLine[];
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  /** Stable per attempt; retries with the same key return the same session. */
  idempotencyKey: string;
  successUrl: string;
  cancelUrl: string;
}

export interface CheckoutSession {
  sessionId: string;
  redirectUrl: string;
  amountCents: number;
}

export type PaymentEvent =
  | { type: 'payment.succeeded'; eventId: string; sessionId: string; reference: string; paymentRef: string; amountCents: number }
  | { type: 'payment.failed'; eventId: string; sessionId: string; reference: string; reason: string }
  | { type: 'refund.succeeded'; eventId: string; paymentRef: string; amountCents: number };

export interface PaymentProvider {
  readonly name: string;
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession>;
  /** CHK-7: webhooks are the source of truth. Throws on a bad signature. */
  parseWebhook(rawBody: Buffer, signature: string | undefined): PaymentEvent;
  refund(paymentRef: string, amountCents: number, idempotencyKey: string): Promise<{ refundId: string }>;
}

/**
 * PAY-3, enforced per line inside every provider: no adult-rated item can ever reach a charge.
 * In the MVP adult ratings cannot even be stored (DB CHECK), so this is the last line of defence.
 */
export function assertNoAdultLines(lines: CheckoutLine[]): void {
  const bad = lines.filter((l) => isAdultRating(l.rating));
  if (bad.length > 0) {
    throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'adult_item_blocked', 'This item cannot be purchased', {
      lines: bad.map((l) => l.name),
    });
  }
}

/**
 * Money rule (M1-F12, PAY-1): what goes to a provider is whole cents. Every line has a positive integer unit amount
 * and a positive integer quantity; shipping, tax and discount are non-negative integers; there is at least one line
 * and the total is positive. Every provider calls this before anything else (next to assertNoAdultLines).
 */
export function assertValidAmounts(input: Pick<CreateCheckoutInput, 'lines' | 'shippingCents' | 'taxCents' | 'discountCents'>): void {
  const isPosInt = (n: unknown): boolean => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
  const isNonNegInt = (n: unknown): boolean => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  const bad = (field: string) => new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'invalid_amount', `Invalid amount: ${field}`);
  if (!Array.isArray(input.lines) || input.lines.length === 0) throw bad('lines');
  input.lines.forEach((l, i) => {
    if (!isPosInt(l.unitAmountCents)) throw bad(`lines[${i}].unitAmountCents`);
    if (!isPosInt(l.quantity)) throw bad(`lines[${i}].quantity`);
  });
  for (const f of ['shippingCents', 'taxCents', 'discountCents'] as const) if (!isNonNegInt(input[f])) throw bad(f);
  if (!isPosInt(checkoutTotal(input))) throw bad('total');
}

/** Refund amounts follow the same rule: positive whole cents. */
export function assertValidRefundAmount(amountCents: number): void {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'invalid_amount', 'Invalid amount: refund');
  }
}

export function checkoutTotal(input: Pick<CreateCheckoutInput, 'lines' | 'shippingCents' | 'taxCents' | 'discountCents'>): number {
  const subtotal = input.lines.reduce((sum, l) => sum + l.unitAmountCents * l.quantity, 0);
  return Math.max(0, subtotal - input.discountCents) + input.shippingCents + input.taxCents;
}

/**
 * In-memory provider for dev and tests. Webhook bodies are signed with HMAC-SHA256 using
 * `MockPaymentProvider.signingSecret`, so commerce tests can exercise signature checks and
 * idempotent processing exactly as with Stripe.
 */
/**
 * PAYMENT_DRIVER=none (DECISIONS 2026-12-16): no payment account connected. Checkout is closed before it gets here
 * (CheckoutService treats `none` as payments switched off); anything that still reaches the provider is refused.
 */
export class DisabledPaymentProvider implements PaymentProvider {
  readonly name = 'none';
  createCheckout(): Promise<CheckoutSession> {
    return Promise.reject(new Error('No payment provider is connected (PAYMENT_DRIVER=none)'));
  }
  parseWebhook(): PaymentEvent {
    throw new Error('No payment provider is connected (PAYMENT_DRIVER=none)');
  }
  refund(): Promise<{ refundId: string }> {
    return Promise.reject(new Error('No payment provider is connected (PAYMENT_DRIVER=none)'));
  }
}

@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly name = 'mock';
  static readonly signingSecret = 'mock-webhook-secret';
  private readonly sessions = new Map<string, CheckoutSession & { reference: string }>();
  private readonly byIdempotencyKey = new Map<string, string>();
  readonly refunds: Array<{ paymentRef: string; amountCents: number }> = [];

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession> {
    assertNoAdultLines(input.lines);
    assertValidAmounts(input);
    const existing = this.byIdempotencyKey.get(input.idempotencyKey);
    if (existing) return this.sessions.get(existing)!;
    const sessionId = `mock_cs_${this.sessions.size + 1}_${Date.now()}`;
    const session = { sessionId, redirectUrl: `${input.successUrl}?session_id=${sessionId}`, amountCents: checkoutTotal(input), reference: input.reference };
    this.sessions.set(sessionId, session);
    this.byIdempotencyKey.set(input.idempotencyKey, sessionId);
    return session;
  }

  /** Test helper: the body + signature the "provider" would POST to our webhook. */
  static signedEvent(event: PaymentEvent): { body: Buffer; signature: string } {
    const body = Buffer.from(JSON.stringify(event));
    return { body, signature: createHmac('sha256', MockPaymentProvider.signingSecret).update(body).digest('hex') };
  }

  parseWebhook(rawBody: Buffer, signature: string | undefined): PaymentEvent {
    const expected = createHmac('sha256', MockPaymentProvider.signingSecret).update(rawBody).digest();
    const given = Buffer.from(signature ?? '', 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'invalid_signature', 'Webhook signature mismatch');
    }
    return JSON.parse(rawBody.toString('utf8')) as PaymentEvent;
  }

  async refund(paymentRef: string, amountCents: number, idempotencyKey: string): Promise<{ refundId: string }> {
    assertValidRefundAmount(amountCents);
    this.refunds.push({ paymentRef, amountCents });
    return { refundId: `mock_re_${idempotencyKey}` };
  }
}
