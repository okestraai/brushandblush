import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { DesignListQuery, type CatalogNav, type DesignDetail, type DesignListResponse, type DesignSummary, type FilterOptions, type HomeResponse } from '@bb/contracts';
import { ZodPipe } from '../common/zod.pipe';
import { CatalogService } from './catalog.service';

/**
 * Public catalog reads. Responses never depend on who is asking (no per-user fields), so they are safe
 * to cache at the CDN for a short time. Per-user state (wishlist hearts) comes from /api/wishlist.
 */
// QA M2-F07: at most ~90 s of staleness at the CDN after a retire / re-rate (a purge hook comes with the admin actions).
const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=30';

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('home')
  @Header('Cache-Control', PUBLIC_CACHE)
  home(): Promise<HomeResponse> {
    return this.catalog.home();
  }

  @Get('nav')
  @Header('Cache-Control', PUBLIC_CACHE)
  nav(): Promise<CatalogNav> {
    return this.catalog.nav();
  }

  @Get('filters')
  @Header('Cache-Control', PUBLIC_CACHE)
  filters(): Promise<FilterOptions> {
    return this.catalog.filters();
  }

  /** CAT-1/2/3/6, STO-3: listing and search. */
  @Get('designs')
  @Header('Cache-Control', PUBLIC_CACHE)
  list(@Query(new ZodPipe(DesignListQuery)) query: DesignListQuery): Promise<DesignListResponse> {
    return this.catalog.list(query);
  }

  /** CAT-4: design page data. Unknown, unpublished, retired and custom designs are the same 404. */
  @Get('designs/:slug')
  @Header('Cache-Control', PUBLIC_CACHE)
  detail(@Param('slug') slug: string): Promise<DesignDetail> {
    return this.catalog.detail(slug);
  }

  /** CAT-8 */
  @Get('designs/:slug/similar')
  @Header('Cache-Control', PUBLIC_CACHE)
  similar(@Param('slug') slug: string): Promise<DesignSummary[]> {
    return this.catalog.similar(slug);
  }

  /** Merchandising view (e.g. Groups), same filters as a listing. */
  @Get('views/:slug')
  @Header('Cache-Control', PUBLIC_CACHE)
  view(@Param('slug') slug: string, @Query() raw: Record<string, unknown>): Promise<DesignListResponse> {
    const query = new ZodPipe(DesignListQuery).transform({ ...raw, view: slug, collection: undefined, category: undefined });
    return this.catalog.list(query);
  }
}
