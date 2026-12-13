import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { loadEnv } from '@bb/config';
import { AUTH_COOKIES } from '@bb/contracts';
import { createTestApp, uniqueEmail, uniqueIp, type TestApp } from '../helpers';

/**
 * ADM-11: two-factor for EVERY admin sign-in, the owner included. The owner only skips role lists (ADM-1);
 * it never skips TOTP. The guard re-reads role and TOTP enrolment from the database, so a token alone
 * (stale role, or an mfa claim for an account that never enrolled) cannot open a staff route.
 */
describe('ADM-11 owner sign-in requires TOTP', () => {
  let t: TestApp;
  const env = loadEnv();
  const sign = (sub: string, role: string, mfa: boolean) =>
    jwt.sign({ sub, role, mfa, typ: 'access' }, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', expiresIn: 300 });
  const cookie = (token: string) => `${AUTH_COOKIES.access}=${token}`;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  async function makeOwner(enrolled: boolean) {
    const email = uniqueEmail('owner-totp');
    return t.prisma.user.create({
      data: {
        email,
        role: 'owner',
        passwordHash: await bcrypt.hash('owner password 123', 4),
        emailVerifiedAt: new Date(),
        ...(enrolled ? { totpSecretEnc: 'v1:placeholder', totpEnabledAt: new Date() } : {}),
      },
    });
  }

  it('ADM-11 first owner sign-in demands TOTP enrolment and sets no cookies', async () => {
    const owner = await makeOwner(false);
    const res = await t.http().post('/api/auth/signin').set('X-Forwarded-For', uniqueIp()).send({ email: owner.email, password: 'owner password 123' }).expect(200);
    expect(res.body).toEqual({ status: 'mfa_enrollment_required', mfaToken: expect.any(String) });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('ADM-11 an owner session without a TOTP pass is refused on owner-only and any-staff routes', async () => {
    const owner = await makeOwner(true);
    const token = sign(owner.id, 'owner', false);
    const a = await t.http().get('/api/admin/whoami').set('Cookie', cookie(token)).expect(403);
    expect(a.body.code).toBe('mfa_required');
    const b = await t.http().get('/api/admin/settings').set('Cookie', cookie(token)).expect(403);
    expect(b.body.code).toBe('mfa_required');
  });

  it('ADM-11 an mfa claim for an owner who never enrolled TOTP is refused', async () => {
    const owner = await makeOwner(false);
    const res = await t.http().get('/api/admin/settings').set('Cookie', cookie(sign(owner.id, 'owner', true))).expect(403);
    expect(res.body.code).toBe('mfa_enrollment_required');
  });

  it('ADM-1 a token with a stale role (demoted owner) cannot use staff routes', async () => {
    const owner = await makeOwner(true);
    await t.prisma.user.update({ where: { id: owner.id }, data: { role: 'customer' } });
    await t.http().get('/api/admin/settings').set('Cookie', cookie(sign(owner.id, 'owner', true))).expect(403);
  });

  it('ADM-11 disabled staff are signed out of staff routes at once', async () => {
    const owner = await makeOwner(true);
    await t.prisma.user.update({ where: { id: owner.id }, data: { disabledAt: new Date() } });
    await t.http().get('/api/admin/whoami').set('Cookie', cookie(sign(owner.id, 'owner', true))).expect(401);
  });

  it('ADM-11 an enrolled owner with a TOTP-verified session passes', async () => {
    const owner = await makeOwner(true);
    const res = await t.http().get('/api/admin/whoami').set('Cookie', cookie(sign(owner.id, 'owner', true))).expect(200);
    expect(res.body).toMatchObject({ role: 'owner', mfa: true });
  });
});
