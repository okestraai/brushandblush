import { z } from 'zod';
import { UserRole } from './enums';

/**
 * Auth contract (ACC-1, ADM-11). Tokens never appear in response bodies: the API sets
 * `bb_at` (access, path /) and `bb_rt` (refresh, path /api/auth) as HTTP-only, Secure, SameSite=Lax
 * cookies. Clients send `credentials: 'include'`.
 */

export const AUTH_COOKIES = { access: 'bb_at', refresh: 'bb_rt' } as const;

export const Email = z.string().trim().toLowerCase().email().max(254);
export const Password = z.string().min(10, 'Use at least 10 characters').max(200);

export const SignUpRequest = z.object({
  email: Email,
  password: Password,
  name: z.string().trim().min(1).max(120).optional(),
});
export type SignUpRequest = z.infer<typeof SignUpRequest>;

export const SignInRequest = z.object({ email: Email, password: z.string().min(1).max(200) });
export type SignInRequest = z.infer<typeof SignInRequest>;

/**
 * M1-F09 (ACC-1): a same-site path, never something a browser could treat as another origin. Refuses `//host`,
 * `/\\host` (browsers normalise backslashes to slashes), percent-encoded slashes/backslashes, control characters
 * and anything that resolves to a different origin than the site.
 */
export function isSafeRedirectPath(value: string): boolean {
  if (!value.startsWith('/') || value.length > 500) return false;
  if (value.startsWith('//')) return false;
  if (/[\\\s]/.test(value)) return false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return false;
  }
  if (/%(2f|5c|09|0a|0d|00)/i.test(value)) return false;
  try {
    const base = 'https://site.invalid';
    return new URL(value, base).origin === base;
  } catch {
    return false;
  }
}
export const SafeRedirectPath = z.string().max(500).refine(isSafeRedirectPath, 'Must be a path on this site');

export const MagicLinkRequest = z.object({
  email: Email,
  /** Path on the storefront to land on after sign-in. Must be a same-site path (isSafeRedirectPath). */
  redirectTo: SafeRedirectPath.optional(),
});
export type MagicLinkRequest = z.infer<typeof MagicLinkRequest>;

export const MagicLinkVerifyRequest = z.object({ token: z.string().min(20).max(200) });
export type MagicLinkVerifyRequest = z.infer<typeof MagicLinkVerifyRequest>;

export const OAuthProvider = z.enum(['google', 'apple']);
export type OAuthProvider = z.infer<typeof OAuthProvider>;
export const OAuthSignInRequest = z.object({
  idToken: z.string().min(10).max(5000),
  /** Apple only sends the name on first sign-in, from the client. */
  name: z.string().trim().max(120).optional(),
});
export type OAuthSignInRequest = z.infer<typeof OAuthSignInRequest>;

export const TotpCode = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');
export const MfaVerifyRequest = z.object({ mfaToken: z.string().min(10), code: TotpCode });
export type MfaVerifyRequest = z.infer<typeof MfaVerifyRequest>;
export const MfaSetupRequest = z.object({ mfaToken: z.string().min(10) });
export type MfaSetupRequest = z.infer<typeof MfaSetupRequest>;

export const AuthUser = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  role: UserRole,
  emailVerified: z.boolean(),
  /** Staff only: true once this session has passed TOTP. */
  mfaVerified: z.boolean(),
});
export type AuthUser = z.infer<typeof AuthUser>;

/**
 * Every sign-in route returns one of these. Staff never get session cookies from the first factor;
 * they get a short-lived `mfaToken` to finish at /api/auth/mfa/verify (or enrol at /mfa/setup + /mfa/enable).
 */
export const AuthResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('signed_in'), user: AuthUser }),
  z.object({ status: z.literal('mfa_required'), mfaToken: z.string() }),
  z.object({ status: z.literal('mfa_enrollment_required'), mfaToken: z.string() }),
]);
export type AuthResult = z.infer<typeof AuthResult>;

export const TotpSetupResponse = z.object({ otpauthUrl: z.string(), secret: z.string() });
export type TotpSetupResponse = z.infer<typeof TotpSetupResponse>;

/** Auth error codes clients can switch on. */
export const AUTH_ERROR_CODES = [
  'invalid_credentials',
  'email_taken',
  'rate_limited',
  'invalid_token',
  'mfa_required',
  'mfa_invalid_code',
  'provider_disabled',
  'unauthenticated',
  'forbidden',
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export const AUTH_ROUTES = {
  signUp: '/api/auth/signup',
  signIn: '/api/auth/signin',
  magicLink: '/api/auth/magic-link',
  magicLinkVerify: '/api/auth/magic-link/verify',
  google: '/api/auth/google',
  apple: '/api/auth/apple',
  refresh: '/api/auth/refresh',
  signOut: '/api/auth/signout',
  me: '/api/auth/me',
  mfaVerify: '/api/auth/mfa/verify',
  mfaSetup: '/api/auth/mfa/setup',
  mfaEnable: '/api/auth/mfa/enable',
} as const;
