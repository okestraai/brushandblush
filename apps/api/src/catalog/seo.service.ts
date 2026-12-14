import { readFile, stat } from 'node:fs/promises';
import { Inject, Injectable } from '@nestjs/common';
import type { HeadTags } from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogService } from './catalog.service';
import { SettingsService } from '../settings/settings.service';
import { publicDesignWhere } from './visibility';

const SITE = 'Brush and Blush';
const DEFAULT_DESC = 'Pre-drawn colouring scenes with the right paper and paints, delivered. Kits for couples, groups and kids.';
/** Routes that exist in the SPA but must never be indexed (private or per-user). */
const NOINDEX_PREFIXES = ['/search', '/cart', '/checkout', '/account', '/order', '/orders', '/sign-in', '/auth', '/wishlist', '/session'];
const STATIC_PAGES: Record<string, { title: string; description: string }> = {
  '/custom': { title: 'Your photo as a colouring outline', description: 'Turn a favourite photo into a printed colouring outline or kit.' },
  '/kits': { title: 'Curated colouring kits', description: 'Kits of several couples and group scenes, with the paints or art only. Better value than one by one.' },
  '/kits/build': { title: 'Build your own art bundle', description: 'Pick couples scenes from any category as prints or downloads and save as you add.' },
  '/help': { title: 'Help', description: 'Shipping, downloads, returns and more.' },
  '/help/shipping': { title: 'Shipping', description: 'Delivery estimates and order cut-offs.' },
  '/help/downloads': { title: 'Downloads and printing', description: 'How to print your download at actual size.' },
  '/help/returns': { title: 'Returns and refunds', description: 'Refund terms for kits and downloads.' },
  '/legal/terms': { title: 'Terms', description: 'Terms of sale.' },
  '/legal/privacy': { title: 'Privacy', description: 'How we handle your data.' },
  '/legal/licence': { title: 'Download licence', description: 'Personal-use licence for downloads.' },
  '/legal/cookies': { title: 'Cookies', description: 'Cookie settings.' },
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/** JSON-LD inside <script>: no "</script>" breakout, no HTML comment tricks. */
function jsonLd(v: unknown): string {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
function clip(s: string, n = 160): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/**
 * Server-side head injection (DECISIONS D2: SPA + head injection). Builds title / meta / OG / JSON-LD for a
 * storefront path from public catalog data only (same visibility rule as the API), and the sitemap of published
 * couples + kids designs. Unknown or unpublished slugs get status 404 + noindex.
 */
@Injectable()
export class SeoService {
  private template: { mtimeMs: number; html: string } | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly settings: SettingsService,
  ) {}

  /** BUN-1: the same test the kits API applies: kits switched on, published, and enough public couples designs left. */
  private async liveKits(where: { slug?: string } = {}) {
    if (!(await this.settings.get('KITS_ENABLED'))) return [];
    const rows = await this.prisma.bundle.findMany({
      where: { storefront: 'main', status: 'published', ...where },
      include: { designs: { select: { designId: true } } },
      orderBy: { sortOrder: 'asc' },
    });
    const out: typeof rows = [];
    for (const k of rows) {
      const live = await this.catalog.summariesByIds(k.designs.map((d) => d.designId), 'couples');
      if (live.length >= (k.kind === 'couples' ? 2 : 1)) out.push(k);
    }
    return out;
  }

  private abs(path: string): string {
    return `${this.env.PUBLIC_URL.replace(/\/+$/, '')}${path}`;
  }

  private page(path: string, title: string, description: string, extra: Partial<HeadTags> = {}): HeadTags {
    const fullTitle = path === '/' ? `${SITE} · At-home colouring kits` : `${title} · ${SITE}`;
    const desc = clip(description || DEFAULT_DESC);
    return {
      status: 200,
      title: fullTitle,
      description: desc,
      canonical: this.abs(path),
      robots: 'index, follow',
      og: { 'og:site_name': SITE, 'og:type': 'website', 'og:title': fullTitle, 'og:description': desc, 'og:url': this.abs(path), 'twitter:card': 'summary_large_image' },
      jsonLd: [],
      ...extra,
    };
  }

  private notFound(): HeadTags {
    return { status: 404, title: `Not found · ${SITE}`, description: DEFAULT_DESC, canonical: null, robots: 'noindex, follow', og: { 'og:site_name': SITE, 'og:title': SITE }, jsonLd: [] };
  }

  private crumbs(items: Array<[string, string]>): Record<string, unknown> {
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: this.abs(path) })),
    };
  }

  async head(rawPath: string): Promise<HeadTags> {
    let path = (rawPath || '/').split(/[?#]/)[0];
    if (!path.startsWith('/')) path = `/${path}`;
    path = path.replace(/\/{2,}/g, '/');
    if (path.length > 1) path = path.replace(/\/+$/, '');
    let segs: string[];
    try {
      segs = path.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
    } catch {
      return this.notFound();
    }

    if (segs.length === 0) {
      return this.page('/', SITE, DEFAULT_DESC, {
        jsonLd: [
          { '@context': 'https://schema.org', '@type': 'Organization', name: SITE, url: this.abs('/') },
          {
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: SITE,
            url: this.abs('/'),
            potentialAction: { '@type': 'SearchAction', target: `${this.abs('/search')}?q={search_term_string}`, 'query-input': 'required name=search_term_string' },
          },
        ],
      });
    }

    if (NOINDEX_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
      return { ...this.page(path, segs[0] === 'search' ? 'Search' : SITE, DEFAULT_DESC), robots: 'noindex, nofollow', canonical: null };
    }
    if ((path === '/kits' || path === '/kits/build') && !(await this.settings.get('KITS_ENABLED'))) return this.notFound();
    if (STATIC_PAGES[path]) return this.page(path, STATIC_PAGES[path].title, STATIC_PAGES[path].description);

    if (segs[0] === 'designs' && segs.length === 2) return this.designHead(segs[1]);

    // BUN-1: published kits only; drafts, hidden and unknown slugs are 404.
    if (segs[0] === 'kits' && segs.length === 2) {
      const [kit] = await this.liveKits({ slug: segs[1] });
      if (!kit) return this.notFound();
      return this.page(path, kit.name, kit.description ?? '', { jsonLd: [this.crumbs([['Kits', '/kits'], [kit.name, path]])] });
    }

    if (segs[0] === 'groups' && segs.length <= 2) {
      const view = await this.prisma.merchView.findUnique({ where: { storefront_slug: { storefront: 'main', slug: segs[1] ?? 'groups' } } });
      if (!view) return this.notFound();
      return this.page(path, view.name, view.description ?? '', { jsonLd: [this.crumbs([[view.name, path]])] });
    }

    if (segs.length <= 2) {
      const col = await this.prisma.collection.findUnique({ where: { storefront_slug: { storefront: 'main', slug: segs[0] } } });
      if (!col) return this.notFound();
      if (segs.length === 1) {
        return this.page(path, `${col.name} colouring kits`, col.description ?? '', {
          jsonLd: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: col.name, url: this.abs(path) }, this.crumbs([[col.name, `/${col.slug}`]])],
        });
      }
      const cat = await this.prisma.category.findUnique({ where: { storefront_collectionId_slug: { storefront: 'main', collectionId: col.id, slug: segs[1] } } });
      if (!cat) return this.notFound();
      return this.page(path, `${cat.name} · ${col.name}`, cat.description ?? col.description ?? '', {
        jsonLd: [
          { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `${cat.name} · ${col.name}`, url: this.abs(path) },
          this.crumbs([[col.name, `/${col.slug}`], [cat.name, path]]),
        ],
      });
    }
    return this.notFound();
  }

  private async designHead(slug: string): Promise<HeadTags> {
    let d;
    try {
      d = await this.catalog.detail(slug);
    } catch {
      return this.notFound();
    }
    const path = `/designs/${encodeURIComponent(d.slug)}`;
    const image = d.previewUrl ? this.abs(d.previewUrl) : undefined;
    const product: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: d.title,
      description: clip(d.description, 500),
      sku: d.slug,
      brand: { '@type': 'Brand', name: SITE },
      category: `${d.collectionName} / ${d.categoryName}`,
      ...(image ? { image } : {}),
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: 'USD',
        lowPrice: (d.fromPriceCents / 100).toFixed(2),
        offerCount: Math.max(1, d.sizes.length),
        availability: 'https://schema.org/InStock',
        url: this.abs(path),
      },
    };
    if (d.reviewSummary.count > 0 && d.reviewSummary.average !== null) {
      product.aggregateRating = { '@type': 'AggregateRating', ratingValue: d.reviewSummary.average, reviewCount: d.reviewSummary.count };
    }
    const tags = this.page(path, d.title, d.description, {
      jsonLd: [product, this.crumbs([[d.collectionName, `/${d.collectionSlug}`], [d.categoryName, `/${d.collectionSlug}/${d.categorySlug}`], [d.title, path]])],
    });
    tags.og = { ...tags.og, 'og:type': 'product', ...(image ? { 'og:image': image, 'twitter:image': image } : {}) };
    return tags;
  }

  renderTags(t: HeadTags): string {
    const lines = [
      `<title>${esc(t.title)}</title>`,
      `<meta name="description" content="${esc(t.description)}">`,
      `<meta name="robots" content="${esc(t.robots)}">`,
      ...(t.canonical ? [`<link rel="canonical" href="${esc(t.canonical)}">`] : []),
      ...Object.entries(t.og).map(([k, v]) => (k.startsWith('twitter:') ? `<meta name="${esc(k)}" content="${esc(v)}">` : `<meta property="${esc(k)}" content="${esc(v)}">`)),
      ...t.jsonLd.map((j) => `<script type="application/ld+json">${jsonLd(j)}</script>`),
    ];
    return lines.map((l) => `    ${l}`).join('\n');
  }

  /** Injects tags into the built SPA shell: replaces <title>, inserts before </head>. */
  inject(html: string, t: HeadTags): string {
    const withoutTitle = html.replace(/<title>[\s\S]*?<\/title>\s*/i, '').replace(/<meta\s+name=["']description["'][^>]*>\s*/i, '');
    return withoutTitle.replace(/<\/head>/i, `${this.renderTags(t)}\n  <!--bb-head-->\n  </head>`);
  }

  async shell(): Promise<string> {
    try {
      const s = await stat(this.env.WEB_INDEX_HTML);
      if (!this.template || this.template.mtimeMs !== s.mtimeMs) this.template = { mtimeMs: s.mtimeMs, html: await readFile(this.env.WEB_INDEX_HTML, 'utf8') };
      return this.template.html;
    } catch {
      return '<!doctype html>\n<html lang="en" data-theme="main">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>Brush and Blush</title>\n  </head>\n  <body>\n    <div id="root"></div>\n  </body>\n</html>\n';
    }
  }

  async render(path: string): Promise<{ status: number; html: string }> {
    const tags = await this.head(path);
    return { status: tags.status, html: this.inject(await this.shell(), tags) };
  }

  /** Sitemap: home, collections, categories, views and every published couples / kids design. */
  async sitemap(): Promise<string> {
    const [collections, views, designs, kits] = await Promise.all([
      this.prisma.collection.findMany({ where: { storefront: 'main' }, include: { categories: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.merchView.findMany({ where: { storefront: 'main' } }),
      this.prisma.design.findMany({ where: publicDesignWhere(), select: { slug: true, updatedAt: true }, orderBy: { slug: 'asc' }, take: 45_000 }),
      this.liveKits(),
    ]);
    const urls: Array<{ loc: string; lastmod?: string }> = [{ loc: this.abs('/') }];
    for (const c of collections) {
      urls.push({ loc: this.abs(`/${c.slug}`) });
      for (const k of c.categories) urls.push({ loc: this.abs(`/${c.slug}/${k.slug}`) });
    }
    for (const v of views) urls.push({ loc: this.abs(v.slug === 'groups' ? '/groups' : `/groups/${v.slug}`) });
    if (await this.settings.get('KITS_ENABLED')) urls.push({ loc: this.abs('/kits') }, { loc: this.abs('/kits/build') });
    for (const k of kits) urls.push({ loc: this.abs(`/kits/${encodeURIComponent(k.slug)}`), lastmod: k.updatedAt.toISOString().slice(0, 10) });
    for (const d of designs) urls.push({ loc: this.abs(`/designs/${encodeURIComponent(d.slug)}`), lastmod: d.updatedAt.toISOString().slice(0, 10) });
    const body = urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  }

  robots(): string {
    const disallow = ['/account', '/cart', '/checkout', '/search', '/wishlist', '/order', '/orders', '/sign-in', '/auth', '/api/'];
    return `User-agent: *\nAllow: /api/assets/previews/\n${disallow.map((d) => `Disallow: ${d}`).join('\n')}\n\nSitemap: ${this.abs('/sitemap.xml')}\n`;
  }
}
