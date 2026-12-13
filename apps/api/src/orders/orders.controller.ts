import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ProblemReportRequest, ResolveProblemRequest, ShipmentAddressRequest, type OrderByPaymentResponse, type OrderDto } from '@bb/contracts';
import { Authenticated, CurrentAuth, Roles } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { ApiException } from '../common/api-exception';
import { PrismaService } from '../prisma/prisma.service';
import { CHECKOUT_COOKIE, sha256 } from '../checkout/checkout.service';
import { ORDER_INCLUDE, OrdersService, type OrderAccess } from './orders.service';

@Controller()
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly prisma: PrismaService,
  ) {}

  private access(auth: AuthContext | undefined, t?: string): OrderAccess {
    return { userId: auth?.userId ?? null, role: auth?.mfa ? auth.role : null, viewToken: t ?? null };
  }

  /**
   * CHK-7 confirmation polling: the order exists only once the webhook has run. Only the browser that started the
   * checkout (its cookie) or the signed-in buyer can see it; anyone else gets the same 404 as an unknown ref.
   */
  @Get('orders/by-payment/:ref')
  async byPayment(@Param('ref') ref: string, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext): Promise<OrderByPaymentResponse> {
    res.setHeader('Cache-Control', 'private, no-store');
    const session = await this.prisma.checkoutSession.findFirst({ where: { OR: [{ id: ref }, { providerSessionId: ref }] } });
    const cookie = (req.cookies as Record<string, string> | undefined)?.[CHECKOUT_COOKIE];
    const allowed = session && ((auth && session.userId === auth.userId) || (cookie && sha256(cookie) === session.accessTokenHash));
    if (!session || !allowed) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', "We can't find that payment");
    if (session.status === 'failed' || session.status === 'expired') return { status: 'failed', order: null, viewToken: null };
    if (!session.orderId) return { status: 'pending', order: null, viewToken: null };
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: session.orderId }, include: ORDER_INCLUDE });
    return { status: 'ready', order: await this.orders.toDto(order), viewToken: this.orders.viewToken(order.id) };
  }

  @Get('orders')
  @Authenticated()
  list(@CurrentAuth() auth: AuthContext): Promise<OrderDto[]> {
    return this.orders.listForUser(auth.userId);
  }

  /** ACC-2 / ACC-3: the buyer's account, or a guest holding the order link token. */
  @Get('orders/:number')
  async get(@Param('number') number: string, @Query('t') t: string | undefined, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext): Promise<OrderDto> {
    res.setHeader('Cache-Control', 'private, no-store');
    return this.orders.toDto(await this.orders.getForAccess(number, this.access(auth, t)));
  }

  @Post('orders/:number/cancel')
  @HttpCode(200)
  cancel(@Param('number') number: string, @Query('t') t: string | undefined, @CurrentAuth() auth?: AuthContext): Promise<OrderDto> {
    return this.orders.cancel(number, this.access(auth, t));
  }

  @Post('orders/:number/problems')
  report(@Param('number') number: string, @Query('t') t: string | undefined, @Body(new ZodPipe(ProblemReportRequest)) body: ProblemReportRequest, @CurrentAuth() auth?: AuthContext) {
    return this.orders.reportProblem(number, this.access(auth, t), body);
  }

  @Post('orders/:number/downloads/reissue')
  @HttpCode(200)
  reissue(@Param('number') number: string, @Query('t') t: string | undefined, @CurrentAuth() auth?: AuthContext): Promise<OrderDto> {
    return this.orders.reissueDownloads(number, this.access(auth, t));
  }

  @Post('orders/:number/shipments/:shipmentId/address')
  @HttpCode(200)
  fixAddress(
    @Param('number') number: string,
    @Param('shipmentId') shipmentId: string,
    @Query('t') t: string | undefined,
    @Body(new ZodPipe(ShipmentAddressRequest)) body: z.infer<typeof ShipmentAddressRequest>,
    @CurrentAuth() auth?: AuthContext,
  ): Promise<OrderDto> {
    return this.orders.correctShipmentAddress(number, shipmentId, this.access(auth, t), body.address);
  }

  // ── support (ADM-7), audited ──

  @Post('orders/:number/items/:itemId/download-reset')
  @Roles('support')
  @HttpCode(200)
  async resetDownloads(@Param('number') number: string, @Param('itemId') itemId: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.orders.resetDownloads(number, itemId, auth.userId, clientIp(req));
    return { ok: true };
  }

  @Post('orders/problems/:problemId/resolve')
  @Roles('support')
  @HttpCode(200)
  async resolve(@Param('problemId') problemId: string, @Body(new ZodPipe(ResolveProblemRequest)) body: z.infer<typeof ResolveProblemRequest>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.orders.resolveProblem(problemId, body.outcome, auth.userId, clientIp(req));
    return { ok: true };
  }
}
