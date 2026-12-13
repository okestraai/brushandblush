import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { canReadDesign, CATALOG_ROUTES, type AssetKind, type SignedAssetUrl, type StorageContainer } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApiException } from '../common/api-exception';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';
import type { AuthContext } from '../auth/auth.types';
import { publicDesignWhere } from '../catalog/visibility';
import { AuditService } from '../audit/audit.service';
import { PREVIEW_MAX_EDGE_PX, watermarkSvgToPng } from './watermark';

/** Asset kinds anyone may see for a published catalog design, always as the watermarked low-res preview (CAT-5). */
export const PUBLIC_ASSET_KINDS: readonly AssetKind[] = ['preview', 'coloured_example'];
/** Containers whose objects are never public; only this service signs URLs for them. */
export const PRIVATE_CONTAINERS: readonly StorageContainer[] = ['masters', 'uploads', 'print-files'];

const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Not found');

export interface PreviewBody {
  body: Buffer;
  contentType: string;
}

/**
 * AssetModule (M2). The only code that reads private containers or issues signed URLs for them.
 *
 *  - Public previews: `/api/assets/previews/:assetId`, stable and CDN-cacheable, served only while the design is
 *    publicly visible, only for `preview` / `coloured_example` assets in the `previews` container. SVG is
 *    watermarked + downsized on the fly; raster previews must already be watermarked and <= 1200 px (refused otherwise).
 *  - Private assets (masters, custom outlines, review photos, print files): short-lived signed URLs
 *    (SIGNED_PREVIEW_TTL_SECONDS) after the caller's check. Custom designs follow `canReadDesign` (CUS-7).
 */
@Injectable()
export class AssetService {
  private readonly log = new Logger(AssetService.name);
  private readonly cache = new Map<string, { at: number; value: PreviewBody }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {}

  /** Relative public URL for a preview asset; the SPA and API share an origin through the /api proxy. */
  publicPreviewPath(assetId: string): string {
    return CATALOG_ROUTES.previewAsset(assetId);
  }

  async renderPublicPreview(assetId: string): Promise<PreviewBody> {
    if (!/^[a-z0-9]{8,40}$/i.test(assetId)) throw notFound();
    const asset = await this.prisma.designAsset.findFirst({
      where: { id: assetId, kind: { in: [...PUBLIC_ASSET_KINDS] }, container: 'previews', design: publicDesignWhere() },
    });
    if (!asset) throw notFound();

    const hit = this.cache.get(asset.id);
    if (hit && Date.now() - hit.at < 300_000) return hit.value;

    let source: Buffer;
    try {
      source = await this.storage.get('previews', asset.storageKey);
    } catch {
      throw notFound();
    }
    let value: PreviewBody;
    if (asset.contentType === 'image/svg+xml') {
      // Never serve vector to shoppers (QA M2-F02): render to a watermarked PNG, long edge <= 1200 px.
      try {
        value = { body: watermarkSvgToPng(source.toString('utf8')).png, contentType: 'image/png' };
      } catch (e) {
        this.log.warn(`could not render preview ${asset.id}: ${String(e)}`);
        throw notFound();
      }
    } else if (['image/png', 'image/jpeg', 'image/webp'].includes(asset.contentType)) {
      const edge = Math.max(asset.widthPx ?? 0, asset.heightPx ?? 0);
      if (!edge || edge > PREVIEW_MAX_EDGE_PX) {
        // CAT-5: never serve something printable as a "preview". The pipeline must store a low-res derivative.
        this.log.warn(`refusing preview asset ${asset.id}: ${edge || 'unknown'} px exceeds ${PREVIEW_MAX_EDGE_PX}`);
        throw notFound();
      }
      value = { body: source, contentType: asset.contentType };
    } else {
      throw notFound();
    }
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(asset.id, { at: Date.now(), value });
    return value;
  }

  /** Drop cached renders (call after a rating change / retire so nothing stale is served from memory). */
  purge(assetId?: string): void {
    if (assetId) this.cache.delete(assetId);
    else this.cache.clear();
  }

  private async ttl(): Promise<number> {
    return this.settings.get('SIGNED_PREVIEW_TTL_SECONDS');
  }

  /**
   * Low-level signer for private objects. Callers MUST have done their own entitlement check first
   * (e.g. commerce downloads after DIG-5 limits, reviews after approval). Exported for other lanes.
   */
  async signPrivate(container: StorageContainer, key: string, opts: { ttlSeconds?: number; downloadName?: string } = {}): Promise<SignedAssetUrl> {
    const ttlSeconds = opts.ttlSeconds ?? (await this.ttl());
    const url = await this.storage.signedUrl(container, key, { ttlSeconds, downloadName: opts.downloadName });
    return { url, expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString() };
  }

  /**
   * URL for one asset of a design, deciding visibility here:
   *  - catalog design, publicly visible, public kind -> the public watermarked preview path;
   *  - custom design -> owner may see its `preview` / `coloured_example`; moderators and the store owner (TOTP-verified)
   *    may see any non-print kind. Everything else is the same 404 (no hint whether the design exists).
   */
  async designAssetUrl(designId: string, kind: AssetKind, viewer: AuthContext | undefined): Promise<SignedAssetUrl> {
    const design = await this.prisma.design.findUnique({
      where: { id: designId },
      select: { id: true, isCustom: true, ownerUserId: true, status: true, storefront: true, rating: true, collectionId: true, categoryId: true },
    });
    if (!design) throw notFound();

    if (!design.isCustom) {
      if (!PUBLIC_ASSET_KINDS.includes(kind)) throw notFound();
      const asset = await this.prisma.designAsset.findFirst({
        where: { designId, kind, container: 'previews', design: publicDesignWhere() },
        orderBy: { createdAt: 'asc' },
      });
      if (!asset) throw notFound();
      return { url: this.publicPreviewPath(asset.id), expiresAt: new Date(Date.now() + 3600_000).toISOString() };
    }

    // CUS-7 / MOD-14 (QA M2-F04): the design's own customer may see its watermarked preview kinds; trained moderators
    // (TOTP-verified session) may see any non-print kind, and every staff view is audited. The store-owner role gets
    // no special access to customers' photos. canReadDesign (contracts) is applied first so its rules (e.g. status,
    // M1-F10) still hold; this narrows it further.
    if (!viewer || kind === 'print_file') throw notFound();
    const isOwner = viewer.userId === design.ownerUserId;
    const isModerator = viewer.role === 'moderator' && viewer.mfa;
    const effective = { userId: viewer.userId, role: isModerator ? ('moderator' as const) : ('customer' as const) };
    if (!canReadDesign(design, effective)) throw notFound();
    if (!(isModerator || (isOwner && PUBLIC_ASSET_KINDS.includes(kind)))) throw notFound();

    const asset = await this.prisma.designAsset.findFirst({ where: { designId, kind }, orderBy: { createdAt: 'asc' } });
    if (!asset) throw notFound();
    if (isModerator && !isOwner) {
      await this.audit.record({ actorId: viewer.userId, action: 'custom_design.asset_view', subjectType: 'design', subjectId: designId, after: { kind, assetId: asset.id } });
    }
    return this.signPrivate(asset.container as StorageContainer, asset.storageKey);
  }
}
