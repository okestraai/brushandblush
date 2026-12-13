import { Resvg } from '@resvg/resvg-js';

/**
 * CAT-5: shoppers only ever get a watermarked, low-resolution RASTER preview. Never the vector (QA M2-F02: a vector
 * preview is the master at any print size, with a removable watermark).
 *
 * SVG sources (dev seed, vector masters/previews from the pipeline) are rendered server-side with resvg:
 *  - the source is embedded as an <image> data URI in our own wrapper, so scripts / event handlers / external
 *    references in it can never run or load; metadata, comments and doctype are stripped first (L-15);
 *  - output is a PNG whose long edge is <= PREVIEW_MAX_EDGE_PX, with a diagonal hatch and repeated text burned in.
 * Raster sources made by the imaging worker must already be watermarked and <= PREVIEW_MAX_EDGE_PX (AssetService
 * refuses larger ones).
 */
export const PREVIEW_MAX_EDGE_PX = 1200;
export const WATERMARK_TEXT = 'Brush and Blush · preview';

export function stripSvgMetadata(svg: string): string {
  return svg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .trim();
}

function sourceSize(svg: string, fallbackW: number, fallbackH: number): { w: number; h: number } {
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(svg);
  if (vb) return { w: Number(vb[1]) || fallbackW, h: Number(vb[2]) || fallbackH };
  const w = /\swidth\s*=\s*["']([\d.]+)/i.exec(svg);
  const h = /\sheight\s*=\s*["']([\d.]+)/i.exec(svg);
  return { w: Number(w?.[1]) || fallbackW, h: Number(h?.[1]) || fallbackH };
}

/** The wrapper document (internal only; never served). Exported for tests. */
export function watermarkWrapperSvg(source: string, maxEdge = PREVIEW_MAX_EDGE_PX): { svg: string; w: number; h: number } {
  const clean = stripSvgMetadata(source);
  const { w: sw, h: sh } = sourceSize(clean, 1000, 1000);
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const data = Buffer.from(clean, 'utf8').toString('base64');
  const tile = Math.max(60, Math.round(Math.max(w, h) / 5));
  const font = Math.max(12, Math.round(tile / 8));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs><pattern id="bbwm" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">` +
    `<line x1="0" y1="0" x2="${tile}" y2="0" stroke="#A8324A" stroke-opacity="0.22" stroke-width="${Math.max(2, Math.round(tile / 40))}"/>` +
    `<text x="4" y="${Math.round(tile / 2)}" font-family="sans-serif" font-size="${font}" fill="#A8324A" fill-opacity="0.35">${WATERMARK_TEXT.replace('&', '&amp;')}</text>` +
    `</pattern></defs>` +
    `<rect width="100%" height="100%" fill="#ffffff"/>` +
    `<image href="data:image/svg+xml;base64,${data}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>` +
    `<rect width="100%" height="100%" fill="url(#bbwm)"/>` +
    `</svg>`;
  return { svg, w, h };
}

/** Renders an SVG source to a watermarked PNG, long edge <= maxEdge. */
export function watermarkSvgToPng(source: string, maxEdge = PREVIEW_MAX_EDGE_PX): { png: Buffer; w: number; h: number } {
  const { svg, w } = watermarkWrapperSvg(source, maxEdge);
  const rendered = new Resvg(svg, { fitTo: { mode: 'width', value: w }, font: { loadSystemFonts: true, defaultFontFamily: 'sans-serif' } }).render();
  return { png: Buffer.from(rendered.asPng()), w: rendered.width, h: rendered.height };
}
