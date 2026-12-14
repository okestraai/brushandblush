import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import type { DownloadFileDto } from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApiException } from '../common/api-exception';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';

export type DownloadFile = 'pdf' | 'png';

interface TokenPayload {
  i: string;
  f: DownloadFile;
  e: number;
}

/**
 * DIG-4/5/9: signed download links that expire (DOWNLOAD_LINK_TTL_HOURS, 24 h), a per-item limit support can reset
 * (DOWNLOAD_LIMIT_PER_ITEM), a download log (time, IP, device) kept as evidence (EC-DIG-07), and neutral file names.
 * The token is an HMAC over (item, file, expiry); nothing in the URL is guessable or reusable after expiry.
 */
@Injectable()
export class DownloadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private sign(body: string): string {
    return createHmac('sha256', `${this.env.STORAGE_SIGNING_SECRET}:downloads`).update(body).digest('base64url');
  }

  async makeToken(orderItemId: string, file: DownloadFile, now = Date.now()): Promise<{ token: string; expiresAt: Date }> {
    const ttlHours = await this.settings.get('DOWNLOAD_LINK_TTL_HOURS');
    const e = Math.floor(now / 1000) + ttlHours * 3600;
    const body = Buffer.from(JSON.stringify({ i: orderItemId, f: file, e } satisfies TokenPayload)).toString('base64url');
    return { token: `${body}.${this.sign(body)}`, expiresAt: new Date(e * 1000) };
  }

  /** Throws `invalid_link` (bad signature/format) or `link_expired`. */
  verifyToken(token: string, now = Date.now()): TokenPayload {
    const [body, sig] = token.split('.');
    if (!body || !sig) throw new ApiException(HttpStatus.NOT_FOUND, 'invalid_link', 'This link is not valid');
    const expected = Buffer.from(this.sign(body));
    const given = Buffer.from(sig);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new ApiException(HttpStatus.NOT_FOUND, 'invalid_link', 'This link is not valid');
    let payload: TokenPayload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    } catch {
      throw new ApiException(HttpStatus.NOT_FOUND, 'invalid_link', 'This link is not valid');
    }
    if (payload.e * 1000 < now) throw new ApiException(HttpStatus.GONE, 'link_expired', 'This link has expired. Download links last 24 hours.');
    return payload;
  }

  url(token: string): string {
    return `${this.env.API_PUBLIC_URL.replace(/\/$/, '')}/api/downloads/file/${encodeURIComponent(token)}`;
  }

  async limitFor(item: { downloadLimit: number | null }): Promise<number> {
    return item.downloadLimit ?? (await this.settings.get('DOWNLOAD_LIMIT_PER_ITEM'));
  }

  /** The download rows for an order (confirmation page, email, account), with fresh links. */
  async filesFor(orderId: string): Promise<DownloadFileDto[]> {
    const items = await this.prisma.orderItem.findMany({ where: { orderId, kitType: 'download', lineType: { not: 'bundle' } }, orderBy: { id: 'asc' } });
    const out: DownloadFileDto[] = [];
    for (const item of items) {
      const limit = await this.limitFor(item);
      const remaining = Math.max(0, limit - item.downloadCount);
      const ready = item.fileStatus === 'ready' && !!item.printFileKey;
      let pdfUrl: string | null = null;
      let pngUrl: string | null = null;
      let expiresAt: string | null = null;
      if (ready && remaining > 0) {
        const pdf = await this.makeToken(item.id, 'pdf');
        pdfUrl = this.url(pdf.token);
        expiresAt = pdf.expiresAt.toISOString();
        if (item.pngFileKey) pngUrl = this.url((await this.makeToken(item.id, 'png')).token);
      }
      out.push({ orderItemId: item.id, title: item.designTitle, sizeLabel: item.sizeLabel, fileStatus: item.fileStatus, limit, remaining, limitReached: remaining === 0, pdfUrl, pngUrl, expiresAt });
    }
    return out;
  }

  /**
   * Serves one file. Counts against the limit, logs the request (DIG-9: the first one makes the download
   * non-refundable) and streams from private storage under a neutral file name.
   */
  async open(token: string, meta: { ip: string | null; userAgent: string | null }): Promise<{ stream: Readable; contentType: string; fileName: string }> {
    const payload = this.verifyToken(token);
    const item = await this.prisma.orderItem.findUnique({ where: { id: payload.i }, include: { order: true } });
    if (!item || item.kitType !== 'download' || item.lineType === 'bundle') throw new ApiException(HttpStatus.NOT_FOUND, 'invalid_link', 'This link is not valid');
    if (item.order.status === 'cancelled' || item.order.status === 'refunded') throw new ApiException(HttpStatus.FORBIDDEN, 'order_refunded', 'This order was refunded, so its files are no longer available.');
    const key = payload.f === 'pdf' ? item.printFileKey : item.pngFileKey;
    if (item.fileStatus !== 'ready' || !key) throw new ApiException(HttpStatus.CONFLICT, 'file_not_ready', 'Your file is still being prepared. Try again in a minute.');
    const limit = await this.limitFor(item);
    // Atomic: count only if under the limit (two tabs can't both take the last download).
    const updated = await this.prisma.$transaction(async (tx) => {
      const n = await tx.orderItem.updateMany({ where: { id: item.id, downloadCount: { lt: limit } }, data: { downloadCount: { increment: 1 } } });
      if (n.count === 0) return false;
      if (!item.firstDownloadedAt) await tx.orderItem.updateMany({ where: { id: item.id, firstDownloadedAt: null }, data: { firstDownloadedAt: new Date() } });
      await tx.downloadEvent.create({ data: { orderItemId: item.id, file: payload.f, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 400) ?? null } });
      return true;
    });
    if (!updated) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'download_limit_reached', `You've used all ${limit} downloads for this file. Contact support and we'll reset it after a quick check.`);
    }
    const { stream, contentType } = await this.storage.stream('print-files', key);
    const index = item.id.slice(-6);
    return { stream, contentType, fileName: `brush-and-blush-${item.order.number}-${index}.${payload.f}` };
  }
}
