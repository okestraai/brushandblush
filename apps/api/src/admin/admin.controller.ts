import { Controller, Get } from '@nestjs/common';
import { CurrentAuth, Roles } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';

/**
 * Minimal staff endpoints for M1. admin-pipeline-engineer adds the console API (M6) under /api/admin
 * using `@Roles(...)`: every route there requires a staff role AND a TOTP-verified session (ADM-11).
 */
@Controller('admin')
export class AdminController {
  @Get('whoami')
  @Roles()
  whoami(@CurrentAuth() auth: AuthContext): AuthContext {
    return auth;
  }

  /** Example of a role-scoped area (ADM-1): reviewers and content managers only (owner always passes). */
  @Get('review-queue/ping')
  @Roles('reviewer', 'content_manager')
  reviewQueuePing(): { ok: true } {
    return { ok: true };
  }
}
