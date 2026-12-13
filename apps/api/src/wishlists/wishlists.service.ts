import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { SharedWishlistDto, WishlistDto, WishlistShareResponse } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApiException } from '../common/api-exception';
import { CatalogService } from '../catalog/catalog.service';
import { publicDesignWhere } from '../catalog/visibility';

export const MAX_WISHLIST_ITEMS = 500;
/** 24 url-safe chars (144 bits). */
export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;
const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Not found');

/**
 * CAT-9: one wishlist per customer (created on first use) and a shareable read-only link for couples.
 *  - Only publicly visible catalog designs can be saved; custom designs and anything unpublished are refused with 404.
 *  - Reads re-apply the visibility rule, so a design retired after saving disappears (counted, never named).
 *  - Kids and couples designs come back as two separate lists (CAT-7).
 *  - Sharing creates a random token; revoking clears it; re-sharing issues a new one (old links die).
 */
@Injectable()
export class WishlistsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
  ) {}

  private async assertEnabled(): Promise<void> {
    if (!(await this.settings.get('WISHLISTS_ENABLED'))) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'wishlists_disabled', 'Wishlists are switched off right now');
  }

  private async getOrCreate(userId: string) {
    // QA M2-F05: a disabled account loses access at once, not when its 15-minute access token expires.
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { disabledAt: true } });
    if (!user || user.disabledAt) throw new ApiException(HttpStatus.UNAUTHORIZED, 'unauthenticated', 'Please sign in');
    const found = await this.prisma.wishlist.findFirst({ where: { userId, storefront: 'main' }, orderBy: { createdAt: 'asc' } });
    return found ?? this.prisma.wishlist.create({ data: { userId, storefront: 'main' } });
  }

  private async split(wishlistId: string) {
    const items = await this.prisma.wishlistItem.findMany({ where: { wishlistId }, orderBy: [{ addedAt: 'desc' }, { designId: 'asc' }], select: { designId: true } });
    const ids = items.map((i) => i.designId);
    const [couples, kids] = await Promise.all([this.catalog.summariesByIds(ids, 'couples'), this.catalog.summariesByIds(ids, 'kids')]);
    return { ids, couples, kids, unavailableCount: ids.length - couples.length - kids.length };
  }

  async get(userId: string): Promise<WishlistDto> {
    await this.assertEnabled();
    const w = await this.getOrCreate(userId);
    const s = await this.split(w.id);
    return {
      id: w.id,
      name: w.name,
      shareToken: w.shareToken,
      couples: s.couples,
      kids: s.kids,
      unavailableCount: s.unavailableCount,
      designIds: [...s.couples, ...s.kids].map((d) => d.id),
    };
  }

  async add(userId: string, designId: string): Promise<WishlistDto> {
    await this.assertEnabled();
    const design = await this.prisma.design.findFirst({ where: { ...publicDesignWhere(), id: designId }, select: { id: true } });
    if (!design) throw notFound();
    const w = await this.getOrCreate(userId);
    if ((await this.prisma.wishlistItem.count({ where: { wishlistId: w.id } })) >= MAX_WISHLIST_ITEMS) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'wishlist_full', `A wishlist holds up to ${MAX_WISHLIST_ITEMS} designs`);
    }
    await this.prisma.wishlistItem.upsert({ where: { wishlistId_designId: { wishlistId: w.id, designId } }, create: { wishlistId: w.id, designId }, update: {} });
    return this.get(userId);
  }

  async remove(userId: string, designId: string): Promise<WishlistDto> {
    await this.assertEnabled();
    const w = await this.getOrCreate(userId);
    await this.prisma.wishlistItem.deleteMany({ where: { wishlistId: w.id, designId } });
    return this.get(userId);
  }

  async share(userId: string, rotate = false): Promise<WishlistShareResponse> {
    await this.assertEnabled();
    const w = await this.getOrCreate(userId);
    let token = w.shareToken;
    if (!token || rotate) {
      token = randomBytes(18).toString('base64url');
      await this.prisma.wishlist.update({ where: { id: w.id }, data: { shareToken: token } });
    }
    return { shareToken: token, sharePath: `/wishlist/shared/${token}` };
  }

  async unshare(userId: string): Promise<void> {
    await this.assertEnabled();
    const w = await this.getOrCreate(userId);
    await this.prisma.wishlist.update({ where: { id: w.id }, data: { shareToken: null } });
  }

  async shared(token: string): Promise<SharedWishlistDto> {
    await this.assertEnabled();
    if (!SHARE_TOKEN_RE.test(token)) throw notFound();
    const w = await this.prisma.wishlist.findUnique({ where: { shareToken: token }, include: { user: { select: { name: true, disabledAt: true } } } });
    if (!w || w.storefront !== 'main' || w.user.disabledAt) throw notFound();
    const s = await this.split(w.id);
    const first = (w.user.name ?? '').trim().split(/\s+/)[0];
    return { name: w.name, ownerName: first ? first.slice(0, 40) : null, couples: s.couples, kids: s.kids };
  }
}
