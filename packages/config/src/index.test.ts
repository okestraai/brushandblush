import { describe, expect, it } from 'vitest';
import { parseEnv } from './index';

describe('@bb/config env', () => {
  it('boots in development with defaults only', () => {
    const env = parseEnv({});
    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(4000);
    expect(env.COOKIE_SECURE).toBe(true);
  });

  it('refuses dev secrets in production', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('refuses the OAuth stub verifier in production', () => {
    const strong = 'x'.repeat(40);
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: strong + 'a',
        JWT_REFRESH_SECRET: strong + 'b',
        JWT_MFA_SECRET: strong + 'c',
        MFA_ENC_KEY: strong + 'd',
        STORAGE_SIGNING_SECRET: strong + 'e',
        OAUTH_STUB_VERIFIER: 'true',
      }),
    ).toThrow(/OAUTH_STUB_VERIFIER/);
  });

  it('parses booleans and lists', () => {
    const env = parseEnv({ GOOGLE_SIGNIN_ENABLED: 'true', CORS_ORIGINS: 'a, b' });
    expect(env.GOOGLE_SIGNIN_ENABLED).toBe(true);
    expect(env.CORS_ORIGINS).toEqual(['a', 'b']);
  });
});
