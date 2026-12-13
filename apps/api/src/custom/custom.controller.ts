import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  CUSTOM_MAX_BYTES,
  CropCheckRequest,
  PickVariantRequest,
  RenameCustomDesignRequest,
  StartConversionRequest,
  type CropCheckResponse,
  type CustomConfigDto,
  type CustomDesignDto,
  type CustomUploadDto,
  type DesignDetail,
  type MyCustomDto,
  type PickVariantResponse,
} from '@bb/contracts';
import type { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { Authenticated, CurrentAuth } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { CustomService, type UploadedPhoto } from './custom.service';

/**
 * Custom outlines, customer side (CUS-1..CUS-8). Routes match CUSTOM_ROUTES in @bb/contracts.
 * Everything is owner-only: a different account gets the same 404 as a missing id (QA G-36). Responses are
 * `no-store` because they carry short-lived signed links to private images.
 */
@Controller('custom')
export class CustomController {
  constructor(private readonly custom: CustomService) {}

  private async gate(auth: AuthContext, res: Response): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    await this.custom.assertEnabled();
    await this.custom.assertActive(auth.userId);
  }

  @Get('config')
  async config(): Promise<CustomConfigDto> {
    return this.custom.config();
  }

  @Post('uploads')
  @HttpCode(201)
  @Authenticated()
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: CUSTOM_MAX_BYTES, files: 1, fields: 10 } }))
  async upload(
    @CurrentAuth() auth: AuthContext,
    @UploadedFile() file: UploadedPhoto | undefined,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CustomUploadDto> {
    await this.gate(auth, res);
    return this.custom.intake({ userId: auth.userId, ip: clientIp(req) }, file, body?.consent, body?.consentVersion);
  }

  @Get('uploads/:id')
  @Authenticated()
  async get(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<CustomUploadDto> {
    await this.gate(auth, res);
    return this.custom.getUpload(auth.userId, id);
  }

  @Delete('uploads/:id')
  @Authenticated()
  async deletePhoto(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<CustomUploadDto> {
    res.setHeader('Cache-Control', 'no-store');
    // Deleting your own photo works even with the feature switched off (ACC-4); only the session check applies.
    await this.custom.assertActive(auth.userId);
    return this.custom.deletePhoto(auth.userId, id);
  }

  @Post('uploads/:id/crop-check')
  @HttpCode(200)
  @Authenticated()
  async cropCheck(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(CropCheckRequest)) body: CropCheckRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CropCheckResponse> {
    await this.gate(auth, res);
    return this.custom.cropCheck(auth.userId, id, body.rect, body.orientation);
  }

  @Post('uploads/:id/conversions')
  @HttpCode(202)
  @Authenticated()
  async convert(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(StartConversionRequest)) body: StartConversionRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CustomUploadDto> {
    await this.gate(auth, res);
    return this.custom.startConversion(auth.userId, id, body);
  }

  @Post('uploads/:id/conversions/:jobId/retry')
  @HttpCode(202)
  @Authenticated()
  async retry(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Param('jobId') jobId: string, @Res({ passthrough: true }) res: Response): Promise<CustomUploadDto> {
    await this.gate(auth, res);
    return this.custom.retry(auth.userId, id, jobId);
  }

  @Post('uploads/:id/pick')
  @HttpCode(201)
  @Authenticated()
  async pick(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(PickVariantRequest)) body: PickVariantRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PickVariantResponse> {
    await this.gate(auth, res);
    return this.custom.pick(auth.userId, id, body.jobId, body.variant);
  }

  // Private designs stay reachable with the switch off: customers keep what they made and can still order it.

  @Get('mine')
  @Authenticated()
  async mine(@CurrentAuth() auth: AuthContext, @Res({ passthrough: true }) res: Response): Promise<MyCustomDto> {
    res.setHeader('Cache-Control', 'no-store');
    await this.custom.assertActive(auth.userId);
    return this.custom.mine(auth.userId);
  }

  @Get('designs/:id')
  @Authenticated()
  async design(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<CustomDesignDto> {
    res.setHeader('Cache-Control', 'no-store');
    await this.custom.assertActive(auth.userId);
    return this.custom.getDesign(auth.userId, id);
  }

  @Get('designs/:id/detail')
  @Authenticated()
  async detail(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<DesignDetail> {
    res.setHeader('Cache-Control', 'no-store');
    await this.custom.assertActive(auth.userId);
    return this.custom.getDesignDetail(auth.userId, id);
  }

  @Patch('designs/:id')
  @Authenticated()
  async rename(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(RenameCustomDesignRequest)) body: z.infer<typeof RenameCustomDesignRequest>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CustomDesignDto> {
    res.setHeader('Cache-Control', 'no-store');
    await this.custom.assertActive(auth.userId);
    return this.custom.renameDesign(auth.userId, id, body.title);
  }
}
