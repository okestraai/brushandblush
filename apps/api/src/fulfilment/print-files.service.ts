import { Inject, Injectable, Logger } from '@nestjs/common';
import { POLICY_TEXT, PrintFileJob, RenderFileParams, isSettingKey, type InkProfile } from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import { JobsService } from '../orders/jobs.service';
import { EmailService } from '../orders/email.service';
import { OrderStateService } from '../orders/order-state.service';
import { DownloadsService } from '../downloads/downloads.service';
import { renderVectorPdf } from './vector-pdf';
import { orderViewToken } from '../orders/order-tokens';
import { PRINT_ON } from '../pricing/pricing-engine';

export interface JobOutcome {
  /** true = ask the worker to retry later (HTTP 503 from the internal runner). */
  retry: boolean;
  detail?: string;
}

const BLEED_IN = 0.125;
const DPI = 300;
const MAX_COLLECT_ATTEMPTS = 40;

interface ItemOptions {
  designSlug?: string;
  sizeCode?: string;
  widthIn?: number;
  heightIn?: number;
  mediumCode?: string | null;
  inkProfile?: InkProfile | null;
}

/**
 * FUL-1 / DIG-2 file pipeline per order item. `render` asks apps/imaging to render the SVG master at the exact
 * ordered size (vector PDF + 300 DPI PNG, bleed for print, per-size line weight; DECISIONS "Every outline master
 * is a vector"), via the imaging task `render_print_file`, then `collect` waits for the outputs. With PRINT_RENDERER=stub (tests) the API renders the vector PDF
 * itself and no PNG. When an order's files are ready: downloads are emailed (DIG-4), download-only orders are
 * delivered, and shipped items go to the fulfilment partner.
 */
@Injectable()
export class PrintFilesService {
  private readonly logger = new Logger('PrintFiles');

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly jobs: JobsService,
    private readonly email: EmailService,
    private readonly state: OrderStateService,
    private readonly downloads: DownloadsService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async handleJob(raw: unknown, attempt = 1): Promise<JobOutcome> {
    const job = PrintFileJob.parse(raw);
    return job.step === 'collect' ? this.collect(job.orderItemId, attempt) : this.render(job.orderItemId);
  }

  async lineWeightPt(sizeCode: string): Promise<number> {
    const key = `LINE_WEIGHT_CPT_${sizeCode.toUpperCase()}`;
    return isSettingKey(key) ? Number(await this.settings.get(key)) / 100 : 1.5;
  }

  async params(itemId: string): Promise<{ params: RenderFileParams; masterKey: string | null; masterContainer: string; designId: string | null }> {
    const item = await this.prisma.orderItem.findUniqueOrThrow({ where: { id: itemId }, include: { order: true, design: { include: { assets: { where: { kind: 'master' } } } } } });
    const o = item.options as ItemOptions;
    const purpose = item.kitType === 'download' ? 'download' : 'print';
    const master = item.design?.assets.find((a) => a.contentType.includes('svg') || a.storageKey.endsWith('.svg')) ?? item.design?.assets[0];
    const base = `orders/${item.order.number}/${item.id}/${purpose}`;
    return {
      masterKey: master?.storageKey ?? null,
      // Catalog and custom masters both live in `masters` today (custom: custom/{designId}/master.svg); read the asset's own container.
      masterContainer: master?.container ?? 'masters',
      designId: item.designId,
      params: {
        purpose,
        orderNumber: item.order.number,
        orderItemId: item.id,
        widthIn: o.widthIn ?? 8,
        heightIn: o.heightIn ?? 10,
        bleedIn: purpose === 'print' ? BLEED_IN : 0,
        dpi: DPI,
        lineWeightPt: await this.lineWeightPt(o.sizeCode ?? '8x10'),
        inkProfile: o.inkProfile ?? 'standard',
        outputContainer: 'print-files',
        pdfKey: `${base}.pdf`,
        pngKey: `${base}.png`,
        footerText: `Brush and Blush order ${item.order.number}. ${purpose === 'download' ? POLICY_TEXT.licence : 'Printed to order.'}`,
        metadata: { title: item.designTitle, subject: `Brush and Blush order ${item.order.number}`, keywords: ['Brush and Blush', `order:${item.order.number}`, `item:${item.id}`], licence: POLICY_TEXT.licence },
        includeGuides: purpose === 'download',
        guideLines: purpose === 'download' ? [...colourGuideLines(item.design?.colourGuide), '', ...printGuideLines(o.mediumCode ?? null)] : [],
      },
    };
  }

  async render(itemId: string): Promise<JobOutcome> {
    const { params, masterKey, masterContainer, designId } = await this.params(itemId);
    if (!masterKey) return this.fail(itemId, 'No vector master for this design');
    if (this.env.PRINT_RENDERER === 'imaging') {
      await this.prisma.orderItem.update({ where: { id: itemId }, data: { fileStatus: 'rendering' } });
      // A re-render (EC-FUL-01, faulty file) must not be satisfied by the previous outputs.
      for (const key of [params.pdfKey, params.pngKey]) await this.storage.delete('print-files', key).catch(() => undefined);
      // FUL-1 / DIG-2: apps/imaging renders the vector PDF + 300 DPI PNG from the stored SVG master (bb_imaging/print_file.py).
      await this.jobs.enqueue('imaging', { task: 'render_print_file', designId: designId ?? undefined, sourceKey: masterKey, container: masterContainer, params: RenderFileParams.parse(params) });
      await this.jobs.enqueue('print-files', { orderId: (await this.orderIdOf(itemId))!, orderItemId: itemId, step: 'collect' }, { delay: 5_000, attempts: MAX_COLLECT_ATTEMPTS, backoff: { type: 'fixed', delay: 5_000 } });
      return { retry: false, detail: 'rendering' };
    }
    const svg = (await this.storage.get(masterContainer as Parameters<StorageService['get']>[0], masterKey)).toString('utf8');
    const item = await this.prisma.orderItem.findUniqueOrThrow({ where: { id: itemId }, include: { design: true } });
    const o = item.options as ItemOptions;
    const pdf = await renderVectorPdf({
      svg,
      widthIn: params.widthIn,
      heightIn: params.heightIn,
      bleedIn: params.bleedIn,
      lineWeightPt: params.lineWeightPt,
      inkProfile: params.inkProfile,
      footerText: params.footerText,
      metadata: params.metadata,
      guides: params.includeGuides ? { colourGuide: colourGuideLines(item.design?.colourGuide), printGuide: printGuideLines(o.mediumCode ?? null) } : null,
      // (stub only: tests run without the imaging worker; production refuses PRINT_RENDERER=stub)
    });
    await this.storage.put({ container: 'print-files', key: params.pdfKey, body: pdf, contentType: 'application/pdf' });
    await this.prisma.orderItem.update({ where: { id: itemId }, data: { printFileKey: params.pdfKey, pngFileKey: null, fileStatus: 'ready', filesReadyAt: new Date() } });
    await this.onItemReady(itemId);
    return { retry: false, detail: 'ready (stub renderer, vector PDF only)' };
  }

  /** Imaging writes both outputs; once both exist the item is ready. */
  async collect(itemId: string, attempt: number): Promise<JobOutcome> {
    const { params } = await this.params(itemId);
    const [pdf, png] = await Promise.all([this.storage.exists('print-files', params.pdfKey), this.storage.exists('print-files', params.pngKey)]);
    if (pdf && png) {
      await this.prisma.orderItem.update({ where: { id: itemId }, data: { printFileKey: params.pdfKey, pngFileKey: params.pngKey, fileStatus: 'ready', filesReadyAt: new Date() } });
      await this.onItemReady(itemId);
      return { retry: false, detail: 'ready' };
    }
    if (attempt >= MAX_COLLECT_ATTEMPTS) return this.fail(itemId, 'Renderer did not produce the files in time');
    return { retry: true, detail: 'waiting for renderer' };
  }

  private async orderIdOf(itemId: string): Promise<string | undefined> {
    return (await this.prisma.orderItem.findUnique({ where: { id: itemId }, select: { orderId: true } }))?.orderId;
  }

  private async fail(itemId: string, reason: string): Promise<JobOutcome> {
    const item = await this.prisma.orderItem.update({ where: { id: itemId }, data: { fileStatus: 'failed' }, include: { order: true } });
    await this.email.queue('support.alert', this.env.SUPPORT_EMAIL, { title: `File rendering failed for ${item.order.number}`, detail: `${item.designTitle} (${item.sizeLabel}): ${reason}` });
    return { retry: false, detail: reason };
  }

  /**
   * Custom outlines (flows/custom.md §3, EC-CUS-10): files rendered from a customer's own outline are deleted
   * CUSTOM_PRINT_FILE_RETENTION_DAYS after the order is delivered (claim window). Download-only orders count from
   * delivery too. Idempotent; called by the custom lane's retention sweep (or POST /api/internal/maintenance/...).
   */
  async purgeCustomPrintFiles(now = new Date()): Promise<{ purged: number }> {
    const days = Number(await this.settings.get('CUSTOM_PRINT_FILE_RETENTION_DAYS'));
    const cutoff = new Date(now.getTime() - days * 86_400_000);
    const items = await this.prisma.orderItem.findMany({
      where: {
        design: { isCustom: true },
        OR: [{ printFileKey: { not: null } }, { pngFileKey: { not: null } }],
        order: { events: { some: { toStatus: 'delivered', createdAt: { lte: cutoff } } } },
      },
      select: { id: true, printFileKey: true, pngFileKey: true },
    });
    for (const i of items) {
      for (const key of [i.printFileKey, i.pngFileKey]) if (key) await this.storage.delete('print-files', key).catch(() => undefined);
      await this.prisma.orderItem.update({ where: { id: i.id }, data: { printFileKey: null, pngFileKey: null, fileStatus: 'purged' } });
    }
    return { purged: items.length };
  }

  async onItemReady(itemId: string): Promise<void> {
    const item = await this.prisma.orderItem.findUniqueOrThrow({ where: { id: itemId } });
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: item.orderId }, include: { items: true, shipments: true } });
    const fileItems = order.items.filter((i) => i.lineType !== 'group_pack' && i.lineType !== 'bundle');
    const downloads = fileItems.filter((i) => i.kitType === 'download');
    const shipped = fileItems.filter((i) => i.kitType !== 'download');
    if (item.kitType === 'download' && downloads.every((i) => i.fileStatus === 'ready')) {
      const files = await this.downloads.filesFor(order.id);
      const t = orderViewToken(this.env.STORAGE_SIGNING_SECRET, order.id);
      await this.email.queue('order.files_ready', order.email, {
        number: order.number,
        files,
        ttlHours: await this.settings.get('DOWNLOAD_LINK_TTL_HOURS'),
        orderUrl: `${this.env.PUBLIC_URL.replace(/\/$/, '')}/order/${order.number}?t=${t}`,
      });
      // DIG-6: a download-only order skips fulfilment; it is delivered once its files are ready.
      if (shipped.length === 0 && order.status === 'paid') await this.state.transition(order.id, 'delivered', { reason: 'files_ready' });
    }
    if (item.kitType !== 'download' && shipped.every((i) => i.fileStatus === 'ready')) {
      for (const s of order.shipments.filter((x) => x.status === 'pending' && !x.deadLetteredAt)) {
        await this.jobs.enqueue('fulfilment', { orderId: order.id, action: 'submit', shipmentId: s.id });
      }
    }
  }
}

function colourGuideLines(guide: unknown): string[] {
  if (!guide) return ['Colour suggestions for this design are on the printed card in shipped kits.'];
  if (Array.isArray(guide)) return guide.map((g) => (typeof g === 'string' ? g : JSON.stringify(g)));
  if (typeof guide === 'object') return Object.entries(guide as Record<string, unknown>).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  return [String(guide)];
}

/** DIG-3 print guide. */
export function printGuideLines(mediumCode: string | null): string[] {
  return [
    'Print at actual size, no scaling. Check the 1-inch mark on the sheet with a ruler.',
    `Recommended paper: ${mediumCode ? (PRINT_ON[mediumCode] ?? 'heavyweight paper') : 'heavyweight paper'}.`,
    'Coloured pencils: smooth heavyweight paper. Crayons: 80 lb cover or heavier. Markers: bleed-resistant marker paper.',
    'Watercolour: cold-press 140 lb (300 gsm) paper. Acrylic: heavy mixed-media or canvas paper.',
    'Printer settings: best quality, greyscale, borderless off, paper type matching your paper.',
    'Home inkjet ink can run under watercolour. Use a laser printer or a print shop, or choose the shipped kit.',
    POLICY_TEXT.licence,
  ];
}
