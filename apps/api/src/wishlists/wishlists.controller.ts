import { Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type { SharedWishlistDto, WishlistDto, WishlistShareResponse } from '@bb/contracts';
import { Authenticated, CurrentAuth } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { WishlistsService } from './wishlists.service';

const NO_STORE = 'private, no-store';

@Controller()
export class WishlistsController {
  constructor(private readonly wishlists: WishlistsService) {}

  @Get('wishlist')
  @Authenticated()
  @Header('Cache-Control', NO_STORE)
  get(@CurrentAuth() auth: AuthContext): Promise<WishlistDto> {
    return this.wishlists.get(auth.userId);
  }

  @Put('wishlist/items/:designId')
  @Authenticated()
  @Header('Cache-Control', NO_STORE)
  add(@CurrentAuth() auth: AuthContext, @Param('designId') designId: string): Promise<WishlistDto> {
    return this.wishlists.add(auth.userId, designId);
  }

  @Delete('wishlist/items/:designId')
  @Authenticated()
  @Header('Cache-Control', NO_STORE)
  remove(@CurrentAuth() auth: AuthContext, @Param('designId') designId: string): Promise<WishlistDto> {
    return this.wishlists.remove(auth.userId, designId);
  }

  /** CAT-9: create (or with `?rotate=1` replace) the shared link. */
  @Post('wishlist/share')
  @Authenticated()
  @HttpCode(200)
  @Header('Cache-Control', NO_STORE)
  share(@CurrentAuth() auth: AuthContext, @Query('rotate') rotate?: string): Promise<WishlistShareResponse> {
    return this.wishlists.share(auth.userId, rotate === '1' || rotate === 'true');
  }

  @Delete('wishlist/share')
  @Authenticated()
  @HttpCode(204)
  @Header('Cache-Control', NO_STORE)
  unshare(@CurrentAuth() auth: AuthContext): Promise<void> {
    return this.wishlists.unshare(auth.userId);
  }

  /** Public, read-only view of a shared wishlist. Never indexed. */
  @Get('wishlists/shared/:token')
  @Header('Cache-Control', NO_STORE)
  @Header('X-Robots-Tag', 'noindex, nofollow')
  shared(@Param('token') token: string): Promise<SharedWishlistDto> {
    return this.wishlists.shared(token);
  }
}
