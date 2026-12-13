import { Controller, Get, Inject, Param, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { DownloadFileDto } from '@bb/contracts';
import { Authenticated, CurrentAuth } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import { clientIp } from '../common/request';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { DownloadsService } from './downloads.service';

@Controller()
export class DownloadsController {
  constructor(
    private readonly downloads: DownloadsService,
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * DIG-5: a signed link. Browsers that hit an expired or used-up link land on the storefront's explanation page
   * (`/download/expired`); API clients get the JSON error.
   */
  @Get('downloads/file/:token')
  async file(@Param('token') token: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const file = await this.downloads.open(token, { ip: clientIp(req), userAgent: req.get('user-agent') ?? null });
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      file.stream.pipe(res);
    } catch (e) {
      if (e instanceof ApiException && (req.get('accept') ?? '').includes('text/html')) {
        res.redirect(302, `${this.env.PUBLIC_URL.replace(/\/$/, '')}/download/expired?reason=${encodeURIComponent(e.code)}`);
        return;
      }
      throw e;
    }
  }

  /** `/account/downloads`: every purchased file with fresh links (DIG-4). */
  @Get('downloads')
  @Authenticated()
  async mine(@CurrentAuth() auth: AuthContext): Promise<Array<DownloadFileDto & { orderNumber: string }>> {
    const orders = await this.prisma.order.findMany({ where: { userId: auth.userId, items: { some: { kitType: 'download' } }, status: { notIn: ['cancelled', 'refunded'] } }, orderBy: { createdAt: 'desc' }, take: 50 });
    const out: Array<DownloadFileDto & { orderNumber: string }> = [];
    for (const o of orders) for (const f of await this.downloads.filesFor(o.id)) out.push({ ...f, orderNumber: o.number });
    return out;
  }
}
