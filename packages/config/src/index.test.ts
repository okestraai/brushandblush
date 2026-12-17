import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED_OWNER_PASSWORD, parseEnv } from './index';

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

// QA review M1 (tasks/review-M1.md), moved from test/e2e/api/m1-review.qa.test.ts.
describe('M1-F01 production config guard (PAY-1, ADM-11, ORD-2, DIG-5, NFR-4)', () => {
  const strong = (k: string) => `${k}-prod-${'x'.repeat(40)}`;
  const PROD_OK: Record<string, string> = {
    NODE_ENV: 'production',
    JWT_ACCESS_SECRET: strong('a'),
    JWT_REFRESH_SECRET: strong('r'),
    JWT_MFA_SECRET: strong('m'),
    MFA_ENC_KEY: strong('e'),
    STORAGE_SIGNING_SECRET: strong('s'),
    FULFILMENT_WEBHOOK_SECRET: strong('f'),
    INTERNAL_JOB_SECRET: strong('i'),
    COOKIE_SECURE: 'true',
    OAUTH_STUB_VERIFIER: 'false',
    PUBLIC_URL: 'https://shop.example.com',
    ADMIN_URL: 'https://admin.example.com',
    API_PUBLIC_URL: 'https://shop.example.com',
    CORS_ORIGINS: 'https://shop.example.com,https://admin.example.com',
    TRUST_PROXY: '10.0.0.5',
    PAYMENT_DRIVER: 'stripe',
    STRIPE_SECRET_KEY: 'sk_live_placeholder',
    STRIPE_WEBHOOK_SECRET: 'whsec_placeholder',
    EMAIL_DRIVER: 'smtp',
    SMTP_HOST: 'smtp.example.com',
    STORAGE_DRIVER: 'azure',
    AZURE_STORAGE_CONNECTION_STRING:
      'DefaultEndpointsProtocol=https;AccountName=bbprod;AccountKey=' + Buffer.from('k'.repeat(64)).toString('base64') + ';EndpointSuffix=core.windows.net',
    SEED_OWNER_PASSWORD: 'a-long-unique-owner-password-2026',
    LLM_DRIVER: 'together',
    TOGETHER_API_KEY: 'together-key',
    // No partner exists yet: launch opts in to the mock explicitly (DECISIONS).
    ALLOW_MOCK_FULFILMENT: 'true',
  };
  // No real image generator driver exists yet, so production refuses to boot until admin-pipeline adds one.
  const parseProd = (override: Record<string, string>) => parseEnv({ ...PROD_OK, ...override });

  it('baseline: a properly configured production env parses, apart from the missing image-generator driver', () => {
    expect(() => parseProd({})).toThrow(/IMAGE_GENERATOR_DRIVER/);
    try {
      parseProd({});
    } catch (e) {
      // Exactly one problem: the image generator.
      expect(String(e).match(/^\s+- /gm)).toHaveLength(1);
    }
  });

  const mustRefuse: Array<[string, Record<string, string>, RegExp]> = [
    ['M1-F01a PAY-1 PAYMENT_DRIVER=mock (public webhook secret = forgeable paid orders)', { PAYMENT_DRIVER: 'mock' }, /PAYMENT_DRIVER/],
    ['M1-F01b ADM-11 SEED_OWNER_PASSWORD left at its dev default', { SEED_OWNER_PASSWORD: DEFAULT_SEED_OWNER_PASSWORD }, /SEED_OWNER_PASSWORD/],
    ['M1-F01c ORD-2 EMAIL_DRIVER=mock', { EMAIL_DRIVER: 'mock' }, /EMAIL_DRIVER/],
    ['M1-F01d DIG-5 STORAGE_DRIVER=local', { STORAGE_DRIVER: 'local' }, /STORAGE_DRIVER/],
    ['M1-F01e PUBLIC_URL on http/localhost', { PUBLIC_URL: 'http://localhost:5180' }, /PUBLIC_URL/],
    ['M1-F01e ADMIN_URL over plain http', { ADMIN_URL: 'http://admin.example.com' }, /ADMIN_URL/],
    ['M1-F01f CORS_ORIGINS containing localhost', { CORS_ORIGINS: 'http://localhost:5180' }, /CORS_ORIGINS/],
    ['M1-F01f CORS_ORIGINS wildcard', { CORS_ORIGINS: '*' }, /CORS_ORIGINS/],
    [
      'M1-F01g Azure connection string over http (Azurite account)',
      {
        AZURE_STORAGE_CONNECTION_STRING:
          'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://azurite:10000/devstoreaccount1;',
      },
      /AZURE_STORAGE_CONNECTION_STRING/,
    ],
    ['M1-F01g Azure https string with an http BlobEndpoint', { AZURE_STORAGE_CONNECTION_STRING: PROD_OK.AZURE_STORAGE_CONNECTION_STRING + ';BlobEndpoint=http://bbprod.blob.core.windows.net' }, /AZURE_STORAGE_CONNECTION_STRING/],
    ['M1-F01h PAY-1 PAYMENT_DRIVER=stripe without a webhook secret', { STRIPE_WEBHOOK_SECRET: '' }, /STRIPE_WEBHOOK_SECRET/],
    ['M1-F01 FULFILMENT_DRIVER=mock without ALLOW_MOCK_FULFILMENT', { ALLOW_MOCK_FULFILMENT: 'false' }, /FULFILMENT_DRIVER/],
    ['M1-F01 LLM_DRIVER=mock', { LLM_DRIVER: 'mock' }, /LLM_DRIVER/],
    ['M1-F06 NFR-6 TRUST_PROXY as a hop count trusts any client', { TRUST_PROXY: '1' }, /TRUST_PROXY/],
    ['M1-F06 NFR-6 TRUST_PROXY=true', { TRUST_PROXY: 'true' }, /TRUST_PROXY/],
  ];
  for (const [name, override, key] of mustRefuse) {
    it(name, () => {
      expect(() => parseProd(override)).toThrow(key);
    });
  }

  it('PAY-1 PAYMENT_DRIVER=none (pre-launch, no payment account) is allowed in production without Stripe keys', () => {
    expect(parseProd({ IMAGE_GENERATOR_DRIVER: 'together', PAYMENT_DRIVER: 'none', STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '' }).PAYMENT_DRIVER).toBe('none');
  });

  it('M1-F01 the image generator mock is refused in production', () => {
    expect(() => parseProd({})).toThrow(/IMAGE_GENERATOR_DRIVER: mock image generation/);
  });

  it('M1-F01 SEED-2 IMAGE_GENERATOR_DRIVER selects higgsfield, together or fallback; production needs the matching keys', () => {
    const hf = { HIGGSFIELD_KEY_ID: 'hf-id', HIGGSFIELD_KEY_SECRET: 'hf-secret' };
    expect(parseProd({ IMAGE_GENERATOR_DRIVER: 'fallback', ...hf }).IMAGE_GENERATOR_DRIVER).toBe('fallback');
    expect(parseProd({ IMAGE_GENERATOR_DRIVER: 'higgsfield', ...hf }).IMAGE_GENERATOR_DRIVER).toBe('higgsfield');
    expect(parseProd({ IMAGE_GENERATOR_DRIVER: 'together' }).IMAGE_GENERATOR_DRIVER).toBe('together');
    expect(() => parseProd({ IMAGE_GENERATOR_DRIVER: 'higgsfield' })).toThrow(/HIGGSFIELD_KEY_ID/);
    expect(() => parseProd({ IMAGE_GENERATOR_DRIVER: 'fallback', HIGGSFIELD_KEY_ID: 'hf-id' })).toThrow(/HIGGSFIELD_KEY_ID/);
    expect(() => parseProd({ IMAGE_GENERATOR_DRIVER: 'fallback', ...hf, TOGETHER_API_KEY: '' })).toThrow(/TOGETHER_API_KEY/);
    expect(() => parseProd({ IMAGE_GENERATOR_DRIVER: 'together', TOGETHER_API_KEY: '' })).toThrow(/TOGETHER_API_KEY/);
    expect(() => parseEnv({ IMAGE_GENERATOR_DRIVER: 'replicate' })).toThrow(/IMAGE_GENERATOR_DRIVER/);
  });

  it('development and test keep their mock defaults', () => {
    expect(() => parseEnv({ NODE_ENV: 'test' })).not.toThrow();
    expect(parseEnv({}).TRUST_PROXY).toEqual(['loopback']);
  });
});
