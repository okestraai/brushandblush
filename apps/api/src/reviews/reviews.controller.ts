import { Body, Controller, Get, Header, Param, Post, Query, Req, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { z } from 'zod';
import {
  CreateReviewFields,
  REVIEW_LIMITS,
  ReviewDecisionRequest,
  ReviewStatus,
  type ReviewListResponse,
  type SubmitReviewResponse,
} from '@bb/contracts';
import { Authenticated, CurrentAuth, Roles } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { ReviewsService, type UploadedPhoto } from './reviews.service';

const PageQuery = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });
const ModerationQuery = PageQuery.extend({ status: ReviewStatus.default('pending') });

@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  /** Approved reviews only (CAT-10). Photo URLs are short-lived, so this is not CDN-cached. */
  @Get('catalog/designs/:slug/reviews')
  @Header('Cache-Control', 'private, max-age=60')
  list(@Param('slug') slug: string, @Query(new ZodPipe(PageQuery)) q: z.infer<typeof PageQuery>): Promise<ReviewListResponse> {
    return this.reviews.list(slug, q.page);
  }

  /** multipart/form-data: rating, title, body, photos[] (up to 4, 8 MB each). Always lands as `pending`. */
  @Post('catalog/designs/:slug/reviews')
  @Authenticated()
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(FilesInterceptor('photos', REVIEW_LIMITS.maxPhotos, { limits: { fileSize: REVIEW_LIMITS.maxPhotoBytes, files: REVIEW_LIMITS.maxPhotos, fields: 10 } }))
  submit(
    @Param('slug') slug: string,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(CreateReviewFields)) fields: CreateReviewFields,
    @UploadedFiles() files: UploadedPhoto[] | undefined,
  ): Promise<SubmitReviewResponse> {
    return this.reviews.submit(slug, auth, fields, files ?? []);
  }

  /** Review moderation queue (MOD queue `review`). The admin console can call these or ReviewsService directly. */
  @Get('reviews/moderation')
  @Roles('moderator', 'reviewer')
  @Header('Cache-Control', 'private, no-store')
  moderation(@Query(new ZodPipe(ModerationQuery)) q: z.infer<typeof ModerationQuery>, @CurrentAuth() auth: AuthContext) {
    return this.reviews.moderationList(auth, q.status, q.page);
  }

  @Post('reviews/:id/decision')
  @Roles('moderator', 'reviewer')
  @Header('Cache-Control', 'private, no-store')
  decide(@Param('id') id: string, @Body(new ZodPipe(ReviewDecisionRequest)) body: ReviewDecisionRequest, @CurrentAuth() auth: AuthContext, @Req() req: Request): Promise<SubmitReviewResponse> {
    return this.reviews.decide(id, body, auth, clientIp(req));
  }
}
