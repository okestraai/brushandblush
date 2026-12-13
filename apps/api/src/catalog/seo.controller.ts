import { Controller, Get, Header, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { HeadTags } from '@bb/contracts';
import { SeoService } from './seo.service';

/**
 * Head injection endpoints (DECISIONS D2). In production nginx sends storefront HTML navigations to
 * `/api/seo/render?path=<uri>` and serves static assets directly; in dev / compose the web app's Vite
 * plugin (`apps/web/seo-head.ts`) calls `/api/seo/head` and injects the same tags. `/sitemap.xml` and
 * `/robots.txt` are proxied to the two routes below.
 */
@Controller('seo')
export class SeoController {
  constructor(private readonly seo: SeoService) {}

  @Get('head')
  @Header('Cache-Control', 'public, max-age=60')
  head(@Query('path') path = '/'): Promise<HeadTags> {
    return this.seo.head(String(path).slice(0, 500));
  }

  /** Rendered tag block for the dev / preview Vite plugin, so both paths share one renderer. */
  @Get('tags')
  @Header('Cache-Control', 'public, max-age=60')
  async tags(@Query('path') path = '/'): Promise<{ status: number; html: string }> {
    const t = await this.seo.head(String(path).slice(0, 500));
    return { status: t.status, html: this.seo.renderTags(t) };
  }

  @Get('render')
  async render(@Query('path') path: string | undefined, @Res() res: Response): Promise<void> {
    const { status, html } = await this.seo.render(String(path ?? '/').slice(0, 500));
    res.status(status);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', status === 200 ? 'public, max-age=60' : 'no-store');
    res.end(html);
  }

  @Get('sitemap.xml')
  async sitemap(@Res() res: Response): Promise<void> {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=900');
    res.end(await this.seo.sitemap());
  }

  @Get('robots.txt')
  robots(@Res() res: Response): void {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.end(this.seo.robots());
  }
}
