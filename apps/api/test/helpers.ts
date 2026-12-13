import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { loadEnv, resetEnvCache } from '@bb/config';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { EMAIL_SENDER, MockEmailSender } from '../src/providers/email/email-sender';

export interface TestApp {
  app: INestApplication;
  http: () => ReturnType<typeof request>;
  prisma: PrismaService;
  email: MockEmailSender;
  close: () => Promise<void>;
}

/** Boots the real AppModule with the real HTTP stack (cookies, guards, filters) against the test DB. */
export async function createTestApp(): Promise<TestApp> {
  resetEnvCache();
  const env = loadEnv();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true, logger: ['error'] });
  configureApp(app, env);
  await app.init();
  return {
    app,
    http: () => request(app.getHttpServer()),
    prisma: app.get(PrismaService),
    email: app.get<MockEmailSender>(EMAIL_SENDER),
    close: () => app.close(),
  };
}

export interface ParsedCookie {
  name: string;
  value: string;
  attrs: Record<string, string | true>;
}

/** Parses Set-Cookie headers. Supertest's cookie jar drops Secure cookies over http, so tests carry them by hand. */
export function parseSetCookies(header: string[] | string | undefined): Record<string, ParsedCookie> {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const out: Record<string, ParsedCookie> = {};
  for (const raw of list) {
    const [pair, ...rest] = raw.split(';').map((s) => s.trim());
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq);
    const attrs: Record<string, string | true> = {};
    for (const a of rest) {
      const i = a.indexOf('=');
      if (i === -1) attrs[a.toLowerCase()] = true;
      else attrs[a.slice(0, i).toLowerCase()] = a.slice(i + 1);
    }
    out[name] = { name, value: decodeURIComponent(pair.slice(eq + 1)), attrs };
  }
  return out;
}

export function cookieHeader(cookies: Record<string, ParsedCookie>, ...names: string[]): string {
  return names
    .filter((n) => cookies[n] && cookies[n].value)
    .map((n) => `${n}=${encodeURIComponent(cookies[n].value)}`)
    .join('; ');
}

let counter = 0;
export const uniqueEmail = (prefix = 'user') => `${prefix}.${Date.now()}.${++counter}@example.test`;
/** Distinct client address per test so the login limiter's per-address buckets don't interfere. */
export const uniqueIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${(++counter % 250) + 1}`;
