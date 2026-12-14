import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { PDFDocument, StandardFonts, grayscale, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { AdminPrintPackage, PrintPackageFileKind } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import { buildZip, type ZipEntry } from '../common/zip';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import { JobsService } from '../orders/jobs.service';
import { ORDER_INCLUDE, extrasLabels, orderItemExtras, type FullOrder } from '../orders/orders.service';
import { svgToPaths } from '../fulfilment/vector-pdf';
import { PRINT_ON } from '../pricing/pricing-engine';
import type { ShipToAddress } from '../providers/fulfilment/fulfilment-provider';

interface Actor {
  userId: string;
  ip?: string | null;
}

interface ItemOptions {
  designSlug?: string;
  sizeCode?: string;
  mediumCode?: string | null;
  supplySkus?: string[];
}

interface ColourGuide {
  palette: Array<{ name: string; hex: string }>;
  notes: string;
}

export interface PackageFile {
  body: Buffer;
  contentType: string;
  filename: string;
}

const notFound = (what = 'Order') => new ApiException(HttpStatus.NOT_FOUND, 'not_found', `${what} not found`);
const KIT_LABEL: Record<string, string> = { outline_only: 'Outline only', full_kit: 'Full kit', download: 'Download' };
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'item';

/** Brand colours for the generated sheets (Sunday Studio v2: plum ink, berry accent, gold rule). */
const INK = rgb(0.17, 0.11, 0.18);
const MUTED = rgb(0.42, 0.37, 0.42);
const BERRY = rgb(0.6, 0.22, 0.31);
const GOLD = rgb(0.78, 0.63, 0.36);

/**
 * ADM-7 print package: everything a person on the production bench needs for an order, downloadable from the
 * admin order page.
 * - Per item: the print file rendered at the exact ordered canvas size (vector PDF and 300 DPI PNG, FUL-1), and a
 *   colour guide sheet (palette swatches, notes, outline thumbnail, medium tips).
 * - Per order: a packing slip (one page per parcel: ship-to, gift message, every kit, supply set and extra) and one
 *   ZIP with all of it.
 * Files stream through the API (staff session + TOTP via @Roles), never as public links, and every download is
 * audit-logged (ADM-10) because the slip carries the customer's address.
 */
@Injectable()
export class PrintPackageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {}

  private async load(number: string): Promise<FullOrder> {
    const order = await this.prisma.order.findUnique({ where: { number }, include: ORDER_INCLUDE });
    if (!order) throw notFound();
    return order;
  }

  /** Items that carry their own files: group-pack and kit parents are containers; their children have the files. */
  private fileItems(order: FullOrder) {
    return order.items.filter((i) => i.lineType !== 'group_pack' && i.lineType !== 'bundle');
  }

  private folder(order: FullOrder, itemId: string): string {
    const items = this.fileItems(order);
    const idx = items.findIndex((i) => i.id === itemId);
    const item = items[idx];
    const o = item.options as ItemOptions;
    return `${String(idx + 1).padStart(2, '0')}-${slugify(item.designTitle)}-${o.sizeCode ?? slugify(item.sizeLabel)}`;
  }

  async manifest(number: string): Promise<AdminPrintPackage> {
    const order = await this.load(number);
    const base = `/api/admin/orders/${encodeURIComponent(order.number)}`;
    const items = this.fileItems(order).map((i) => {
      const files: AdminPrintPackage['items'][number]['files'] = [];
      if (i.printFileKey) files.push({ kind: 'print-pdf', label: `Print file, PDF (${i.sizeLabel})`, href: `${base}/items/${i.id}/files/print-pdf` });
      if (i.pngFileKey) files.push({ kind: 'print-png', label: `Print file, PNG 300 DPI (${i.sizeLabel})`, href: `${base}/items/${i.id}/files/print-png` });
      if (i.designId) files.push({ kind: 'colour-guide', label: 'Colour guide, PDF', href: `${base}/items/${i.id}/files/colour-guide` });
      return {
        itemId: i.id,
        title: i.designTitle,
        sizeLabel: i.sizeLabel,
        mediumName: i.mediumName,
        kitType: i.kitType,
        copies: i.quantity,
        extras: extrasLabels(i.options),
        fileStatus: i.fileStatus as AdminPrintPackage['items'][number]['fileStatus'],
        files,
      };
    });
    const shipped = order.shipments.length > 0;
    return {
      orderNumber: order.number,
      status: order.status,
      ready: items.every((i) => i.fileStatus === 'ready'),
      items,
      packingSlipHref: shipped ? `${base}/packing-slip` : null,
      zipHref: `${base}/print-package`,
    };
  }

  async itemFile(number: string, itemId: string, kind: PrintPackageFileKind, actor: Actor): Promise<PackageFile> {
    const order = await this.load(number);
    const item = this.fileItems(order).find((i) => i.id === itemId);
    if (!item) throw notFound('Item');
    const file = await this.buildItemFile(order, item.id, kind);
    if (!file) throw new ApiException(HttpStatus.CONFLICT, 'file_not_ready', 'This file is not ready yet. Render the files first.');
    await this.audit.record({ actorId: actor.userId, action: 'order.files.download', subjectType: 'order', subjectId: order.id, after: { itemId, kind }, ip: actor.ip });
    return file;
  }

  private async buildItemFile(order: FullOrder, itemId: string, kind: PrintPackageFileKind): Promise<PackageFile | null> {
    const item = order.items.find((i) => i.id === itemId)!;
    const stem = `${order.number}-${this.folder(order, itemId)}`;
    if (kind === 'print-pdf' || kind === 'print-png') {
      const key = kind === 'print-pdf' ? item.printFileKey : item.pngFileKey;
      if (!key || !(await this.storage.exists('print-files', key))) return null;
      return {
        body: await this.storage.get('print-files', key),
        contentType: kind === 'print-pdf' ? 'application/pdf' : 'image/png',
        filename: `${stem}-print.${kind === 'print-pdf' ? 'pdf' : 'png'}`,
      };
    }
    if (!item.designId) return null;
    return { body: await this.colourGuidePdf(order, itemId), contentType: 'application/pdf', filename: `${stem}-colour-guide.pdf` };
  }

  async packingSlip(number: string, actor: Actor): Promise<PackageFile> {
    const order = await this.load(number);
    if (!order.shipments.length) throw new ApiException(HttpStatus.CONFLICT, 'nothing_to_ship', 'This order has nothing to ship');
    const body = await this.packingSlipPdf(order);
    await this.audit.record({ actorId: actor.userId, action: 'order.packing_slip.download', subjectType: 'order', subjectId: order.id, ip: actor.ip });
    return { body, contentType: 'application/pdf', filename: `${order.number}-packing-slip.pdf` };
  }

  /** One ZIP: a folder per item (print PDF, print PNG, colour guide), the packing slip and a README manifest. */
  async zip(number: string, actor: Actor): Promise<PackageFile> {
    const order = await this.load(number);
    const root = order.number;
    const entries: ZipEntry[] = [];
    const missing: string[] = [];
    const readme: string[] = [`Brush and Blush print package, order ${order.number}`, `Generated ${new Date().toISOString()}`, `Status: ${order.status}`, ''];
    for (const item of this.fileItems(order)) {
      const folder = this.folder(order, item.id);
      const extras = extrasLabels(item.options);
      readme.push(`${folder}`, `  ${item.designTitle}: ${item.sizeLabel}, ${item.mediumName ?? 'no medium'}, ${KIT_LABEL[item.kitType] ?? item.kitType}, ${item.quantity} ${item.quantity === 1 ? 'copy' : 'copies'}`);
      if (extras.length) readme.push(`  Extras: ${extras.join(', ')}`);
      for (const [kind, name] of [['print-pdf', 'print.pdf'], ['print-png', 'print.png'], ['colour-guide', 'colour-guide.pdf']] as const) {
        const f = await this.buildItemFile(order, item.id, kind);
        if (f) entries.push({ name: `${root}/${folder}/${name}`, data: f.body });
        else if (kind !== 'colour-guide' || item.designId) missing.push(`${folder}/${name}`);
      }
      readme.push('');
    }
    if (order.shipments.length) entries.push({ name: `${root}/packing-slip.pdf`, data: await this.packingSlipPdf(order) });
    if (missing.length) readme.push('NOT READY (render the files, then download again):', ...missing.map((m) => `  ${m}`), '');
    readme.push('Print the print files at 100% (actual size). Each PDF is the exact canvas size plus 1/8 in bleed.');
    entries.unshift({ name: `${root}/README.txt`, data: Buffer.from(readme.join('\r\n'), 'utf8') });
    await this.audit.record({ actorId: actor.userId, action: 'order.print_package.download', subjectType: 'order', subjectId: order.id, after: { files: entries.length, missing: missing.length }, ip: actor.ip });
    return { body: buildZip(entries), contentType: 'application/zip', filename: `${order.number}-print-package.zip` };
  }

  /** Queue a fresh render for an item whose files are missing or failed (no new shipment; reprint does that). */
  async render(number: string, itemId: string, actor: Actor): Promise<{ queued: true }> {
    const order = await this.load(number);
    if (['cancelled', 'refunded'].includes(order.status)) throw new ApiException(HttpStatus.CONFLICT, 'illegal_transition', 'Cancelled or refunded orders are not rendered');
    const item = this.fileItems(order).find((i) => i.id === itemId);
    if (!item) throw notFound('Item');
    await this.prisma.orderItem.update({ where: { id: item.id }, data: { fileStatus: 'pending' } });
    await this.jobs.enqueue('print-files', { orderId: order.id, orderItemId: item.id, step: 'render' });
    await this.audit.record({ actorId: actor.userId, action: 'order.files.render', subjectType: 'order', subjectId: order.id, after: { itemId }, ip: actor.ip });
    return { queued: true };
  }

  // ── PDF builders ──

  async colourGuidePdf(order: FullOrder, itemId: string): Promise<Buffer> {
    const item = order.items.find((i) => i.id === itemId)!;
    const design = item.designId
      ? await this.prisma.design.findUnique({ where: { id: item.designId }, include: { assets: { where: { kind: 'master' } } } })
      : null;
    const o = item.options as ItemOptions;
    const guide = parseColourGuide(design?.colourGuide);
    const doc = await PDFDocument.create();
    doc.setTitle(`${item.designTitle}: colour guide`);
    doc.setAuthor('Brush and Blush');
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const serif = await doc.embedFont(StandardFonts.TimesRoman);
    const page = doc.addPage([612, 792]); // US Letter
    const M = 54;
    let y = 792 - M;

    page.drawText('BRUSH & BLUSH  ·  COLOUR GUIDE', { x: M, y, size: 8, font: bold, color: GOLD });
    y -= 34;
    page.drawText(item.designTitle, { x: M, y, size: 28, font: serif, color: INK, maxWidth: 330 });
    y -= 20;
    page.drawText([item.sizeLabel, item.mediumName, `Order ${order.number}`].filter(Boolean).join('  ·  '), { x: M, y, size: 9, font: regular, color: MUTED });

    // Outline thumbnail, top right, from the vector master.
    const master = design?.assets.find((a) => a.contentType.includes('svg') || a.storageKey.endsWith('.svg'));
    if (master) {
      try {
        const svg = (await this.storage.get(master.container as Parameters<StorageService['get']>[0], master.storageKey)).toString('utf8');
        drawOutline(page, svg, { x: 612 - M - 170, y: 792 - M - 210, w: 170, h: 210 });
      } catch {
        /* thumbnail is decoration; a missing master never blocks the guide */
      }
    }

    y = 792 - M - 250;
    page.drawLine({ start: { x: M, y }, end: { x: 612 - M, y }, thickness: 0.75, color: GOLD });
    y -= 30;
    page.drawText('Your palette', { x: M, y, size: 15, font: serif, color: INK });
    y -= 18;

    if (guide) {
      const cols = 2;
      const colW = (612 - 2 * M) / cols;
      guide.palette.forEach((p, i) => {
        const cx = M + (i % cols) * colW;
        const cy = y - Math.floor(i / cols) * 46;
        page.drawRectangle({ x: cx, y: cy - 30, width: 30, height: 30, color: hexToRgb(p.hex), borderColor: grayscale(0.8), borderWidth: 0.5 });
        page.drawText(p.name, { x: cx + 42, y: cy - 13, size: 11, font: bold, color: INK, maxWidth: colW - 50 });
        page.drawText(p.hex.toUpperCase(), { x: cx + 42, y: cy - 26, size: 8.5, font: regular, color: MUTED });
      });
      y -= Math.ceil(guide.palette.length / cols) * 46 + 14;
      if (guide.notes) {
        page.drawText('Notes', { x: M, y, size: 11, font: bold, color: INK });
        y -= 15;
        for (const line of wrap(guide.notes, regular, 10, 612 - 2 * M)) {
          page.drawText(line, { x: M, y, size: 10, font: regular, color: INK });
          y -= 14;
        }
        y -= 8;
      }
    } else {
      for (const line of wrap('This design has no palette on file. Use the coloured example on the design page as the guide card, or choose freely.', regular, 10, 612 - 2 * M)) {
        page.drawText(line, { x: M, y, size: 10, font: regular, color: MUTED });
        y -= 14;
      }
      y -= 8;
    }

    page.drawText('Tips for your medium', { x: M, y, size: 11, font: bold, color: INK });
    y -= 15;
    for (const tip of mediumTips(o.mediumCode ?? null)) {
      for (const [n, line] of wrap(tip, regular, 10, 612 - 2 * M - 12).entries()) {
        if (n === 0) page.drawCircle({ x: M + 3, y: y + 3.5, size: 1.6, color: BERRY });
        page.drawText(line, { x: M + 12, y, size: 10, font: regular, color: INK });
        y -= 14;
      }
    }
    page.drawText(`Brush and Blush  ·  ${order.number}  ·  ${item.designTitle}`, { x: M, y: 30, size: 7, font: regular, color: MUTED });
    return Buffer.from(await doc.save());
  }

  async packingSlipPdf(order: FullOrder): Promise<Buffer> {
    const doc = await PDFDocument.create();
    doc.setTitle(`${order.number}: packing slip`);
    doc.setAuthor('Brush and Blush');
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const serif = await doc.embedFont(StandardFonts.TimesRoman);
    const skus = new Set<string>();
    for (const i of order.items) for (const s of (i.options as ItemOptions).supplySkus ?? []) skus.add(s);
    const supplies = new Map((await this.prisma.supplyItem.findMany({ where: { sku: { in: [...skus] } }, select: { sku: true, name: true } })).map((s) => [s.sku, s.name]));
    const byId = new Map(order.items.map((i) => [i.id, i]));

    for (const s of order.shipments) {
      const page = doc.addPage([612, 792]);
      const M = 54;
      let y = 792 - M;
      const showPrices = !(s.isGift && s.hidePrices);
      page.drawText('Brush & Blush', { x: M, y: y - 6, size: 22, font: serif, color: INK });
      page.drawText('PACKING SLIP', { x: 612 - M - bold.widthOfTextAtSize('PACKING SLIP', 9), y, size: 9, font: bold, color: GOLD });
      page.drawText(`${order.number}-${s.destination + 1}`, { x: 612 - M - bold.widthOfTextAtSize(`${order.number}-${s.destination + 1}`, 13), y: y - 18, size: 13, font: bold, color: INK });
      y -= 44;
      page.drawLine({ start: { x: M, y }, end: { x: 612 - M, y }, thickness: 0.75, color: GOLD });
      y -= 24;

      const a = (s.addressSnapshot ?? null) as unknown as ShipToAddress | null;
      page.drawText('SHIP TO', { x: M, y, size: 8, font: bold, color: MUTED });
      page.drawText('DETAILS', { x: 330, y, size: 8, font: bold, color: MUTED });
      y -= 16;
      const addr = a ? [a.name, a.line1, a.line2, `${a.city}, ${a.region} ${a.postalCode}`, a.country].filter(Boolean) as string[] : ['No address on file'];
      const details = [
        `Ordered ${order.createdAt.toISOString().slice(0, 10)}`,
        `Shipping: ${s.methodCode ?? 'standard'}`,
        `Parcel ${s.destination + 1} of ${order.shipments.filter((x) => x.addressSnapshot).length || 1}`,
        ...(s.isGift ? ['Gift: no prices in the box'] : []),
      ];
      for (let r = 0; r < Math.max(addr.length, details.length); r++) {
        if (addr[r]) page.drawText(addr[r], { x: M, y, size: 11, font: r === 0 ? bold : regular, color: INK });
        if (details[r]) page.drawText(details[r], { x: 330, y, size: 10, font: regular, color: INK });
        y -= 15;
      }
      y -= 16;

      // Table header
      page.drawRectangle({ x: M, y: y - 6, width: 612 - 2 * M, height: 22, color: rgb(0.96, 0.93, 0.88) });
      page.drawText('PACKED', { x: M + 8, y, size: 8, font: bold, color: MUTED });
      page.drawText('QTY', { x: M + 58, y, size: 8, font: bold, color: MUTED });
      page.drawText('ITEM', { x: M + 96, y, size: 8, font: bold, color: MUTED });
      if (showPrices) page.drawText('TOTAL', { x: 612 - M - 50, y, size: 8, font: bold, color: MUTED });
      y -= 28;

      const parentFirstChild = new Set<string>();
      for (const i of order.items.filter((x) => x.lineType === 'group_pack' || x.lineType === 'bundle')) {
        const first = s.items.find((si) => byId.get(si.orderItemId)?.parentItemId === i.id);
        if (first) parentFirstChild.add(first.orderItemId);
      }
      for (const si of s.items) {
        const i = byId.get(si.orderItemId);
        if (!i) continue;
        const o = i.options as ItemOptions;
        const parent = i.parentItemId ? byId.get(i.parentItemId) : undefined;
        const lines: string[] = [
          [i.sizeLabel, i.mediumName, KIT_LABEL[i.kitType] ?? i.kitType].filter(Boolean).join('  ·  '),
          ...((o.supplySkus ?? []).length ? [`Supplies: ${(o.supplySkus ?? []).map((k) => supplies.get(k) ?? k).join(', ')}`] : []),
          ...extrasLabels(i.options).map((e) => `Extra: ${e}`),
          // BUN-1: a kit design names its kit on the slip.
          ...(parent && orderItemExtras(parent.options).kitName ? [`Kit: ${orderItemExtras(parent.options).kitName}`] : []),
          ...(parent && parentFirstChild.has(i.id)
            ? [
                ...((parent.options as ItemOptions).supplySkus ?? []).map((k) => `${parent.lineType === 'bundle' ? 'Kit' : 'Group'} supplies: ${supplies.get(k) ?? k}`),
                ...extrasLabels(parent.options).map((e) => `Group extra: ${e}`),
              ]
            : []),
        ];
        page.drawRectangle({ x: M + 10, y: y - 2, width: 11, height: 11, borderColor: INK, borderWidth: 0.8 });
        page.drawText(String(si.quantity), { x: M + 60, y, size: 11, font: bold, color: INK });
        page.drawText(i.designTitle, { x: M + 96, y, size: 11, font: bold, color: INK, maxWidth: 330 });
        if (showPrices) page.drawText(money(i.lineTotalCents), { x: 612 - M - 50, y, size: 10, font: regular, color: INK });
        y -= 15;
        for (const l of lines) {
          for (const w of wrap(l, regular, 9, 612 - 2 * M - 110)) {
            page.drawText(w, { x: M + 96, y, size: 9, font: regular, color: MUTED });
            y -= 12;
          }
        }
        y -= 10;
        page.drawLine({ start: { x: M, y: y + 4 }, end: { x: 612 - M, y: y + 4 }, thickness: 0.4, color: grayscale(0.85) });
        y -= 10;
        if (y < 160) break; // one page per parcel; very large parcels list the rest in the ZIP README
      }

      if (s.isGift && s.giftMessage) {
        y -= 6;
        page.drawText('GIFT MESSAGE (print on the message card)', { x: M, y, size: 8, font: bold, color: BERRY });
        y -= 16;
        for (const w of wrap(s.giftMessage, serif, 13, 612 - 2 * M)) {
          page.drawText(w, { x: M, y, size: 13, font: serif, color: INK });
          y -= 17;
        }
      }
      page.drawText('Every kit includes: printed outline(s), colour guide card and how-to card. Check each box as you pack.', { x: M, y: 40, size: 8, font: regular, color: MUTED });
    }
    return Buffer.from(await doc.save());
  }
}

// ── helpers ──

export function parseColourGuide(raw: unknown): ColourGuide | null {
  const g = raw as Partial<ColourGuide> | null;
  if (!g || !Array.isArray(g.palette)) return null;
  const palette = g.palette.filter((p) => p && typeof p.name === 'string' && /^#[0-9a-fA-F]{6}$/.test(String(p.hex))).slice(0, 12);
  return palette.length ? { palette, notes: typeof g.notes === 'string' ? g.notes : '' } : null;
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  // pdf-lib's standard fonts are WinAnsi: drop characters they cannot encode instead of throwing.
  return out.map((l) => l.replace(/[^\x20-\x7e\xa0-\xff]/g, ''));
}

function drawOutline(page: PDFPage, svg: string, box: { x: number; y: number; w: number; h: number }) {
  const { paths, viewBox } = svgToPaths(svg);
  const scale = Math.min(box.w / viewBox[2], box.h / viewBox[3]);
  const dw = viewBox[2] * scale;
  const dh = viewBox[3] * scale;
  const left = box.x + (box.w - dw) / 2 - viewBox[0] * scale;
  const top = box.y + (box.h + dh) / 2 + viewBox[1] * scale;
  page.drawRectangle({ x: box.x + (box.w - dw) / 2 - 6, y: box.y + (box.h - dh) / 2 - 6, width: dw + 12, height: dh + 12, borderColor: grayscale(0.85), borderWidth: 0.5 });
  for (const d of paths) page.drawSvgPath(d, { x: left, y: top, scale, borderColor: INK, borderWidth: 0.6 / scale });
}

function mediumTips(mediumCode: string | null): string[] {
  const paper = mediumCode ? PRINT_ON[mediumCode] : null;
  const byMedium: Record<string, string[]> = {
    coloured_pencils: ['Start light and build colour in layers; press harder only for the last layer.', 'Colour the largest areas first, then the small ones.'],
    watercolour: ['Wet the area with clean water first for soft skies and sunsets.', 'Let each area dry before painting the one next to it, so colours do not bleed.'],
    acrylic: ['Paint the background first, then work forward to the figures.', 'Two thin coats cover better than one thick one. Rinse brushes often.'],
    markers: ['Colour in small circles, not straight strokes, to avoid streaks.', 'Go from light to dark. Keep a scrap sheet under the page.'],
    crayons: ['Press lightly first, then go over again for brighter colour.', 'Outline an area in its colour first, then fill it in.'],
  };
  return [
    ...(paper ? [`Printed on ${paper}.`] : []),
    ...(mediumCode && byMedium[mediumCode] ? byMedium[mediumCode] : ['Work from the largest areas to the smallest, and from light to dark.']),
    'Take your time: there is no wrong colour.',
  ];
}
