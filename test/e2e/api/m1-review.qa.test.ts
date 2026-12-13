/**
 * QA review of Milestone 1 (tasks/review-M1.md). Each `it` names its finding ID (M1-Fnn).
 * These tests are EXPECTED TO FAIL until the owning lane fixes the finding; a passing test here
 * means the finding is fixed (move the test into the owner's suite, then QA deletes it here).
 *
 * Run: node scripts/bin.cjs vitest run --config test/e2e/vitest.qa.config.ts
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { AUTH_COOKIES, MagicLinkRequest, canReadDesign } from '@bb/contracts';
import { parseEnv } from '@bb/config';
import { createTestApp, cookieHeader, parseSetCookies, uniqueEmail, uniqueIp, type TestApp } from '../../../apps/api/test/helpers';
import { SettingsService } from '../../../apps/api/src/settings/settings.service';
import { AzureStorageService } from '../../../apps/api/src/providers/storage/azure-storage.service';
import { MockPaymentProvider } from '../../../apps/api/src/providers/payment/payment-provider';

const { access: AT } = AUTH_COOKIES;
const totpAt = (secret: string, stepsAhead = 0) => authenticator.clone({ epoch: Date.now() + stepsAhead * 30_000 }).generate(secret);

// A production config that should be accepted. Each M1-F01 case breaks exactly one key.
const strong = (k: string) => `${k}-prod-${'x'.repeat(40)}`;
const PROD_OK: Record<string, string> = {
  NODE_ENV: 'production',
  JWT_ACCESS_SECRET: strong('a'),
  JWT_REFRESH_SECRET: strong('r'),
  JWT_MFA_SECRET: strong('m'),
  MFA_ENC_KEY: strong('e'),
  STORAGE_SIGNING_SECRET: strong('s'),
  COOKIE_SECURE: 'true',
  OAUTH_STUB_VERIFIER: 'false',
  PUBLIC_URL: 'https://shop.example.com',
  ADMIN_URL: 'https://admin.example.com',
  API_PUBLIC_URL: 'https://shop.example.com',
  CORS_ORIGINS: 'https://shop.example.com,https://admin.example.com',
  PAYMENT_DRIVER: 'stripe',
  STRIPE_SECRET_KEY: 'sk_live_placeholder',
  STRIPE_WEBHOOK_SECRET: 'whsec_placeholder',
  EMAIL_DRIVER: 'smtp',
  SMTP_HOST: 'smtp.example.com',
  STORAGE_DRIVER: 'azure',
  AZURE_STORAGE_CONNECTION_STRING: 'DefaultEndpointsProtocol=https;AccountName=bbprod;AccountKey=' + Buffer.from('k'.repeat(64)).toString('base64') + ';EndpointSuffix=core.windows.net',
  SEED_OWNER_PASSWORD: 'a-long-unique-owner-password-2026',
};

describe('M1 review: config production guards (qa)', () => {
  it('baseline: a properly configured production env parses', () => {
    expect(() => parseEnv(PROD_OK)).not.toThrow();
  });

  const mustRefuse: Array<[string, Record<string, string>]> = [
    ['M1-F01a PAY-1 PAYMENT_DRIVER=mock (public webhook secret = forgeable paid orders)', { PAYMENT_DRIVER: 'mock' }],
    ['M1-F01b ADM-11 SEED_OWNER_PASSWORD left at its dev default (owner takeover via TOTP enrolment)', { SEED_OWNER_PASSWORD: 'change-me-owner-password' }],
    ['M1-F01c ORD-2 EMAIL_DRIVER=mock (order/auth emails silently written to disk)', { EMAIL_DRIVER: 'mock' }],
    ['M1-F01d DIG-5 STORAGE_DRIVER=local in production', { STORAGE_DRIVER: 'local' }],
    ['M1-F01e PUBLIC_URL on http/localhost (magic links point at localhost)', { PUBLIC_URL: 'http://localhost:5180' }],
    ['M1-F01f CORS_ORIGINS containing localhost', { CORS_ORIGINS: 'http://localhost:5180' }],
    ['M1-F01g Azure connection string over http (Azurite account in production)', { AZURE_STORAGE_CONNECTION_STRING: 'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://azurite:10000/devstoreaccount1;' }],
    ['M1-F01h PAY-1 PAYMENT_DRIVER=stripe without a webhook secret', { STRIPE_WEBHOOK_SECRET: '' }],
  ];
  for (const [name, override] of mustRefuse) {
    it(name, () => {
      expect(() => parseEnv({ ...PROD_OK, ...override })).toThrow();
    });
  }
});

describe('M1 review: custom outlines switch is enforced on read, not only on write (qa)', () => {
  it('M1-F07 MOD-8 MOD-9 a stored CUSTOM_OUTLINES_ENABLED=true reads as false in production while the safety vendors are mocks', async () => {
    const prisma = { appSetting: { findMany: async () => [{ storefront: 'main', key: 'CUSTOM_OUTLINES_ENABLED', value: true }] } };
    const env = { NODE_ENV: 'production', CONTENT_CLASSIFIER_DRIVER: 'mock', HASH_MATCHER_DRIVER: 'mock' };
    const svc = new SettingsService(prisma as never, {} as never, env as never);
    expect(await svc.get('CUSTOM_OUTLINES_ENABLED')).toBe(false);
  });
});

describe('M1 review: storage SAS scope (qa)', () => {
  const svc = new AzureStorageService(PROD_OK.AZURE_STORAGE_CONNECTION_STRING);

  it('baseline: SAS is blob-scoped and read-only (sr=b, sp=r)', async () => {
    const url = new URL(await svc.signedUrl('previews', 'designs/abc/preview.webp', { ttlSeconds: 600 }));
    expect(url.searchParams.get('sr')).toBe('b');
    expect(url.searchParams.get('sp')).toBe('r');
  });

  it('M1-F08a AGE-2 DIG-5 SAS is HTTPS-only (spr=https)', async () => {
    const url = new URL(await svc.signedUrl('previews', 'designs/abc/preview.webp', { ttlSeconds: 600 }));
    expect(url.searchParams.get('spr')).toBe('https');
  });

  it('M1-F08b DIG-5 the storage layer refuses a TTL longer than any registered setting allows (168 h)', async () => {
    await expect(svc.signedUrl('masters', 'designs/abc/master.svg', { ttlSeconds: 365 * 86_400 })).rejects.toThrow();
  });
});

describe('M1 review: money and PAY-3 provider guard (qa)', () => {
  it('M1-F12 PAY-1 the payment provider refuses non-integer or negative cents', async () => {
    const p = new MockPaymentProvider();
    const base = { reference: 'r', shippingCents: 0, taxCents: 0, discountCents: 0, successUrl: 'https://x/s', cancelUrl: 'https://x/c' };
    await expect(p.createCheckout({ ...base, idempotencyKey: `k1-${Date.now()}`, lines: [{ name: 'a', rating: 'general', unitAmountCents: 19.99, quantity: 1 }] })).rejects.toThrow();
    await expect(p.createCheckout({ ...base, idempotencyKey: `k2-${Date.now()}`, lines: [{ name: 'a', rating: 'general', unitAmountCents: -500, quantity: 1 }] })).rejects.toThrow();
    await expect(p.createCheckout({ ...base, idempotencyKey: `k3-${Date.now()}`, lines: [{ name: 'a', rating: 'general', unitAmountCents: 500, quantity: 0 }] })).rejects.toThrow();
  });
});

describe('M1 review: contracts (qa)', () => {
  it('M1-F09 ACC-1 magic-link redirectTo rejects backslash tricks that browsers treat as protocol-relative', () => {
    for (const bad of ['/\\evil.example', '/\\/evil.example', '/%5Cevil.example']) {
      expect(MagicLinkRequest.safeParse({ email: 'a@example.test', redirectTo: bad }).success, bad).toBe(false);
    }
  });

  it('M1-F10 CAT-1 MOD-3 the read rule refuses unpublished and retired catalog designs to shoppers', () => {
    for (const status of ['draft', 'in_review', 'retired']) {
      expect(canReadDesign({ isCustom: false, ownerUserId: null, status } as never, null), status).toBe(false);
    }
  });
});

describe('M1 review: auth, sessions and data lifecycle against the real HTTP stack (qa)', () => {
  let t: TestApp;
  const prisma = new PrismaClient();
  const createdUsers: string[] = [];

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    // Best effort: rows that block deletion (the findings) are left for inspection.
    for (const id of createdUsers) await prisma.user.delete({ where: { id } }).catch(() => undefined);
    await prisma.$disconnect();
    await t.close();
  });

  async function staffSession(role: 'owner' | 'support' = 'owner') {
    const email = uniqueEmail(`qa-${role}`);
    const password = 'staff password 123';
    const user = await t.prisma.user.create({ data: { email, role, passwordHash: await bcrypt.hash(password, 4), emailVerifiedAt: new Date() } });
    createdUsers.push(user.id);
    const first = await t.http().post('/api/auth/signin').set('X-Forwarded-For', uniqueIp()).send({ email, password }).expect(200);
    const setup = await t.http().post('/api/auth/mfa/setup').send({ mfaToken: first.body.mfaToken }).expect(200);
    const enabled = await t.http().post('/api/auth/mfa/enable').send({ mfaToken: first.body.mfaToken, code: totpAt(setup.body.secret) }).expect(200);
    return { user, cookies: parseSetCookies(enabled.headers['set-cookie']) };
  }

  // M1-F04a/b moved to apps/api/test/auth.e2e.test.ts (admin-pipeline-engineer, at the lead's request).

  it('M1-F05 ACC-1 magic link does not create accounts while SIGNUPS_ENABLED is off', async () => {
    const settings = t.app.get(SettingsService);
    const owner = await staffSession('owner');
    await settings.set('SIGNUPS_ENABLED', false, owner.user.id);
    try {
      const email = uniqueEmail('qa-closed');
      await t.http().post('/api/auth/magic-link').send({ email }).expect(202);
      const url = String(t.email.lastTo(email)?.meta?.url ?? '');
      const token = new URL(url).searchParams.get('token');
      const res = await t.http().post('/api/auth/magic-link/verify').send({ token });
      expect(res.status).toBe(403);
      expect(await t.prisma.user.findUnique({ where: { email } })).toBeNull();
    } finally {
      await settings.set('SIGNUPS_ENABLED', true, owner.user.id);
    }
  });

  it('M1-F11 NFR-6 sign-up is rate-limited per address', async () => {
    const ip = uniqueIp();
    const codes: number[] = [];
    for (let i = 0; i < 25; i++) {
      const r = await t.http().post('/api/auth/signup').set('X-Forwarded-For', ip).send({ email: uniqueEmail('qa-flood'), password: 'flood password 1' });
      codes.push(r.status);
    }
    expect(codes).toContain(429);
  });

  it('M1-F02 MOD-10 ACC-4 deleting an account never deletes a frozen (legal-hold) upload record', async () => {
    const user = await prisma.user.create({ data: { email: uniqueEmail('qa-hold') } });
    const upload = await prisma.upload.create({
      data: {
        userId: user.id,
        storageKey: `uploads/${user.id}/qa.jpg`,
        contentType: 'image/jpeg',
        byteSize: 1000,
        sha256: 'b'.repeat(64),
        consentAcceptedAt: new Date(),
        deleteAfter: new Date(Date.now() + 86_400_000),
        status: 'frozen',
        frozenAt: new Date(),
      },
    });
    // Either the deletion is refused, or the frozen record survives it. Today it cascades away.
    await prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
    expect(await prisma.upload.findUnique({ where: { id: upload.id } })).not.toBeNull();
  });

  it('M1-F03a ACC-4 a customer with a custom design can be deleted (owner SET NULL collides with designs_custom_has_owner)', async () => {
    const user = await prisma.user.create({ data: { email: uniqueEmail('qa-custom') } });
    await prisma.design.create({
      data: { slug: `qa-${Date.now()}`, title: 'QACANARY-custom', audience: 'couples', rating: 'general', detailLevel: 'medium', orientation: 'portrait', isCustom: true, ownerUserId: user.id },
    });
    await expect(prisma.user.delete({ where: { id: user.id } })).resolves.toBeTruthy();
  });

  it('M1-F03b ACC-4 ADM-10 a staff member who authored audit rows can be deleted and the rows are kept', async () => {
    const user = await prisma.user.create({ data: { email: uniqueEmail('qa-actor'), role: 'support' } });
    const log = await prisma.auditLog.create({ data: { actorId: user.id, action: 'qa.test', subjectType: 'qa' } });
    await expect(prisma.user.delete({ where: { id: user.id } })).resolves.toBeTruthy();
    expect(await prisma.auditLog.findUnique({ where: { id: log.id } })).not.toBeNull();
  });
});
