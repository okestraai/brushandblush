import { authenticator } from 'otplib';
import bcrypt from 'bcryptjs';
import { AUTH_COOKIES } from '@bb/contracts';
import { createTestApp, cookieHeader, parseSetCookies, uniqueEmail, uniqueIp, type TestApp } from './helpers';

const { access: AT, refresh: RT } = AUTH_COOKIES;

/** A TOTP code for a later 30s step, so a test can use a second code without tripping replay protection. */
const totpAt = (secret: string, stepsAhead = 0) => authenticator.clone({ epoch: Date.now() + stepsAhead * 30_000 }).generate(secret);

describe('Auth e2e (ACC-1, ADM-1, ADM-11, NFR-6)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  describe('ACC-1 email + password', () => {
    it('signs up, sets HTTP-only Secure SameSite cookies, and /me works with the access cookie', async () => {
      const email = uniqueEmail('signup');
      const res = await t.http().post('/api/auth/signup').send({ email, password: 'correct horse battery', name: 'Sam' }).expect(201);
      expect(res.body).toMatchObject({ status: 'signed_in', user: { email, role: 'customer', emailVerified: false, mfaVerified: false } });
      expect(JSON.stringify(res.body)).not.toMatch(/eyJ/); // no JWT in the body

      const cookies = parseSetCookies(res.headers['set-cookie']);
      for (const name of [AT, RT]) {
        expect(cookies[name].attrs.httponly).toBe(true);
        expect(cookies[name].attrs.secure).toBe(true);
        expect(String(cookies[name].attrs.samesite).toLowerCase()).toBe('lax');
      }
      expect(cookies[RT].attrs.path).toBe('/api/auth');

      const me = await t.http().get('/api/auth/me').set('Cookie', cookieHeader(cookies, AT)).expect(200);
      expect(me.body).toMatchObject({ email, name: 'Sam', role: 'customer' });
      // A verification link went out (magic link doubles as email verification).
      expect(t.email.lastTo(email)?.tag).toBe('auth.verify');
    });

    it('rejects a duplicate sign-up and a short password', async () => {
      const email = uniqueEmail('dupe');
      await t.http().post('/api/auth/signup').send({ email, password: 'long enough pw' }).expect(201);
      const dup = await t.http().post('/api/auth/signup').send({ email, password: 'long enough pw' }).expect(409);
      expect(dup.body.code).toBe('email_taken');
      const short = await t.http().post('/api/auth/signup').send({ email: uniqueEmail(), password: 'short' }).expect(400);
      expect(short.body.code).toBe('validation_failed');
    });

    it('signs in with the right password and refuses the wrong one with a generic error', async () => {
      const email = uniqueEmail('signin');
      await t.http().post('/api/auth/signup').send({ email, password: 'right password 1' }).expect(201);
      const bad = await t.http().post('/api/auth/signin').set('X-Forwarded-For', uniqueIp()).send({ email, password: 'wrong password' }).expect(401);
      expect(bad.body).toMatchObject({ code: 'invalid_credentials' });
      const unknown = await t.http().post('/api/auth/signin').set('X-Forwarded-For', uniqueIp()).send({ email: uniqueEmail('nobody'), password: 'whatever pw' }).expect(401);
      expect(unknown.body.message).toBe(bad.body.message);
      const ok = await t.http().post('/api/auth/signin').send({ email, password: 'right password 1' }).expect(200);
      expect(ok.body.status).toBe('signed_in');
      expect(parseSetCookies(ok.headers['set-cookie'])[AT].value).toBeTruthy();
    });

    it('/me without a cookie is 401', async () => {
      const res = await t.http().get('/api/auth/me').expect(401);
      expect(res.body.code).toBe('unauthenticated');
    });
  });

  describe('refresh rotation', () => {
    it('rotates the refresh token, and replaying the old one revokes the whole session family', async () => {
      const email = uniqueEmail('refresh');
      const signup = await t.http().post('/api/auth/signup').send({ email, password: 'refresh me please' }).expect(201);
      const first = parseSetCookies(signup.headers['set-cookie']);

      const r1 = await t.http().post('/api/auth/refresh').set('Cookie', cookieHeader(first, RT)).expect(200);
      expect(r1.body).toMatchObject({ status: 'signed_in', user: { email } });
      const second = parseSetCookies(r1.headers['set-cookie']);
      expect(second[RT].value).not.toBe(first[RT].value);
      await t.http().get('/api/auth/me').set('Cookie', cookieHeader(second, AT)).expect(200);

      // Replay of the rotated-out token: rejected, and the new token dies with it (theft detection).
      await t.http().post('/api/auth/refresh').set('Cookie', cookieHeader(first, RT)).expect(401);
      await t.http().post('/api/auth/refresh').set('Cookie', cookieHeader(second, RT)).expect(401);
    });

    it('sign-out revokes the refresh token and clears cookies', async () => {
      const email = uniqueEmail('signout');
      const signup = await t.http().post('/api/auth/signup').send({ email, password: 'sign me out now' }).expect(201);
      const c = parseSetCookies(signup.headers['set-cookie']);
      const out = await t.http().post('/api/auth/signout').set('Cookie', cookieHeader(c, RT)).expect(204);
      expect(parseSetCookies(out.headers['set-cookie'])[AT].value).toBe('');
      await t.http().post('/api/auth/refresh').set('Cookie', cookieHeader(c, RT)).expect(401);
    });

    it('refresh with no cookie is 401', async () => {
      await t.http().post('/api/auth/refresh').expect(401);
    });
  });

  describe('ACC-1 magic link', () => {
    it('emails a one-time link that signs in (creating the account) and cannot be reused', async () => {
      const email = uniqueEmail('magic');
      await t.http().post('/api/auth/magic-link').send({ email }).expect(202);
      const msg = t.email.lastTo(email);
      expect(msg?.tag).toBe('auth.magic_link');
      const token = new URL(String(msg!.meta!.url)).searchParams.get('token')!;
      const res = await t.http().post('/api/auth/magic-link/verify').send({ token }).expect(200);
      expect(res.body).toMatchObject({ status: 'signed_in', user: { email, emailVerified: true } });
      const reuse = await t.http().post('/api/auth/magic-link/verify').send({ token }).expect(401);
      expect(reuse.body.code).toBe('invalid_token');
    });

    it('rate-limits link requests per email', async () => {
      const email = uniqueEmail('magicrl');
      for (let i = 0; i < 5; i++) await t.http().post('/api/auth/magic-link').send({ email }).expect(202);
      await t.http().post('/api/auth/magic-link').send({ email }).expect(429);
    });
  });

  describe('ACC-1 Google and Apple (stub verifier in test)', () => {
    it('Google sign-in creates and then re-finds the account', async () => {
      const email = uniqueEmail('google');
      const sub = `g-${Date.now()}`;
      const a = await t.http().post('/api/auth/google').send({ idToken: `dev:${sub}:${email}` }).expect(200);
      expect(a.body).toMatchObject({ status: 'signed_in', user: { email, emailVerified: true } });
      const b = await t.http().post('/api/auth/google').send({ idToken: `dev:${sub}:${email}` }).expect(200);
      expect(b.body.user.id).toBe(a.body.user.id);
    });

    it('Apple sign-in is off by config flag', async () => {
      const res = await t.http().post('/api/auth/apple').send({ idToken: 'dev:apple-sub:someone@example.test' }).expect(404);
      expect(res.body.code).toBe('provider_disabled');
    });

    it('rejects a garbage Google token', async () => {
      await t.http().post('/api/auth/google').send({ idToken: 'not-a-real-token' }).expect(401);
    });
  });

  describe('NFR-6 login rate limiter (Redis)', () => {
    it('blocks after 10 failed attempts for the same account and address, even with the right password', async () => {
      const email = uniqueEmail('limited');
      const ip = uniqueIp();
      await t.http().post('/api/auth/signup').send({ email, password: 'the real password' }).expect(201);
      for (let i = 0; i < 10; i++) {
        await t.http().post('/api/auth/signin').set('X-Forwarded-For', ip).send({ email, password: `wrong ${i}` }).expect(401);
      }
      const blocked = await t.http().post('/api/auth/signin').set('X-Forwarded-For', ip).send({ email, password: 'the real password' }).expect(429);
      expect(blocked.body.code).toBe('rate_limited');
      // Another address is not locked out by a stranger's failures (per-pair bucket).
      await t.http().post('/api/auth/signin').set('X-Forwarded-For', uniqueIp()).send({ email, password: 'the real password' }).expect(200);
    });
  });

  describe('ADM-11 staff sign-in requires TOTP; ADM-1 roles', () => {
    async function makeStaff(role: 'owner' | 'content_manager' | 'support' | 'reviewer') {
      const email = uniqueEmail(role);
      const password = 'staff password 123';
      await t.prisma.user.create({ data: { email, role, passwordHash: await bcrypt.hash(password, 4), emailVerifiedAt: new Date() } });
      return { email, password };
    }

    async function enrol(email: string, password: string) {
      const first = await t.http().post('/api/auth/signin').send({ email, password }).expect(200);
      expect(first.body.status).toBe('mfa_enrollment_required');
      const setup = await t.http().post('/api/auth/mfa/setup').send({ mfaToken: first.body.mfaToken }).expect(200);
      expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
      const enabled = await t.http().post('/api/auth/mfa/enable').send({ mfaToken: first.body.mfaToken, code: totpAt(setup.body.secret) }).expect(200);
      return { secret: setup.body.secret as string, cookies: parseSetCookies(enabled.headers['set-cookie']), body: enabled.body };
    }

    it('first factor alone gives no session cookies and no admin access', async () => {
      const { email, password } = await makeStaff('owner');
      const res = await t.http().post('/api/auth/signin').send({ email, password }).expect(200);
      expect(res.body).toEqual({ status: 'mfa_enrollment_required', mfaToken: expect.any(String) });
      expect(res.headers['set-cookie']).toBeUndefined();
      await t.http().get('/api/admin/whoami').expect(401);
    });

    it('enrols TOTP, then every later sign-in needs a valid code; admin routes need the TOTP-verified session', async () => {
      const { email, password } = await makeStaff('owner');
      const { secret, cookies, body } = await enrol(email, password);
      expect(body).toMatchObject({ status: 'signed_in', user: { role: 'owner', mfaVerified: true } });
      const who = await t.http().get('/api/admin/whoami').set('Cookie', cookieHeader(cookies, AT)).expect(200);
      expect(who.body).toMatchObject({ role: 'owner', mfa: true });

      // TOTP secret is sealed at rest, never stored in plain text.
      const row = await t.prisma.user.findUniqueOrThrow({ where: { email } });
      expect(row.totpSecretEnc).toMatch(/^v1:/);
      expect(row.totpSecretEnc).not.toContain(secret);

      const again = await t.http().post('/api/auth/signin').send({ email, password }).expect(200);
      expect(again.body.status).toBe('mfa_required');
      const wrong = await t.http().post('/api/auth/mfa/verify').send({ mfaToken: again.body.mfaToken, code: '000000' }).expect(401);
      expect(wrong.body.code).toBe('mfa_invalid_code');
      const ok = await t.http().post('/api/auth/mfa/verify').send({ mfaToken: again.body.mfaToken, code: totpAt(secret, 1) }).expect(200);
      expect(ok.body.user.mfaVerified).toBe(true);

      // Refresh keeps the TOTP-verified flag for the session.
      const refreshed = await t.http().post('/api/auth/refresh').set('Cookie', cookieHeader(parseSetCookies(ok.headers['set-cookie']), RT)).expect(200);
      expect(refreshed.body.user.mfaVerified).toBe(true);

      // Staff sign-ins are audit-logged (ADM-10).
      const audit = await t.prisma.auditLog.findMany({ where: { actorId: row.id } });
      expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['auth.totp_enabled', 'auth.staff_sign_in']));
    });

    it('a TOTP code cannot be replayed', async () => {
      const { email, password } = await makeStaff('owner');
      const { secret } = await enrol(email, password);
      const code = totpAt(secret, 1);
      const a = await t.http().post('/api/auth/signin').send({ email, password }).expect(200);
      await t.http().post('/api/auth/mfa/verify').send({ mfaToken: a.body.mfaToken, code }).expect(200);
      const b = await t.http().post('/api/auth/signin').send({ email, password }).expect(200);
      await t.http().post('/api/auth/mfa/verify').send({ mfaToken: b.body.mfaToken, code }).expect(401);
    });

    it('customers get 403 on admin routes', async () => {
      const signup = await t.http().post('/api/auth/signup').send({ email: uniqueEmail('cust'), password: 'customer password' }).expect(201);
      const res = await t.http().get('/api/admin/whoami').set('Cookie', cookieHeader(parseSetCookies(signup.headers['set-cookie']), AT)).expect(403);
      expect(res.body.code).toBe('forbidden');
    });

    it('each staff role sees only its own areas (owner sees all)', async () => {
      const cm = await makeStaff('content_manager');
      const support = await makeStaff('support');
      const owner = await makeStaff('owner');
      const cmSession = (await enrol(cm.email, cm.password)).cookies;
      const supportSession = (await enrol(support.email, support.password)).cookies;
      const ownerSession = (await enrol(owner.email, owner.password)).cookies;
      await t.http().get('/api/admin/review-queue/ping').set('Cookie', cookieHeader(cmSession, AT)).expect(200);
      await t.http().get('/api/admin/review-queue/ping').set('Cookie', cookieHeader(supportSession, AT)).expect(403);
      await t.http().get('/api/admin/review-queue/ping').set('Cookie', cookieHeader(ownerSession, AT)).expect(200);
      // Settings are owner-only.
      await t.http().get('/api/admin/settings').set('Cookie', cookieHeader(cmSession, AT)).expect(403);
      const settings = await t.http().get('/api/admin/settings').set('Cookie', cookieHeader(ownerSession, AT)).expect(200);
      expect(settings.body.map((s: { key: string }) => s.key)).toContain('PAYMENTS_ENABLED');
    });

    // Moved from test/e2e/api/m1-review.qa.test.ts (QA M1-F04a/b): the guard re-reads role, disabled flag and
    // TOTP enrolment from the database on every staff request, so these take effect before the token expires.
    it('M1-F04a EC-ACC-05 ADM-11 disabling a staff account cuts off admin access at once (not after the 15-min access token)', async () => {
      const owner = await makeStaff('owner');
      const { cookies } = await enrol(owner.email, owner.password);
      await t.http().get('/api/admin/whoami').set('Cookie', cookieHeader(cookies, AT)).expect(200);
      await t.prisma.user.update({ where: { email: owner.email }, data: { disabledAt: new Date() } });
      await t.http().get('/api/admin/whoami').set('Cookie', cookieHeader(cookies, AT)).expect(401);
    });

    it('M1-F04b ADM-1 demoting a staff member removes their role at once', async () => {
      const owner = await makeStaff('owner');
      const { cookies } = await enrol(owner.email, owner.password);
      await t.prisma.user.update({ where: { email: owner.email }, data: { role: 'customer' } });
      await t.http().get('/api/admin/settings').set('Cookie', cookieHeader(cookies, AT)).expect(403);
    });

    it('owner can change a setting; it is validated and audit-logged', async () => {
      const owner = await makeStaff('owner');
      const { cookies } = await enrol(owner.email, owner.password);
      const list = await t.http().get('/api/admin/settings').set('Cookie', cookieHeader(cookies, AT)).expect(200);
      const before = list.body.find((s: { key: string }) => s.key === 'DOWNLOAD_LIMIT_PER_ITEM').value as number;
      const next = before >= 99 ? 5 : before + 1;
      await t.http().put('/api/admin/settings/DOWNLOAD_LIMIT_PER_ITEM').set('Cookie', cookieHeader(cookies, AT)).send({ value: 1000 }).expect(400);
      await t.http().put('/api/admin/settings/NOT_A_SETTING').set('Cookie', cookieHeader(cookies, AT)).send({ value: 1 }).expect(404);
      const ok = await t.http().put('/api/admin/settings/DOWNLOAD_LIMIT_PER_ITEM').set('Cookie', cookieHeader(cookies, AT)).send({ value: next }).expect(200);
      expect(ok.body).toMatchObject({ key: 'DOWNLOAD_LIMIT_PER_ITEM', value: next, isDefault: false });
      const log = await t.prisma.auditLog.findFirst({ where: { action: 'settings.update', subjectId: 'DOWNLOAD_LIMIT_PER_ITEM' }, orderBy: { createdAt: 'desc' } });
      expect(log).toMatchObject({ before, after: next });
    });
  });
});
