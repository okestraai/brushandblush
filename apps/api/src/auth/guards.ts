import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTH_COOKIES, isStaffRole, type StaffRole } from '@bb/contracts';
import { ApiException } from '../common/api-exception';
import type { AuthedRequest } from './auth.types';
import { AUTHENTICATED_KEY, ROLES_KEY } from './decorators';
import { TokenService } from './token.service';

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

/** Global guard #2: enforces `@Authenticated()` and `@Roles(...)` metadata (ADM-1, ADM-11). */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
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
    if (auth.role !== 'owner' && roles.length > 0 && !roles.includes(auth.role)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'forbidden', 'Your role cannot use this area');
    }
    return true;
  }
}
