import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { QuoteRequest, type QuoteResponse } from '@bb/contracts';
import { CurrentAuth, Roles } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { clientIp } from '../common/request';
import type { Request } from 'express';
import { PricingService } from './pricing.service';

const cents = z.number().int().min(0).max(10_000_000);
const SizePricePatch = z.object({ basePriceCents: cents.optional(), additionalCopyCents: cents.optional(), downloadPriceCents: cents.optional() }).strict();
const MediumPricePatch = z.object({ surchargeCents: cents.optional() }).strict();
const SupplyPatch = z.object({ priceCents: cents.optional(), stock: z.number().int().min(0).max(1_000_000).optional(), active: z.boolean().optional() }).strict();

@Controller()
export class PricingController {
  constructor(
    private readonly pricing: PricingService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** M3 configurator quote (CFG-1..6, DIG-1). Public; custom designs only for their owner. */
  @Post('designs/:designId/quote')
  @HttpCode(200)
  quote(@Param('designId') designId: string, @Body(new ZodPipe(QuoteRequest)) body: QuoteRequest, @CurrentAuth() auth?: AuthContext): Promise<QuoteResponse> {
    return this.pricing.quote(designId, body, auth ? { userId: auth.userId, role: auth.role } : null);
  }

  // ── ADM-6 price management. Surcharges, tiers and shipping are settings (PUT /api/admin/settings/:key). ──

  @Get('pricing/admin')
  @Roles('content_manager')
  async priceList() {
    const [sizes, mediums, supplies, settings] = await Promise.all([
      this.prisma.sizeOption.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.medium.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.supplyItem.findMany({ orderBy: [{ kind: 'asc' }, { sku: 'asc' }] }),
      this.pricing.pricingSettings(),
    ]);
    return {
      sizes: sizes.map((s) => ({ id: s.id, code: s.code, label: s.label, basePriceCents: s.basePriceCents, additionalCopyCents: s.additionalCopyCents, downloadPriceCents: s.downloadPriceCents })),
      mediums: mediums.map((m) => ({ id: m.id, code: m.code, name: m.name, surface: m.surface, surchargeCents: m.surchargeCents })),
      supplies: supplies.map((x) => ({ id: x.id, sku: x.sku, name: x.name, kind: x.kind, setSize: x.setSize, priceCents: x.priceCents, stock: x.stock, active: x.active, kidsSafe: x.kidsSafe })),
      settings,
      settingKeys: [
        'CUSTOM_SURCHARGE_CENTS',
        'CUSTOM_DOWNLOAD_CENTS',
        'GROUP_TIER1_COPIES',
        'GROUP_TIER1_PCT',
        'GROUP_TIER2_COPIES',
        'GROUP_TIER2_PCT',
        'GROUP_TIER3_COPIES',
        'GROUP_TIER3_PCT',
        'BUNDLE_TIER1_DESIGNS',
        'BUNDLE_TIER1_PCT',
        'BUNDLE_TIER2_DESIGNS',
        'BUNDLE_TIER2_PCT',
        'BUNDLE_TIER3_DESIGNS',
        'BUNDLE_TIER3_PCT',
        'COPIES_PER_SUPPLY_SET',
        'MAX_COPIES',
        'SHIPPING_STANDARD_CENTS',
        'SHIPPING_EXPEDITED_CENTS',
        'FREE_SHIPPING_THRESHOLD_CENTS',
      ],
    };
  }

  @Patch('pricing/admin/sizes/:id')
  @Roles('content_manager')
  updateSize(@Param('id') id: string, @Body(new ZodPipe(SizePricePatch)) body: z.infer<typeof SizePricePatch>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.update('size_option', id, body, auth, req, (tx) => tx.sizeOption);
  }

  @Patch('pricing/admin/mediums/:id')
  @Roles('content_manager')
  updateMedium(@Param('id') id: string, @Body(new ZodPipe(MediumPricePatch)) body: z.infer<typeof MediumPricePatch>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.update('medium', id, body, auth, req, (tx) => tx.medium);
  }

  @Patch('pricing/admin/supplies/:id')
  @Roles('content_manager')
  updateSupply(@Param('id') id: string, @Body(new ZodPipe(SupplyPatch)) body: z.infer<typeof SupplyPatch>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.update('supply_item', id, body, auth, req, (tx) => tx.supplyItem);
  }

  /** Every price change is audit-logged with before/after (ADM-10). */
  private async update(
    subjectType: string,
    id: string,
    data: Record<string, unknown>,
    auth: AuthContext,
    req: Request,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delegate: (tx: any) => { findUniqueOrThrow: (a: unknown) => Promise<any>; update: (a: unknown) => Promise<any> },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const before = await delegate(tx).findUniqueOrThrow({ where: { id } });
      const after = await delegate(tx).update({ where: { id }, data });
      await this.audit.record({ actorId: auth.userId, action: `pricing.${subjectType}.update`, subjectType, subjectId: id, before, after, ip: clientIp(req) }, tx);
      return after;
    });
  }
}
