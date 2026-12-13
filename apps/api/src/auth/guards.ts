import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTH_COOKIES, isStaffRole, type StaffRole } from '@bb/contracts';
import { ApiException } from '../common/api-exception';
import type { AuthedRequest } from './auth.types';
import { AUTHENTICATED_KEY, ROLES_KEY } from './decorators';
import { TokenService } from './token.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Global guard #1: if a valid access cookie is present, attach `req.auth`. Never rejects by itself,
 * so public routes stay public.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const raw = (req.cookies as Record<string, string> | undefined)?.[AUTH_COOKIES.access];
    if (raw) {
      const auth = this.tokens.verifyAccess(raw);
      if (auth) req.auth = auth;
    }
    return true;
  }
}

/**
 * Global guard #2: enforces `@Authenticated()` and `@Roles(...)` metadata (ADM-1, ADM-11).
 *
 * Staff routes trust nothing in the token beyond the user id: the user's role, disabled flag and TOTP
 * enrolment are re-read from the database on every staff request. Every staff role, the owner included,
 * needs a TOTP-verified session AND an enrolled TOTP secret; the owner only skips the role list.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const roles = this.reflector.getAllAndOverride<StaffRole[] | undefined>(ROLES_KEY, targets);
    const needsAuth = roles !== undefined || this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_KEY, targets);
    if (!needsAuth) return true;

    const { auth } = context.switchToHttp().getRequest<AuthedRequest>();
    if (!auth) throw new ApiException(HttpStatus.UNAUTHORIZED, 'unauthenticated', 'Please sign in');
    if (roles === undefined) return true;

    if (!isStaffRole(auth.role)) throw new ApiException(HttpStatus.FORBIDDEN, 'forbidden', 'Staff only');
    if (!auth.mfa) throw new ApiException(HttpStatus.FORBIDDEN, 'mfa_required', 'Two-factor verification is required');
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId }, select: { role: true, disabledAt: true, totpEnabledAt: true, totpSecretEnc: true } });
    if (!user || user.disabledAt) throw new ApiException(HttpStatus.UNAUTHORIZED, 'unauthenticated', 'Please sign in');
    // A token minted before a role change, or for an account without enrolled TOTP, never opens staff routes.
    if (user.role !== auth.role || !isStaffRole(user.role)) throw new ApiException(HttpStatus.FORBIDDEN, 'forbidden', 'Your role changed. Sign in again.');
    if (!user.totpEnabledAt || !user.totpSecretEnc) throw new ApiException(HttpStatus.FORBIDDEN, 'mfa_enrollment_required', 'Set up two-factor authentication first');
    if (auth.role !== 'owner' && roles.length > 0 && !roles.includes(auth.role)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'forbidden', 'Your role cannot use this area');
    }
    return true;
  }
}
