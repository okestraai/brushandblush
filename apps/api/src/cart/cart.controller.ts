import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AddCartItemRequest,
  AddCartItemsRequest,
  ApplyPromoRequest,
  CartPreviewRequest,
  EventEnquiryRequest,
  GroupPackRequest,
  AddKitRequest,
  SupplyChoiceRequest,
  UpdateCartItemRequest,
  type CartDto,
} from '@bb/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../orders/email.service';
import { CART_COOKIE, CartService, type CartIdentity } from './cart.service';

/** CHK-1 cart endpoints. Guests are identified by an HTTP-only cookie; nothing about the cart lives in JS. */
@Controller()
export class CartController {
  constructor(
    private readonly carts: CartService,
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async identity(req: Request, res: Response, auth?: AuthContext): Promise<{ id: CartIdentity; merged: boolean }> {
    const guestToken = (req.cookies as Record<string, string> | undefined)?.[CART_COOKIE] ?? null;
    if (auth) {
      const merged = await this.carts.mergeGuestIntoUser(auth.userId, guestToken);
      if (guestToken) res.clearCookie(CART_COOKIE, { path: '/api' });
      return { id: { userId: auth.userId, guestToken: null }, merged };
    }
    return { id: { userId: null, guestToken }, merged: false };
  }

  private async setGuestCookie(res: Response, token: string | null): Promise<void> {
    if (!token) return;
    res.cookie(CART_COOKIE, token, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/api',
      maxAge: (await this.carts.guestTtlDays()) * 86_400_000,
      ...(this.env.COOKIE_DOMAIN ? { domain: this.env.COOKIE_DOMAIN } : {}),
    });
  }

  private viewer(auth?: AuthContext) {
    return auth ? { userId: auth.userId, role: auth.role } : null;
  }

  private async respond(id: CartIdentity, auth?: AuthContext, merged = false): Promise<CartDto> {
    const { dto } = await this.carts.get(id, { viewer: this.viewer(auth) });
    return { ...dto, merged };
  }

  /** Writes share this: ensure a cart (setting the guest cookie on first write), run, return the fresh cart. */
  private async write(req: Request, res: Response, auth: AuthContext | undefined, fn: (cart: Awaited<ReturnType<CartService['ensureCart']>>['cart']) => Promise<void>): Promise<CartDto> {
    const { id, merged } = await this.identity(req, res, auth);
    const { cart, newGuestToken } = await this.carts.ensureCart(id);
    await this.setGuestCookie(res, newGuestToken);
    await fn(cart);
    return this.respond({ userId: id.userId, guestToken: id.guestToken ?? newGuestToken }, auth, merged);
  }

  @Get('cart')
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext): Promise<CartDto> {
    res.setHeader('Cache-Control', 'private, no-store');
    const { id, merged } = await this.identity(req, res, auth);
    return this.respond(id, auth, merged);
  }

  @Post('cart/items')
  add(@Body(new ZodPipe(AddCartItemRequest)) body: AddCartItemRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, (cart) => this.carts.addItem(cart, body, this.viewer(auth)));
  }

  /** Order builder: this scene plus any others in one all-or-nothing write; CFG-5 answers applied after. */
  @Post('cart/items/bulk')
  addMany(@Body(new ZodPipe(AddCartItemsRequest)) body: AddCartItemsRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, (cart) => this.carts.addItems(cart, body, this.viewer(auth)));
  }

  /** Order builder review step: the cart as it would be with these lines, server-priced. Writes nothing (no cookie). */
  @Post('cart/preview')
  @HttpCode(200)
  async preview(@Body(new ZodPipe(CartPreviewRequest)) body: CartPreviewRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext): Promise<CartDto> {
    res.setHeader('Cache-Control', 'private, no-store');
    const guestToken = (req.cookies as Record<string, string> | undefined)?.[CART_COOKIE] ?? null;
    // No guest merge here: a preview never moves or deletes anything.
    return this.carts.preview(auth ? { userId: auth.userId, guestToken: null } : { userId: null, guestToken }, body, this.viewer(auth));
  }

  @Patch('cart/items/:id')
  update(@Param('id') itemId: string, @Body(new ZodPipe(UpdateCartItemRequest)) body: UpdateCartItemRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, (cart) => this.carts.updateItem(cart, itemId, body, this.viewer(auth)));
  }

  @Delete('cart/items/:id')
  remove(@Param('id') itemId: string, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, (cart) => this.carts.removeItem(cart, itemId));
  }

  @Post('cart/promo')
  @HttpCode(200)
  promo(@Body(new ZodPipe(ApplyPromoRequest)) body: { code: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, async (cart) => {
      await this.carts.assertPromoRate(`ip:${clientIp(req)}`);
      await this.carts.assertPromoRate(`cart:${cart.id}`);
      await this.carts.setPromo(cart, body.code);
    });
  }

  @Delete('cart/promo')
  clearPromo(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, (cart) => this.carts.setPromo(cart, null));
  }

  @Post('cart/supply-choices')
  @HttpCode(200)
  supplyChoice(@Body(new ZodPipe(SupplyChoiceRequest)) body: z.infer<typeof SupplyChoiceRequest>, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, async (cart) => {
      const { dto } = await this.carts.compute(cart, { viewer: this.viewer(auth) });
      const prompt = dto.supplyPrompts.find((p) => p.mediumId === body.mediumId);
      await this.carts.setSupplyChoice(cart, body.mediumId, prompt ? body.choice : null, prompt?.kitCount ?? 0);
    });
  }

  @Post('cart/accept-prices')
  @HttpCode(200)
  acceptPrices(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, async (cart) => this.carts.acceptPrices(await this.carts.compute(cart, { viewer: this.viewer(auth) })));
  }

  @Post('cart/group-packs')
  groupPack(@Body(new ZodPipe(GroupPackRequest)) body: GroupPackRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, (cart) => this.carts.addGroupPack(cart, body, this.viewer(auth)));
  }

  /** BUN-1..6: a curated kit or a build-your-own art bundle, priced by the server. */
  @Post('cart/bundles')
  addKit(@Body(new ZodPipe(AddKitRequest)) body: AddKitRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth?: AuthContext) {
    return this.write(req, res, auth, (cart) => this.carts.addKit(cart, body, this.viewer(auth)));
  }

  /** CFG-7 / EC-CART-06: bigger groups go to a person, not a cart line. */
  @Post('events/enquiries')
  async enquiry(@Body(new ZodPipe(EventEnquiryRequest)) body: EventEnquiryRequest) {
    const row = await this.prisma.eventEnquiry.create({
      data: { name: body.name, email: body.email.trim().toLowerCase(), headCount: body.headCount, eventDate: body.eventDate ? new Date(body.eventDate) : null, designId: body.designId ?? null, message: body.message },
    });
    await this.email.queue('events.enquiry_received', row.email, { name: row.name, headCount: row.headCount });
    await this.email.queue('support.alert', this.env.SUPPORT_EMAIL, {
      title: `Event enquiry: ${row.headCount} people`,
      detail: `${row.name} <${row.email}>${row.eventDate ? ` on ${row.eventDate.toISOString().slice(0, 10)}` : ''}${row.designId ? `, design ${row.designId}` : ''}.\n${row.message}`,
    });
    return { id: row.id, received: true };
  }
}
