import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Query, Req, StreamableFile } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';
import {
  ADMIN_AREAS,
  AdminDesignQuery,
  AdminOrderQuery,
  areasForRole,
  AuditQuery,
  BulkApproveBody,
  BulkRejectBody,
  BulkSampleBody,
  DesignUpdateBody,
  OrderNoteBody,
  PromoActiveBody,
  PrintPackageFileKind,
  PromoCodeBody,
  RatingChangeBody,
  ReasonBody,
  RefundBody,
  ReprintBody,
  ReviewDecisionBody,
  ReviewQueueQuery,
  ScheduleBody,
  type AdminArea,
  type AuditRow,
  type StaffRole,
} from '@bb/contracts';
import { CurrentAuth, Roles } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { PrismaService } from '../prisma/prisma.service';
import { DesignAdminService } from './design-admin.service';
import { OrdersAdminService } from './orders-admin.service';
import { PrintPackageService, type PackageFile } from './print-package.service';

/**
 * ADM-1: route roles come from the same `ADMIN_AREAS` table the console builds its navigation from. An area with no
 * roles is owner-only. `@Roles` also means a staff session with TOTP (ADM-11); the owner passes every role list
 * except owner-excluded areas, which have no routes here (uploads live in the moderation lane).
 */
const rolesFor = (area: AdminArea): StaffRole[] => {
  const roles: readonly StaffRole[] = ADMIN_AREAS[area].roles;
  return roles.length ? [...roles] : ['owner'];
};
const actor = (auth: AuthContext, req: Request) => ({ userId: auth.userId, ip: clientIp(req) });
/** Binary download: private, never cached, never sniffed. */
const attachment = (f: PackageFile) =>
  new StreamableFile(f.body, { type: f.contentType, length: f.body.length, disposition: `attachment; filename="${f.filename.replace(/[^\w.-]/g, '_')}"` });

@Controller('admin')
export class AdminConsoleController {
  constructor(private readonly prisma: PrismaService) {}

  /** The console builds its navigation from this (ADM-1). */
  @Get('areas')
  @Roles()
  areas(@CurrentAuth() auth: AuthContext): { role: string; areas: AdminArea[] } {
    return { role: auth.role, areas: areasForRole(auth.role) };
  }

  /** Badge counts for the navigation; counts only, never content (the owner sees upload counts, not uploads, G-36). */
  @Get('counts')
  @Roles()
  @Header('Cache-Control', 'private, no-store')
  async counts(): Promise<{ review: number; needsSecond: number; uploads: number; reviews: number }> {
    const [review, needsSecond, uploads, reviews] = await Promise.all([
      this.prisma.design.count({ where: { isCustom: false, status: 'in_review' } }),
      this.prisma.design.count({ where: { isCustom: false, status: 'in_review', rating: 'kids', designReviews: { some: { decision: 'approve', stage: 'first' } } } }),
      this.prisma.moderationCase.count({ where: { queue: 'upload', status: { not: 'decided' } } }),
      this.prisma.review.count({ where: { status: 'pending' } }),
    ]);
    return { review, needsSecond, uploads, reviews };
  }

  /** Collections and categories with ids, for the console's filters and the rating-change category picker. */
  @Get('taxonomy')
  @Roles()
  async taxonomy(): Promise<Array<{ id: string; slug: string; name: string; audience: string; categories: Array<{ id: string; slug: string; name: string }> }>> {
    const cols = await this.prisma.collection.findMany({ where: { storefront: 'main' }, include: { categories: { orderBy: { sortOrder: 'asc' } } }, orderBy: { sortOrder: 'asc' } });
    return cols.map((c) => ({ id: c.id, slug: c.slug, name: c.name, audience: c.audience, categories: c.categories.map((x) => ({ id: x.id, slug: x.slug, name: x.name })) }));
  }

  /** ADM-10 audit log viewer (owner). Newest first, cursor by time. */
  @Get('audit')
  @Roles(...rolesFor('audit'))
  @Header('Cache-Control', 'private, no-store')
  async audit(@Query(new ZodPipe(AuditQuery)) q: z.infer<typeof AuditQuery>): Promise<{ items: AuditRow[]; nextBefore: string | null }> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(q.action ? { action: { startsWith: q.action } } : {}),
        ...(q.subjectType ? { subjectType: q.subjectType } : {}),
        ...(q.subjectId ? { subjectId: q.subjectId } : {}),
        ...(q.actorId ? { actorId: q.actorId } : {}),
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
      },
      include: { actor: { select: { email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.pageSize,
    });
    return {
      items: rows.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), actorId: r.actorId, actorEmail: r.actor?.email ?? null, action: r.action, subjectType: r.subjectType, subjectId: r.subjectId, before: r.before, after: r.after, ip: r.ip })),
      nextBefore: rows.length === q.pageSize ? rows[rows.length - 1].createdAt.toISOString() : null,
    };
  }

  /** SEED-4 / SEED-5: pipeline runs with their reports, for content managers. */
  @Get('seed-runs')
  @Roles(...rolesFor('pipeline'))
  @Header('Cache-Control', 'private, no-store')
  seedRuns() {
    return this.prisma.seedRun.findMany({ orderBy: { startedAt: 'desc' }, take: 50 });
  }
}

@Controller('admin/review')
@Roles(...rolesFor('review'))
export class ReviewQueueController {
  constructor(private readonly designs: DesignAdminService) {}

  @Get('queue')
  @Header('Cache-Control', 'private, no-store')
  queue(@Query(new ZodPipe(ReviewQueueQuery)) q: z.infer<typeof ReviewQueueQuery>, @CurrentAuth() auth: AuthContext) {
    return this.designs.queue(q, auth);
  }

  @Post('designs/:id/decision')
  @HttpCode(200)
  decide(@Param('id') id: string, @Body(new ZodPipe(ReviewDecisionBody)) body: ReviewDecisionBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.designs.decide(id, body, actor(auth, req));
  }

  @Post('bulk-sample')
  @HttpCode(200)
  bulkSample(@Body(new ZodPipe(BulkSampleBody)) body: BulkSampleBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.designs.bulkSample(body, actor(auth, req));
  }

  @Post('bulk-approve')
  @HttpCode(200)
  bulkApprove(@Body(new ZodPipe(BulkApproveBody)) body: BulkApproveBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.designs.bulkApprove(body.token, actor(auth, req));
  }

  @Post('bulk-reject')
  @HttpCode(200)
  bulkReject(@Body(new ZodPipe(BulkRejectBody)) body: BulkRejectBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.designs.bulkReject(body.ids, body.note, actor(auth, req));
  }
}

@Controller('admin/designs')
export class CatalogAdminController {
  constructor(private readonly designs: DesignAdminService) {}

  @Get()
  @Roles(...rolesFor('catalog'))
  @Header('Cache-Control', 'private, no-store')
  list(@Query(new ZodPipe(AdminDesignQuery)) q: z.infer<typeof AdminDesignQuery>) {
    return this.designs.list(q);
  }

  @Patch(':id')
  @Roles('content_manager')
  async update(@Param('id') id: string, @Body(new ZodPipe(DesignUpdateBody)) body: DesignUpdateBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.designs.update(id, body, actor(auth, req));
    return { ok: true };
  }

  @Post(':id/rating')
  @Roles('content_manager')
  @HttpCode(200)
  rating(@Param('id') id: string, @Body(new ZodPipe(RatingChangeBody)) body: RatingChangeBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.designs.changeRating(id, body, actor(auth, req));
  }

  @Post(':id/retire')
  @Roles('content_manager')
  @HttpCode(200)
  async retire(@Param('id') id: string, @Body(new ZodPipe(ReasonBody)) body: z.infer<typeof ReasonBody>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.designs.retire(id, body.reason, actor(auth, req));
    return { ok: true };
  }

  @Post(':id/schedule')
  @Roles('content_manager')
  @HttpCode(200)
  async schedule(@Param('id') id: string, @Body(new ZodPipe(ScheduleBody)) body: z.infer<typeof ScheduleBody>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.designs.schedule(id, new Date(body.publishAt), actor(auth, req));
    return { ok: true };
  }

  @Post(':id/publish')
  @Roles('content_manager')
  @HttpCode(200)
  async publish(@Param('id') id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.designs.publish(id, actor(auth, req));
    return { ok: true };
  }

  @Post(':id/hold')
  @Roles('content_manager')
  @HttpCode(200)
  async hold(@Param('id') id: string, @Body(new ZodPipe(ReasonBody)) body: z.infer<typeof ReasonBody>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.designs.hold(id, body.reason, actor(auth, req));
    return { ok: true };
  }
}

@Controller('admin')
export class CommerceAdminController {
  constructor(
    private readonly orders: OrdersAdminService,
    private readonly printPackage: PrintPackageService,
  ) {}

  // ── ADM-6 promo codes (base prices: commerce's /api/pricing/admin) ──
  @Get('promos')
  @Roles(...rolesFor('prices'))
  @Header('Cache-Control', 'private, no-store')
  promos() {
    return this.orders.promos();
  }

  @Post('promos')
  @Roles(...rolesFor('prices'))
  createPromo(@Body(new ZodPipe(PromoCodeBody)) body: PromoCodeBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.orders.createPromo(body, actor(auth, req));
  }

  @Patch('promos/:id')
  @Roles(...rolesFor('prices'))
  setPromoActive(@Param('id') id: string, @Body(new ZodPipe(PromoActiveBody)) body: z.infer<typeof PromoActiveBody>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.orders.setPromoActive(id, body.active, actor(auth, req));
  }

  // ── ADM-7 orders ──
  @Get('orders')
  @Roles(...rolesFor('orders'))
  @Header('Cache-Control', 'private, no-store')
  listOrders(@Query(new ZodPipe(AdminOrderQuery)) q: z.infer<typeof AdminOrderQuery>) {
    return this.orders.list(q);
  }

  @Get('orders/:number')
  @Roles(...rolesFor('orders'))
  @Header('Cache-Control', 'private, no-store')
  order(@Param('number') number: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.orders.detail(number, actor(auth, req));
  }

  @Post('orders/:number/notes')
  @Roles(...rolesFor('orders'))
  note(@Param('number') number: string, @Body(new ZodPipe(OrderNoteBody)) body: z.infer<typeof OrderNoteBody>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.orders.addNote(number, body.body, actor(auth, req));
  }

  @Post('orders/:number/hold')
  @Roles(...rolesFor('orders'))
  @HttpCode(200)
  async hold(@Param('number') number: string, @Body(new ZodPipe(ReasonBody)) body: z.infer<typeof ReasonBody>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.orders.hold(number, body.reason, actor(auth, req));
    return { ok: true };
  }

  @Post('orders/:number/release')
  @Roles(...rolesFor('orders'))
  @HttpCode(200)
  async release(@Param('number') number: string, @Body(new ZodPipe(ReasonBody)) body: z.infer<typeof ReasonBody>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    await this.orders.release(number, body.reason, actor(auth, req));
    return { ok: true };
  }

  @Post('orders/:number/refund')
  @Roles(...rolesFor('orders'))
  @HttpCode(200)
  refund(@Param('number') number: string, @Body(new ZodPipe(RefundBody)) body: RefundBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.orders.refund(number, body, actor(auth, req));
  }

  // ── ADM-7 print package: production files (print file at canvas size, colour guide, packing slip, ZIP) ──
  @Get('orders/:number/package')
  @Roles(...rolesFor('orders'))
  @Header('Cache-Control', 'private, no-store')
  printPackageManifest(@Param('number') number: string) {
    return this.printPackage.manifest(number);
  }

  @Get('orders/:number/print-package')
  @Roles(...rolesFor('orders'))
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async printPackageZip(@Param('number') number: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return attachment(await this.printPackage.zip(number, actor(auth, req)));
  }

  @Get('orders/:number/packing-slip')
  @Roles(...rolesFor('orders'))
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async packingSlip(@Param('number') number: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return attachment(await this.printPackage.packingSlip(number, actor(auth, req)));
  }

  @Get('orders/:number/items/:itemId/files/:kind')
  @Roles(...rolesFor('orders'))
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async itemFile(
    @Param('number') number: string,
    @Param('itemId') itemId: string,
    @Param('kind', new ZodPipe(PrintPackageFileKind)) kind: PrintPackageFileKind,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return attachment(await this.printPackage.itemFile(number, itemId, kind, actor(auth, req)));
  }

  @Post('orders/:number/items/:itemId/render')
  @Roles(...rolesFor('orders'))
  @HttpCode(200)
  renderFiles(@Param('number') number: string, @Param('itemId') itemId: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.printPackage.render(number, itemId, actor(auth, req));
  }

  @Post('orders/:number/reprint')
  @Roles(...rolesFor('orders'))
  @HttpCode(200)
  reprint(@Param('number') number: string, @Body(new ZodPipe(ReprintBody)) body: ReprintBody, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.orders.reprint(number, body, actor(auth, req));
  }
}
