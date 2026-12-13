import type { APIRequestContext, BrowserContext } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { db } from './db';
import { E2E } from './env';
import { runEmail } from './run';

export type StaffRole = 'owner' | 'content_manager' | 'reviewer' | 'moderator' | 'support';

export interface Account {
  id: string;
  email: string;
  password: string;
  /** Cookie header value carrying bb_at (+ bb_rt), for API calls outside the browser. */
  cookie: string;
}

function cookieHeaderFrom(setCookie: string[]): string {
  return setCookie.map((c) => c.split(';')[0]).join('; ');
}

function setCookies(headers: { name: string; value: string }[]): string[] {
  return headers.filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
}

/** Customer through the public sign-up API, exactly as the storefront does it (through the web proxy). */
export async function signUpCustomer(request: APIRequestContext, label = 'customer'): Promise<Account> {
  const email = runEmail(label);
  const password = 'e2e customer password';
  const res = await request.post(`${E2E.webUrl}/api/auth/signup`, { data: { email, password, name: `E2E ${label}` } });
  if (res.status() !== 201) throw new Error(`signup failed ${res.status()}: ${await res.text()}`);
  const body = (await res.json()) as { user: { id: string } };
  return { id: body.user.id, email, password, cookie: cookieHeaderFrom(setCookies(res.headersArray())) };
}

/** Staff: row created in the DB (no public staff sign-up), then TOTP enrolled through the real API. */
export async function createStaff(request: APIRequestContext, role: StaffRole): Promise<Account & { totpSecret: string }> {
  const email = runEmail(`staff-${role}`);
  const password = 'e2e staff password 123';
  const user = await db().user.create({ data: { email, role, passwordHash: await bcrypt.hash(password, 10), emailVerifiedAt: new Date() } });
  const first = await request.post(`${E2E.webUrl}/api/auth/signin`, { data: { email, password } });
  const { mfaToken } = (await first.json()) as { mfaToken: string };
  const setup = await request.post(`${E2E.webUrl}/api/auth/mfa/setup`, { data: { mfaToken } });
  const { secret } = (await setup.json()) as { secret: string };
  const enabled = await request.post(`${E2E.webUrl}/api/auth/mfa/enable`, { data: { mfaToken, code: authenticator.generate(secret) } });
  if (enabled.status() !== 200) throw new Error(`TOTP enrolment failed ${enabled.status()}: ${await enabled.text()}`);
  return { id: user.id, email, password, totpSecret: secret, cookie: cookieHeaderFrom(setCookies(enabled.headersArray())) };
}

/** Puts an account's session cookies into a browser context (so page tests start signed in). */
export async function signInContext(context: BrowserContext, account: Account, url = E2E.webUrl): Promise<void> {
  const { hostname } = new URL(url);
  await context.addCookies(
    account.cookie.split('; ').map((pair) => {
      const i = pair.indexOf('=');
      const name = pair.slice(0, i);
      return { name, value: pair.slice(i + 1), domain: hostname, path: name === 'bb_rt' ? '/api/auth' : '/', httpOnly: true, secure: true, sameSite: 'Lax' as const };
    }),
  );
}
