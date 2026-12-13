/**
 * QA review M1 (tasks/review-M1.md) fixes that need no HTTP stack. Moved from test/e2e/api/m1-review.qa.test.ts.
 */
import { PrismaClient } from '@prisma/client';
import { DEFAULT_SEED_OWNER_PASSWORD, loadEnv } from '@bb/config';
import { MagicLinkRequest, canReadDesign, isSafeRedirectPath } from '@bb/contracts';
import { SettingsService } from '../src/settings/settings.service';
import { AzureStorageService } from '../src/providers/storage/azure-storage.service';
import { LocalStorageService } from '../src/providers/storage/local-storage.service';
import { MAX_SIGNED_URL_TTL_SECONDS } from '../src/providers/storage/storage-service';
import { MockPaymentProvider } from '../src/providers/payment/payment-provider';
import { assertSeedOwnerPasswordAllowed, runSeed } from '../../../prisma/seed';

const PROD_AZURE = 'DefaultEndpointsProtocol=https;AccountName=bbprod;AccountKey=' + Buffer.from('k'.repeat(64)).toString('base64') + ';EndpointSuffix=core.windows.net';
const AZURITE = 'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://azurite:10000/devstoreaccount1;';

describe('M1-F01b ADM-11 the seed never creates a production owner with the default password', () => {
  it('refuses the dev default in production, allows it in dev/test', () => {
    expect(() => assertSeedOwnerPasswordAllowed({ NODE_ENV: 'production', SEED_OWNER_PASSWORD: DEFAULT_SEED_OWNER_PASSWORD })).toThrow(/Refusing to seed/);
    expect(() => assertSeedOwnerPasswordAllowed({ NODE_ENV: 'production', SEED_OWNER_PASSWORD: 'a-long-unique-owner-password' })).not.toThrow();
    expect(() => assertSeedOwnerPasswordAllowed({ NODE_ENV: 'test', SEED_OWNER_PASSWORD: DEFAULT_SEED_OWNER_PASSWORD })).not.toThrow();
  });

  it('runSeed refuses before writing the owner when handed a production env with the default password', async () => {
    const prisma = new PrismaClient();
    try {
      const env = { ...loadEnv(), NODE_ENV: 'production' as const, SEED_OWNER_EMAIL: `never-${Date.now()}@example.test`, SEED_OWNER_PASSWORD: DEFAULT_SEED_OWNER_PASSWORD };
      await expect(runSeed(prisma, env, { writeAssets: false })).rejects.toThrow(/Refusing to seed/);
      expect(await prisma.user.findUnique({ where: { email: env.SEED_OWNER_EMAIL } })).toBeNull();
    } finally {
      await prisma.$disconnect();
    }
  });
});

describe('M1-F07 MOD-8 MOD-9 custom outlines switch is enforced on read, not only on write', () => {
  const rowsSayOn = { appSetting: { findMany: async () => [{ storefront: 'main', key: 'CUSTOM_OUTLINES_ENABLED', value: true }] } };

  it('a stored CUSTOM_OUTLINES_ENABLED=true reads as false in production while the safety vendors are mocks', async () => {
    const env = { NODE_ENV: 'production', CONTENT_CLASSIFIER_DRIVER: 'mock', HASH_MATCHER_DRIVER: 'mock' };
    const svc = new SettingsService(rowsSayOn as never, {} as never, env as never);
    expect(await svc.get('CUSTOM_OUTLINES_ENABLED')).toBe(false);
    expect(await svc.customOutlinesAvailable()).toBe(false);
    expect((await svc.list()).find((s) => s.key === 'CUSTOM_OUTLINES_ENABLED')?.value).toBe(false);
  });

  it('outside production the stored value is returned', async () => {
    const env = { NODE_ENV: 'test', CONTENT_CLASSIFIER_DRIVER: 'mock', HASH_MATCHER_DRIVER: 'mock' };
    const svc = new SettingsService(rowsSayOn as never, {} as never, env as never);
    expect(await svc.get('CUSTOM_OUTLINES_ENABLED')).toBe(true);
  });
});

describe('M1-F08 DIG-5 storage SAS scope', () => {
  const svc = new AzureStorageService(PROD_AZURE);

  it('baseline: SAS is blob-scoped and read-only (sr=b, sp=r)', async () => {
    const url = new URL(await svc.signedUrl('previews', 'designs/abc/preview.webp', { ttlSeconds: 600 }));
    expect(url.searchParams.get('sr')).toBe('b');
    expect(url.searchParams.get('sp')).toBe('r');
  });

  it('M1-F08a SAS is HTTPS-only (spr=https) on an https endpoint', async () => {
    const url = new URL(await svc.signedUrl('previews', 'designs/abc/preview.webp', { ttlSeconds: 600 }));
    expect(url.searchParams.get('spr')).toBe('https');
  });

  it('M1-F08a the plain-http dev endpoint (Azurite) still works', async () => {
    const dev = new AzureStorageService(AZURITE);
    const url = new URL(await dev.signedUrl('previews', 'designs/abc/preview.webp', { ttlSeconds: 600 }));
    expect(url.searchParams.get('spr')).toBe('https,http');
  });

  it('M1-F08b the storage layer refuses a TTL longer than any registered setting allows (168 h)', async () => {
    await expect(svc.signedUrl('masters', 'designs/abc/master.svg', { ttlSeconds: 365 * 86_400 })).rejects.toThrow();
    await expect(svc.signedUrl('masters', 'designs/abc/master.svg', { ttlSeconds: 0 })).rejects.toThrow();
    await expect(svc.signedUrl('masters', 'designs/abc/master.svg', { ttlSeconds: MAX_SIGNED_URL_TTL_SECONDS })).resolves.toContain('sig=');
    const local = new LocalStorageService('.data/test-storage', 'x'.repeat(40), 'http://127.0.0.1:4999');
    await expect(local.signedUrl('masters', 'designs/abc/master.svg', { ttlSeconds: MAX_SIGNED_URL_TTL_SECONDS + 1 })).rejects.toThrow();
  });
});

describe('M1-F12 PAY-1 the payment provider refuses non-integer, zero or negative cents', () => {
  const base = { reference: 'r', shippingCents: 0, taxCents: 0, discountCents: 0, successUrl: 'https://x/s', cancelUrl: 'https://x/c' };
  const line = (unitAmountCents: number, quantity = 1) => [{ name: 'a', rating: 'general' as const, unitAmountCents, quantity }];

  it('rejects bad line amounts and quantities', async () => {
    const p = new MockPaymentProvider();
    let n = 0;
    const key = () => `m1f12-${Date.now()}-${++n}`;
    await expect(p.createCheckout({ ...base, idempotencyKey: key(), lines: line(19.99) })).rejects.toThrow(/amount/i);
    await expect(p.createCheckout({ ...base, idempotencyKey: key(), lines: line(-500) })).rejects.toThrow(/amount/i);
    await expect(p.createCheckout({ ...base, idempotencyKey: key(), lines: line(0) })).rejects.toThrow(/amount/i);
    await expect(p.createCheckout({ ...base, idempotencyKey: key(), lines: line(500, 0) })).rejects.toThrow(/amount/i);
    await expect(p.createCheckout({ ...base, idempotencyKey: key(), lines: line(500, 1.5) })).rejects.toThrow(/amount/i);
    await expect(p.createCheckout({ ...base, idempotencyKey: key(), lines: [] })).rejects.toThrow(/amount/i);
    await expect(p.createCheckout({ ...base, shippingCents: 6.95, idempotencyKey: key(), lines: line(500) })).rejects.toThrow(/amount/i);
    await expect(p.createCheckout({ ...base, discountCents: -1, idempotencyKey: key(), lines: line(500) })).rejects.toThrow(/amount/i);
    await expect(p.refund('pay_1', 0, key())).rejects.toThrow(/amount/i);
    await expect(p.createCheckout({ ...base, idempotencyKey: key(), lines: line(500, 2) })).resolves.toMatchObject({ amountCents: 1000 });
  });
});

describe('M1-F09 ACC-1 magic-link redirectTo is a same-site path only', () => {
  it('rejects backslash and encoded tricks that browsers treat as protocol-relative', () => {
    for (const bad of ['/\\evil.example', '/\\/evil.example', '/%5Cevil.example', '/%2F%2Fevil.example', '//evil.example', 'https://evil.example', '/\tevil', ' /x']) {
      expect(MagicLinkRequest.safeParse({ email: 'a@example.test', redirectTo: bad }).success, bad).toBe(false);
    }
  });

  it('accepts ordinary paths', () => {
    for (const good of ['/', '/account/orders', '/designs/sunset-picnic?size=8x10#reviews']) {
      expect(isSafeRedirectPath(good), good).toBe(true);
      expect(MagicLinkRequest.safeParse({ email: 'a@example.test', redirectTo: good }).success, good).toBe(true);
    }
  });
});

describe('M1-F10 CAT-1 MOD-3 canReadDesign covers status, publish time and retirement', () => {
  const catalog = { isCustom: false, ownerUserId: null, storefront: 'main', rating: 'general' as const };

  it('refuses unpublished and retired catalog designs to shoppers', () => {
    for (const status of ['draft', 'in_review', 'approved', 'retired']) {
      expect(canReadDesign({ ...catalog, status }, null), status).toBe(false);
      expect(canReadDesign({ ...catalog, status }, { userId: 'u1', role: 'customer' }), status).toBe(false);
    }
  });

  it('refuses scheduled (future published_at / scheduled_at) and retired_at-stamped designs', () => {
    const future = new Date(Date.now() + 86_400_000);
    expect(canReadDesign({ ...catalog, status: 'published', publishedAt: future }, null)).toBe(false);
    expect(canReadDesign({ ...catalog, status: 'published', scheduledAt: future }, null)).toBe(false);
    expect(canReadDesign({ ...catalog, status: 'published', retiredAt: new Date() }, null)).toBe(false);
  });

  it('allows a live published design', () => {
    expect(canReadDesign({ ...catalog, status: 'published', publishedAt: new Date(Date.now() - 1000) }, null)).toBe(true);
  });

  it('custom designs: owner (not retired) and moderators only', () => {
    const custom = { isCustom: true, ownerUserId: 'u1', status: 'approved' };
    expect(canReadDesign(custom, { userId: 'u1', role: 'customer' })).toBe(true);
    expect(canReadDesign({ ...custom, status: 'retired' }, { userId: 'u1', role: 'customer' })).toBe(false);
    expect(canReadDesign(custom, { userId: 'm1', role: 'moderator' })).toBe(true);
    expect(canReadDesign(custom, { userId: 'o1', role: 'owner' })).toBe(false);
    expect(canReadDesign(custom, null)).toBe(false);
  });
});
