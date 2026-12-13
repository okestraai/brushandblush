import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Head injection for `vite dev` and `vite preview` (compose `web` service), DECISIONS D2. The API owns the tags
 * (`GET /api/seo/tags?path=` renders title, meta, OG and JSON-LD from public catalog data); this plugin only splices
 * them into index.html and, in preview, sets the HTTP status (404 for unknown / unpublished slugs). In production
 * nginx sends HTML navigations to `/api/seo/render` instead, and proxies /sitemap.xml and /robots.txt.
 * If the API is down the page still loads with the static <title>.
 */
const SKIP = /^\/(api|@|src|node_modules|assets)\b|\.[a-z0-9]+$/i;

async function fetchTags(target: string, url: string): Promise<{ status: number; html: string } | null> {
  try {
    const res = await fetch(`${target}/api/seo/tags?path=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(1500) });
    return res.ok ? ((await res.json()) as { status: number; html: string }) : null;
  } catch {
    return null;
  }
}

function inject(html: string, tags: string): string {
  return html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<\/head>/i, `${tags}\n  </head>`);
}

export function seoHead(target: string, distDir: string): Plugin {
  return {
    name: 'bb-seo-head',
    transformIndexHtml: {
      order: 'post',
      async handler(html, ctx) {
        if (!ctx.server) return html; // build output stays generic; the server injects per request
        const tags = await fetchTags(target, ctx.originalUrl ?? ctx.path);
        return tags ? inject(html, tags.html) : html;
      },
    },
    configurePreviewServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? '/';
        const path = url.split('?')[0];
        if (req.method !== 'GET' || SKIP.test(path) || !(req.headers.accept ?? '').includes('text/html')) return next();
        if (path === '/sitemap.xml' || path === '/robots.txt') return next();
        try {
          const [html, tags] = await Promise.all([readFile(join(distDir, 'index.html'), 'utf8'), fetchTags(target, url)]);
          res.statusCode = tags?.status ?? 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(tags ? inject(html, tags.html) : html);
        } catch {
          next();
        }
      });
    },
  };
}
