import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { KitListQuery, KitQuoteRequest, type KitDetail, type KitQuote, type KitSummary } from '@bb/contracts';
import { CurrentAuth } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { KitsService } from './kits.service';

const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=30';

/** BUN-1..6: public kit reads and quotes. Couples designs only (BUN-8); prices are always computed here. */
@Controller('kits')
export class KitsController {
  constructor(private readonly kits: KitsService) {}

  @Get()
  @Header('Cache-Control', PUBLIC_CACHE)
  list(@Query(new ZodPipe(KitListQuery)) q: KitListQuery): Promise<KitSummary[]> {
    return this.kits.list(q);
  }

  @Get('for-design/:designId')
  @Header('Cache-Control', PUBLIC_CACHE)
  forDesign(@Param('designId') designId: string): Promise<KitSummary[]> {
    return this.kits.forDesign(designId);
  }

  @Get(':slug')
  @Header('Cache-Control', PUBLIC_CACHE)
  detail(@Param('slug') slug: string): Promise<KitDetail> {
    return this.kits.detail(slug);
  }

  @Post('quote')
  @HttpCode(200)
  async quote(@Body(new ZodPipe(KitQuoteRequest)) body: KitQuoteRequest, @CurrentAuth() auth?: AuthContext): Promise<KitQuote> {
    return (await this.kits.quote(body, auth ? { userId: auth.userId, role: auth.role } : null)).quote;
  }
}
