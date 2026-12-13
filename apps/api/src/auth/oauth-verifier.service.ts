import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { OAuthProvider } from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { ApiException } from '../common/api-exception';

export interface VerifiedIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

const ISSUERS: Record<OAuthProvider, { jwks: string; issuer: string[] }> = {
  google: { jwks: 'https://www.googleapis.com/oauth2/v3/certs', issuer: ['https://accounts.google.com', 'accounts.google.com'] },
  apple: { jwks: 'https://appleid.apple.com/auth/keys', issuer: ['https://appleid.apple.com'] },
};

/**
 * Verifies Google / Apple ID tokens against the providers' JWKS. With OAUTH_STUB_VERIFIER (dev/test only;
 * @bb/config rejects it in production) a token of the form `dev:<sub>:<email>` is accepted instead.
 */
@Injectable()
export class OAuthVerifierService {
  private readonly jwks = new Map<OAuthProvider, JWTVerifyGetKey>();

  constructor(@Inject(ENV) private readonly env: Env) {}

  isEnabled(provider: OAuthProvider): boolean {
    return provider === 'google' ? this.env.GOOGLE_SIGNIN_ENABLED : this.env.APPLE_SIGNIN_ENABLED;
  }

  async verify(provider: OAuthProvider, idToken: string): Promise<VerifiedIdentity> {
    const invalid = new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_token', `We couldn't verify your ${provider} sign-in`);
    if (this.env.OAUTH_STUB_VERIFIER && this.env.NODE_ENV !== 'production' && idToken.startsWith('dev:')) {
      const [, sub, email] = idToken.split(':');
      if (!sub || !email) throw invalid;
      return { sub, email: email.toLowerCase(), emailVerified: true, name: undefined };
    }
    const audience = provider === 'google' ? this.env.GOOGLE_CLIENT_ID : this.env.APPLE_CLIENT_ID;
    if (!audience) throw invalid;
    let keySet = this.jwks.get(provider);
    if (!keySet) {
      keySet = createRemoteJWKSet(new URL(ISSUERS[provider].jwks));
      this.jwks.set(provider, keySet);
    }
    try {
      const { payload } = await jwtVerify(idToken, keySet, { issuer: ISSUERS[provider].issuer, audience });
      const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
      if (!payload.sub || !email) throw invalid;
      const verified = payload.email_verified === true || payload.email_verified === 'true';
      return { sub: payload.sub, email, emailVerified: verified, name: typeof payload.name === 'string' ? payload.name : undefined };
    } catch {
      throw invalid;
    }
  }
}
