import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { UploadCaseDecisionRequest, UploadQueueQuery, type UploadCaseDto, type UploadImageUrlDto, type UploadQueueDto } from '@bb/contracts';
import { ApiException } from '../common/api-exception';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { CurrentAuth, Roles } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { UploadModerationService } from './upload-moderation.service';

/**
 * ADM-8 upload moderation queue (MOD-13, MOD-14). `@Roles('moderator')` gives the TOTP + staff check (ADM-11);
 * the explicit role check below keeps the store owner out as well (QA G-36: photos are for the customer and
 * moderators only).
 */
@Controller('admin/moderation/uploads')
@Roles('moderator')
export class UploadModerationController {
  constructor(private readonly moderation: UploadModerationService) {}

  private moderator(auth: AuthContext, res: Response): string {
    res.setHeader('Cache-Control', 'no-store');
    if (auth.role !== 'moderator') throw new ApiException(HttpStatus.FORBIDDEN, 'forbidden', 'Only moderators can open customer photos.');
    return auth.userId;
  }

  @Get()
  async queue(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(UploadQueueQuery)) q: UploadQueueQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UploadQueueDto> {
    this.moderator(auth, res);
    return this.moderation.queue(q);
  }

  @Get(':caseId')
  async view(@CurrentAuth() auth: AuthContext, @Param('caseId') caseId: string, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<UploadCaseDto> {
    return this.moderation.view(this.moderator(auth, res), caseId, clientIp(req));
  }

  @Post(':caseId/image-url')
  @HttpCode(200)
  async image(@CurrentAuth() auth: AuthContext, @Param('caseId') caseId: string, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<UploadImageUrlDto> {
    return this.moderation.imageUrl(this.moderator(auth, res), caseId, clientIp(req));
  }

  @Post(':caseId/decision')
  @HttpCode(200)
  async decide(
    @CurrentAuth() auth: AuthContext,
    @Param('caseId') caseId: string,
    @Body(new ZodPipe(UploadCaseDecisionRequest)) body: UploadCaseDecisionRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UploadCaseDto> {
    return this.moderation.decide(this.moderator(auth, res), caseId, body, clientIp(req));
  }
}
