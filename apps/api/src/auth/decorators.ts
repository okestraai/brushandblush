import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { StaffRole } from '@bb/contracts';
import type { AuthContext, AuthedRequest } from './auth.types';

export const AUTHENTICATED_KEY = 'bb:authenticated';
export const ROLES_KEY = 'bb:roles';

/** Any signed-in user on this storefront. */
export const Authenticated = (): MethodDecorator & ClassDecorator => SetMetadata(AUTHENTICATED_KEY, true);

/**
 * Staff roles allowed on a route (ADM-1). The owner passes every role list but, like every staff role,
 * still needs an enrolled TOTP secret and a TOTP-verified session (ADM-11). Every staff route requires
 * that the session passed TOTP (ADM-11). `@Roles()` with no arguments = any staff role.
 */
export const Roles = (...roles: StaffRole[]): MethodDecorator & ClassDecorator => SetMetadata(ROLES_KEY, roles);

export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthContext | undefined => ctx.switchToHttp().getRequest<AuthedRequest>().auth,
);
