import { createHash } from 'node:crypto';

/** Decorator-free so the seed script (tsx) can import it. */
export type PlaceholderOrientation = 'portrait' | 'landscape' | 'square';

const DIMS = { portrait: [2400, 3000], landscape: [3000, 2400], square: [2400, 2400] } as const;

/** Deterministic SVG line-art placeholders. Same prompt + seed => same bytes. */
export function placeholderSvg(title: string, orientation: PlaceholderOrientation, seed: number): { svg: string; w: number; h: number } {
  const [w, h] = DIMS[orientation];
  const hash = createHash('sha256').update(`${title}:${seed}`).digest();
  const shapes = Array.from({ length: 6 }, (_, i) => {
    const cx = 200 + (hash[i * 3] / 255) * (w - 400);
    const cy = 200 + (hash[i * 3 + 1] / 255) * (h - 600);
    const r = 120 + (hash[i * 3 + 2] / 255) * 360;
    return `<circle cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" r="${r.toFixed(0)}"/>`;
  }).join('');
  const safe = title.replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#fff"/><g fill="none" stroke="#222" stroke-width="12">${shapes}<rect x="60" y="60" width="${w - 120}" height="${h - 120}"/></g><text x="${w / 2}" y="${h - 160}" font-family="sans-serif" font-size="96" text-anchor="middle" fill="#222">${safe}</text></svg>`;
  return { svg, w, h };
}

