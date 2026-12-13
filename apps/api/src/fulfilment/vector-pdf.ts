import { PDFDocument, StandardFonts, grayscale, rgb } from 'pdf-lib';

/**
 * In-process stand-in for the apps/imaging renderer (PRINT_RENDERER=stub). Honours DECISIONS "Every outline master
 * is a vector": the SVG master's shapes become vector paths in the PDF at the exact ordered size, stroked at the
 * per-size line weight in physical points, with bleed around the trim. It never rasterises or upscales anything,
 * so it produces no PNG: the real renderer rasterises the vector at 300 DPI.
 */

export interface VectorPdfInput {
  svg: string;
  widthIn: number;
  heightIn: number;
  bleedIn: number;
  lineWeightPt: number;
  inkProfile: 'light_grey' | 'standard' | 'waterproof';
  footerText: string;
  metadata: { title: string; subject: string; keywords: string[]; licence: string };
  /** DIG-3 guide pages + EC-DIG-03 1-inch check mark (downloads). */
  guides: { colourGuide: string[]; printGuide: string[] } | null;
}

const num = (s: string | undefined, d = 0) => (s === undefined ? d : Number.parseFloat(s));
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** SVG shapes to path data (`d`), in the SVG's own coordinates. Text and fills are ignored (outlines are strokes). */
export function svgToPaths(svg: string): { paths: string[]; viewBox: [number, number, number, number] } {
  const root = /<svg[^>]*>/.exec(svg)?.[0] ?? '';
  const vb = attr(root, 'viewBox')?.split(/[\s,]+/).map(Number);
  const viewBox: [number, number, number, number] = vb && vb.length === 4 ? [vb[0], vb[1], vb[2], vb[3]] : [0, 0, num(attr(root, 'width'), 1000), num(attr(root, 'height'), 1000)];
  const paths: string[] = [];
  for (const m of svg.matchAll(/<(path|circle|ellipse|rect|line|polyline|polygon)\b[^>]*>/g)) {
    const tag = m[0];
    switch (m[1]) {
      case 'path': {
        const d = attr(tag, 'd');
        if (d) paths.push(d);
        break;
      }
      case 'circle':
      case 'ellipse': {
        const cx = num(attr(tag, 'cx'));
        const cy = num(attr(tag, 'cy'));
        const rx = num(attr(tag, 'rx') ?? attr(tag, 'r'));
        const ry = num(attr(tag, 'ry') ?? attr(tag, 'r'));
        if (rx > 0 && ry > 0) paths.push(`M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`);
        break;
      }
      case 'rect': {
        const w = attr(tag, 'width');
        const h = attr(tag, 'height');
        if (!w || !h || w.endsWith('%') || h.endsWith('%')) break; // background fills
        const x = num(attr(tag, 'x'));
        const y = num(attr(tag, 'y'));
        paths.push(`M ${x} ${y} H ${x + num(w)} V ${y + num(h)} H ${x} Z`);
        break;
      }
      case 'line':
        paths.push(`M ${num(attr(tag, 'x1'))} ${num(attr(tag, 'y1'))} L ${num(attr(tag, 'x2'))} ${num(attr(tag, 'y2'))}`);
        break;
      case 'polyline':
      case 'polygon': {
        const pts = (attr(tag, 'points') ?? '').trim().split(/[\s,]+/).map(Number);
        if (pts.length >= 4) {
          let d = `M ${pts[0]} ${pts[1]}`;
          for (let i = 2; i + 1 < pts.length; i += 2) d += ` L ${pts[i]} ${pts[i + 1]}`;
          paths.push(m[1] === 'polygon' ? `${d} Z` : d);
        }
        break;
      }
    }
  }
  return { paths, viewBox };
}

export async function renderVectorPdf(input: VectorPdfInput): Promise<Buffer> {
  const pt = 72;
  const doc = await PDFDocument.create();
  doc.setTitle(input.metadata.title);
  doc.setSubject(input.metadata.subject);
  doc.setKeywords(input.metadata.keywords);
  doc.setAuthor('Brush and Blush');
  doc.setCreator('Brush and Blush');
  doc.setProducer(`Brush and Blush. ${input.metadata.licence}`);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bleed = input.bleedIn * pt;
  const W = input.widthIn * pt + 2 * bleed;
  const H = input.heightIn * pt + 2 * bleed;
  const page = doc.addPage([W, H]);

  const { paths, viewBox } = svgToPaths(input.svg);
  const margin = 0.25 * pt; // safe area inside the trim, leaves room for the footer
  const areaW = input.widthIn * pt - 2 * margin;
  const areaH = input.heightIn * pt - 2 * margin - 10;
  const scale = Math.min(areaW / viewBox[2], areaH / viewBox[3]);
  const drawnW = viewBox[2] * scale;
  const drawnH = viewBox[3] * scale;
  const left = bleed + margin + (areaW - drawnW) / 2 - viewBox[0] * scale;
  const top = H - (bleed + margin + (areaH - drawnH) / 2) + viewBox[1] * scale;
  const colour = input.inkProfile === 'light_grey' ? grayscale(0.62) : rgb(0, 0, 0);
  for (const d of paths) {
    // borderWidth is scaled with the path, so divide to land on the physical line weight.
    page.drawSvgPath(d, { x: left, y: top, scale, borderColor: colour, borderWidth: input.lineWeightPt / scale });
  }
  page.drawText(input.footerText, { x: bleed + margin, y: bleed + 0.12 * pt, size: 6, font, color: grayscale(0.45) });

  if (input.guides) {
    // EC-DIG-03: a 1-inch check mark so the customer can confirm "actual size" printing.
    const x0 = W - bleed - margin - pt;
    const y0 = bleed + 0.12 * pt + 8;
    page.drawLine({ start: { x: x0, y: y0 }, end: { x: x0 + pt, y: y0 }, thickness: 0.5, color: grayscale(0.45) });
    page.drawText('1 inch', { x: x0 + pt / 2 - 8, y: y0 + 2, size: 5, font, color: grayscale(0.45) });
    for (const [title, lines] of [
      ['Colour guide', input.guides.colourGuide],
      ['Print guide', input.guides.printGuide],
    ] as const) {
      const p = doc.addPage([W, H]);
      let y = H - bleed - margin - 14;
      p.drawText(title, { x: bleed + margin, y, size: 14, font });
      for (const line of lines) {
        y -= 14;
        if (y < bleed + margin + 20) break;
        p.drawText(line.slice(0, 110), { x: bleed + margin, y, size: 9, font });
      }
      p.drawText(input.footerText, { x: bleed + margin, y: bleed + 0.12 * pt, size: 6, font, color: grayscale(0.45) });
    }
  }
  return Buffer.from(await doc.save());
}
