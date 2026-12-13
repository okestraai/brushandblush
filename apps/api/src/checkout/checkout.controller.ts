import { Body, Controller, Headers, HttpCode, HttpStatus, Inject, Param, Post, Req, Res, type RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CheckoutQuoteRequest, CreateCheckoutRequest, type CheckoutQuoteResponse, type CreateCheckoutResponse } from '@bb/contracts';
import { CurrentAuth } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { ApiException } from '../common/api-exception';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { PAYMENT_PROVIDER, MockPaymentProvider, type PaymentProvider } from '../providers/payment/payment-provider';
import { CART_COOKIE, CartService } from '../cart/cart.service';
import { CHECKOUT_COOKIE, CheckoutService } from './checkout.service';
import { PaymentWebhookService } from './payment-webhook.service';

const MockOutcome = z.object({ outcome: z.enum(['succeed', 'decline']) });

@Controller()
export class CheckoutController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly carts: CartService,
    private readonly webhooks: PaymentWebhookService,
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async identity(req: Request, auth?: AuthContext) {
    const guestToken = (req.cookies as Record<string, string> | undefined)?.[CART_COOKIE] ?? null;
    if (auth) await this.carts.mergeGuestIntoUser(auth.userId, guestToken);
    return auth ? { userId: auth.userId, guestToken: null } : { userId: null, guestToken };
  }

  /** CHK-4: shipping, tax and the exact total before payment. */
  @Post('checkout/quote')
  @HttpCode(200)
  async quote(@Body(new ZodPipe(CheckoutQuoteRequest)) body: CheckoutQuoteRequest, @Req() req: Request, @CurrentAuth() auth?: AuthContext): Promise<CheckoutQuoteResponse> {
    return this.checkout.quote(await this.identity(req, auth), body, auth ? { userId: auth.userId, role: auth.role } : null, clientIp(req));
  }

  /** Starts payment (one charge per double-click). Sets the cookie that lets this browser see its confirmation. */
  @Post('checkout/sessions')
  async create(
    @Body(new ZodPipe(CreateCheckoutRequest)) body: CreateCheckoutRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @CurrentAuth() auth?: AuthContext,
  ): Promise<CreateCheckoutResponse> {
    const result = await this.checkout.createSession(await this.identity(req, auth), body, auth ? { userId: auth.userId, role: auth.role } : null, clientIp(req));
    res.cookie(CHECKOUT_COOKIE, result.accessToken, { httpOnly: true, secure: this.env.COOKIE_SECURE, sameSite: 'lax', path: '/api', maxAge: 7 * 86_400_000 });
    if (result.totalCents === 0) await this.webhooks.completeFree(result.sessionId);
    return { sessionId: result.sessionId, redirectUrl: result.redirectUrl, totalCents: result.totalCents };
  }

  /** CHK-7: the provider's signed webhook. Raw bytes are verified before anything is parsed. */
  @Post('webhooks/payments/:provider')
  @HttpCode(200)
  webhook(@Param('provider') provider: string, @Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') stripeSig?: string, @Headers('x-mock-signature') mockSig?: string) {
    return this.webhooks.handle(provider, req.rawBody, stripeSig ?? mockSig);
  }

  /**
   * Dev and test only (PAYMENT_DRIVER=mock, never production): stands in for the hosted payment page. Builds the
   * same signed event the mock provider would send and runs it through the real webhook path.
   */
  @Post('checkout/mock/:sessionId')
  @HttpCode(200)
  async mockPay(@Param('sessionId') sessionId: string, @Body(new ZodPipe(MockOutcome)) body: z.infer<typeof MockOutcome>) {
    if (this.env.NODE_ENV === 'production' || this.payments.name !== 'mock') throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Not found');
    const session = await this.prisma.checkoutSession.findUnique({ where: { id: sessionId } });
    if (!session || !session.providerSessionId) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Unknown checkout session');
    const event =
      body.outcome === 'succeed'
        ? { type: 'payment.succeeded' as const, eventId: `evt_mock_ok_${session.id}`, sessionId: session.providerSessionId, reference: session.id, paymentRef: `mock_pi_${session.id}`, amountCents: session.totalCents }
        : { type: 'payment.failed' as const, eventId: `evt_mock_fail_${session.id}_${Date.now()}`, sessionId: session.providerSessionId, reference: session.id, reason: 'card_declined' };
    const { body: raw, signature } = MockPaymentProvider.signedEvent(event);
    return this.webhooks.handle('mock', raw, signature);
  }
}
