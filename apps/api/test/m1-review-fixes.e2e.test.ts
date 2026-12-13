/**
 * QA review M1 (tasks/review-M1.md) fixes against the real HTTP stack and database. Moved from
 * test/e2e/api/m1-review.qa.test.ts and extended.
 */
import bcrypt from 'bcryptjs';
import { AUTH_COOKIES } from '@bb/contracts';
import { createTestApp, cookieHeader, parseSetCookies, uniqueEmail, uniqueIp, type TestApp } from './helpers';
import { SettingsService } from '../src/settings/settings.service';
import { AccountService, tombstoneEmail } from '../src/account/account.service';

const { access: AT, refresh: RT } = AUTH_COOKIES;

/** Boot an app with some env overrides (loadEnv reads process.env; restored right after boot). */
async function appWith(overrides: Record<string, string>): Promise<TestApp> {
  const saved = Object.fromEntries(Object.keys(overrides).map((k) => [k, process.env[k]]));
  Object.assign(process.env, overrides);
  try {
    return await createTestApp();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

describe('M1 review fixes (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await appWith({ SIGNUP_MAX_PER_ADDRESS: '10', REFRESH_REUSE_GRACE_SECONDS: '20' });
  });
  afterAll(async () => {
    await t.close();
  });

  async function customer(password = 'customer password 1') {
    const email = uniqueEmail('m1fix');
    const user = await t.prisma.user.create({ data: { email, passwordHash: await bcrypt.hash(password, 4), emailVerifiedAt: new Date() } });
    const res = await t.http().post('/api/auth/signin').set('X-Forwarded-For', uniqueIp()).send({ email, password }).expect(200);
    return { user, cookies: parseSetCookies(res.headers['set-cookie']) };
  }

  describe('M1-F05 ACC-1 no new accounts while SIGNUPS_ENABLED is off', () => {
    it('magic link verify for an unknown email is 403 and creates no user; existing accounts still sign in', async () => {
      const settings = t.app.get(SettingsService);
      const actor = await t.prisma.user.create({ data: { email: uniqueEmail('m1fix-actor') } });
      const existing = await t.prisma.user.create({ data: { email: uniqueEmail('m1fix-existing') } });
      await settings.set('SIGNUPS_ENABLED', false, actor.id);
      try {
        const email = uniqueEmail('m1fix-closed');
        await t.http().post('/api/auth/magic-link').send({ email }).expect(202);
        const token = new URL(String(t.email.lastTo(email)?.meta?.url)).searchParams.get('token');
        const res = await t.http().post('/api/auth/magic-link/verify').send({ token });
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('signups_closed');
        expect(await t.prisma.user.findUnique({ where: { email } })).toBeNull();

        await t.http().post('/api/auth/magic-link').send({ email: existing.email }).expect(202);
        const t2 = new URL(String(t.email.lastTo(existing.email)?.meta?.url)).searchParams.get('token');
        await t.http().post('/api/auth/magic-link/verify').send({ token: t2 }).expect(200);

        // Google / Apple follow the same rule.
        const oauthEmail = uniqueEmail('m1fix-oauth');
        const g = await t.http().post('/api/auth/google').send({ idToken: `dev:sub-${Date.now()}:${oauthEmail}` });
        expect(g.status).toBe(403);
        expect(await t.prisma.user.findUnique({ where: { email: oauthEmail } })).toBeNull();
      } finally {
        await settings.set('SIGNUPS_ENABLED', true, actor.id);
      }
    });
  });

  describe('M1-F11 NFR-6 sign-up is rate-limited per address', () => {
    it('the 11th sign-up from one address inside the window is 429', async () => {
      const ip = uniqueIp();
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) {
        const r = await t.http().post('/api/auth/signup').set('X-Forwarded-For', ip).send({ email: uniqueEmail('m1fix-flood'), password: 'flood password 1' });
        codes.push(r.status);
      }
      expect(codes.slice(0, 10).every((c) => c === 201)).toBe(true);
      expect(codes.slice(10)).toEqual([429, 429]);
      // Another address is unaffected.
      await t.http().post('/api/auth/signup').set('X-Forwarded-For', uniqueIp()).send({ email: uniqueEmail('m1fix-other'), password: 'flood password 1' }).expect(201);
    });
  });

  describe('M1-F13 ACC-1 refresh rotation tolerates two tabs without weakening reuse detection', () => {
    const refresh = (cookies: ReturnType<typeof parseSetCookies>, ua = 'tab-browser/1') =>
      t.http().post('/api/auth/refresh').set('User-Agent', ua).set('Cookie', cookieHeader(cookies, RT));

    async function session() {
      const { cookies } = await customer();
      // Re-issue under a fixed user agent so the grace check has something to compare.
      const r = await refresh(cookies).expect(200);
      return parseSetCookies(r.headers['set-cookie']);
    }

    it('two tabs refreshing the same token at once both stay signed in', async () => {
      const c = await session();
      const [a, b] = await Promise.all([refresh(c), refresh(c)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const ca = parseSetCookies(a.headers['set-cookie']);
      const cb = parseSetCookies(b.headers['set-cookie']);
      expect(ca[RT].value).not.toBe(cb[RT].value);
      await t.http().get('/api/auth/me').set('Cookie', cookieHeader(ca, AT)).expect(200);
      await refresh(ca).expect(200);
      await refresh(cb).expect(200);
    });

    it('a second replay of the same rotated token is reuse: 401 and the whole family is revoked', async () => {
      const c = await session();
      const next = parseSetCookies((await refresh(c).expect(200)).headers['set-cookie']);
      const sibling = parseSetCookies((await refresh(c).expect(200)).headers['set-cookie']); // grace, once
      await refresh(c).expect(401); // second replay
      await refresh(next).expect(401);
      await refresh(sibling).expect(401);
    });

    it('a replay after the grace window, or from another user agent, revokes the family', async () => {
      const c1 = await session();
      const n1 = parseSetCookies((await refresh(c1).expect(200)).headers['set-cookie']);
      await t.prisma.refreshToken.updateMany({ where: { revokedAt: { not: null }, rotatedAt: { gt: new Date(Date.now() - 60_000) }, graceUsedAt: null, userAgent: 'tab-browser/1' }, data: { rotatedAt: new Date(Date.now() - 120_000) } });
      await refresh(c1).expect(401);
      await refresh(n1).expect(401);

      const c2 = await session();
      const n2 = parseSetCookies((await refresh(c2).expect(200)).headers['set-cookie']);
      await refresh(c2, 'other-device/9').expect(401);
      await refresh(n2).expect(401);
    });

    it('a signed-out token gets no grace', async () => {
      const c = await session();
      await t.http().post('/api/auth/signout').set('Cookie', cookieHeader(c, RT)).expect(204);
      await refresh(c).expect(401);
    });
  });

  describe('M1-F02 / M1-F03 ACC-4 MOD-10 ADM-10 account deletion', () => {
    const uploadData = (userId: string, status: 'frozen' | 'accepted') => ({
      userId,
      storageKey: `uploads/${userId}/${status}-${Date.now()}.jpg`,
      contentType: 'image/jpeg',
      byteSize: 1000,
      sha256: 'b'.repeat(64),
      consentAcceptedAt: new Date(),
      deleteAfter: new Date(Date.now() + 86_400_000),
      status,
      frozenAt: status === 'frozen' ? new Date() : null,
      scanResults: status === 'frozen' ? { hashMatch: 'qa-ref' } : undefined,
    });
    const customDesign = (ownerUserId: string) => ({
      slug: `m1fix-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title: 'M1FIX custom',
      audience: 'couples' as const,
      rating: 'general' as const,
      detailLevel: 'medium' as const,
      orientation: 'portrait' as const,
      isCustom: true,
      ownerUserId,
    });

    it('M1-F02 a raw user delete never removes a frozen upload, and a frozen upload cannot be deleted at all', async () => {
      const user = await t.prisma.user.create({ data: { email: uniqueEmail('m1fix-hold') } });
      const upload = await t.prisma.upload.create({ data: uploadData(user.id, 'frozen') });
      await expect(t.prisma.user.delete({ where: { id: user.id } })).rejects.toThrow();
      await expect(t.prisma.upload.delete({ where: { id: upload.id } })).rejects.toThrow(/legal hold/);
      expect(await t.prisma.upload.findUnique({ where: { id: upload.id } })).not.toBeNull();
    });

    it('M1-F02 account deletion with a frozen upload: tombstone, frozen upload + scan record kept, everything else removed', async () => {
      const accounts = t.app.get(AccountService);
      const user = await t.prisma.user.create({ data: { email: uniqueEmail('m1fix-hold2'), name: 'Held Person', passwordHash: 'x', googleSub: `g-${Date.now()}` } });
      const frozen = await t.prisma.upload.create({ data: uploadData(user.id, 'frozen') });
      const normal = await t.prisma.upload.create({ data: uploadData(user.id, 'accepted') });
      const design = await t.prisma.design.create({ data: customDesign(user.id) });
      await t.prisma.address.create({ data: { userId: user.id, name: 'Held Person', line1: '1 Main', city: 'Houston', region: 'TX', postalCode: '77001' } });

      const result = await accounts.deleteAccount(user.id, { actorId: null });
      expect(result).toMatchObject({ mode: 'tombstone', frozenUploadsRetained: 1, uploadsDeleted: 1, customDesignsDeleted: 1 });

      const kept = await t.prisma.upload.findUnique({ where: { id: frozen.id } });
      expect(kept).toMatchObject({ status: 'frozen', userId: user.id, scanResults: { hashMatch: 'qa-ref' } });
      expect(await t.prisma.upload.findUnique({ where: { id: normal.id } })).toBeNull();
      expect(await t.prisma.design.findUnique({ where: { id: design.id } })).toBeNull();
      expect(await t.prisma.address.count({ where: { userId: user.id } })).toBe(0);

      const tomb = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(tomb).toMatchObject({ email: tombstoneEmail(user.id), name: null, passwordHash: null, googleSub: null, appleSub: null, totpSecretEnc: null, role: 'customer' });
      expect(tomb.deletedAt).not.toBeNull();
      expect(tomb.disabledAt).not.toBeNull();
      const audit = await t.prisma.auditLog.findFirst({ where: { action: 'account.delete', subjectId: user.id } });
      expect(JSON.stringify(audit)).not.toContain('Held Person');
    });

    it('M1-F03a a customer with a custom design can be deleted (raw delete and the deletion service)', async () => {
      const raw = await t.prisma.user.create({ data: { email: uniqueEmail('m1fix-custom') } });
      const d1 = await t.prisma.design.create({ data: customDesign(raw.id) });
      await expect(t.prisma.user.delete({ where: { id: raw.id } })).resolves.toBeTruthy();
      expect(await t.prisma.design.findUnique({ where: { id: d1.id } })).toBeNull();

      const svc = await t.prisma.user.create({ data: { email: uniqueEmail('m1fix-custom2') } });
      await t.prisma.design.create({ data: customDesign(svc.id) });
      await expect(t.app.get(AccountService).deleteAccount(svc.id, { actorId: null })).resolves.toMatchObject({ mode: 'deleted', customDesignsDeleted: 1 });
      expect(await t.prisma.user.findUnique({ where: { id: svc.id } })).toBeNull();
    });

    it('M1-F03b a staff member who authored audit rows is deleted as a tombstone and the rows keep their actor', async () => {
      const user = await t.prisma.user.create({ data: { email: uniqueEmail('m1fix-actor'), role: 'support', name: 'Sam Support' } });
      const log = await t.prisma.auditLog.create({ data: { actorId: user.id, action: 'qa.test', subjectType: 'qa' } });
      // A raw delete is refused by the FK (not by the append-only trigger half-way through).
      await expect(t.prisma.user.delete({ where: { id: user.id } })).rejects.toThrow();
      await expect(t.app.get(AccountService).deleteAccount(user.id, { actorId: null })).resolves.toMatchObject({ mode: 'tombstone' });
      expect(await t.prisma.auditLog.findUnique({ where: { id: log.id } })).toMatchObject({ actorId: user.id });
      expect(await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ name: null, role: 'customer', email: tombstoneEmail(user.id) });
    });

    it('ACC-4 POST /api/account/delete: customer self-service, sessions end, cookies cleared, row gone', async () => {
      const { user, cookies } = await customer();
      await t.http().post('/api/account/delete').set('Cookie', cookieHeader(cookies, AT)).send({}).expect(400);
      const res = await t.http().post('/api/account/delete').set('Cookie', cookieHeader(cookies, AT)).send({ confirm: true }).expect(200);
      expect(res.body).toEqual({ status: 'deleted' });
      expect(parseSetCookies(res.headers['set-cookie'])[AT].value).toBe('');
      expect(await t.prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
      await t.http().post('/api/auth/refresh').set('Cookie', cookieHeader(cookies, RT)).expect(401);
    });

    it('ACC-4 self-service deletion needs a session and is refused for staff', async () => {
      await t.http().post('/api/account/delete').send({ confirm: true }).expect(401);
      const staff = await t.prisma.user.create({ data: { email: uniqueEmail('m1fix-staff'), role: 'support' } });
      await expect(t.app.get(AccountService).deleteOwnAccount(staff.id)).rejects.toMatchObject({ status: 403 });
    });
  });
});

describe('M1-F06 NFR-6 X-Forwarded-For is only believed from a configured trusted proxy', () => {
  let t: TestApp;
  beforeAll(async () => {
    // Supertest connects from loopback; trusting only some other address makes this client a direct, untrusted peer.
    t = await appWith({ TRUST_PROXY: '10.255.255.1' });
  });
  afterAll(async () => {
    await t.close();
  });

  it('rotating X-Forwarded-For from an untrusted peer does not escape the per-pair login limit', async () => {
    const email = uniqueEmail('m1fix-spoof');
    await t.prisma.user.create({ data: { email, passwordHash: await bcrypt.hash('the real password 1', 4) } });
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await t.http().post('/api/auth/signin').set('X-Forwarded-For', uniqueIp()).send({ email, password: 'wrong password' });
      codes.push(r.status);
    }
    // At most 10 wrong guesses get through (fewer if this loopback address already has failures from earlier runs).
    expect(codes.filter((c) => c === 401).length).toBeLessThanOrEqual(10);
    expect(codes.slice(10)).toEqual([429, 429]);
  });
});
