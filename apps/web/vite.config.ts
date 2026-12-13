import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { seoHead } from './seo-head';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const target = process.env.API_PROXY_TARGET ?? 'http://localhost:4000';
const proxy = {
  '/api': { target, changeOrigin: false, xfwd: true },
  // SEO (catalog lane): sitemap + robots are served by the API.
  '/sitemap.xml': { target, changeOrigin: false, rewrite: () => '/api/seo/sitemap.xml' },
  '/robots.txt': { target, changeOrigin: false, rewrite: () => '/api/seo/robots.txt' },
};

// Workspace packages are consumed as TypeScript source so Vite compiles them (no CJS interop).
// @bb/ui needs no alias: its package.json `exports` already point at TS source and theme.css.
const alias: Record<string, string> = { '@bb/contracts': here('../../packages/contracts/src/index.ts') };

export default defineConfig({
  root: here('.'),
  plugins: [react(), seoHead(target, here('dist'))],
  resolve: { alias },
  server: { port: 5180, strictPort: true, proxy },
  preview: { port: 5180, strictPort: true, proxy },
  build: { outDir: here('dist'), emptyOutDir: true },
});
