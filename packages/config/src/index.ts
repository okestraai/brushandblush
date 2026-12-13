import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

/**
 * The single typed environment for every Node service (api, worker, seed, tests).
 *
 * Rules (PRD-review §2, "don't copy the 150-key shared .env"):
 *  - every key is declared here with a type and, where safe, a dev default;
 *  - secrets have dev defaults so `npm install && docker compose up` works, but production refuses
 *    to boot while any secret still holds its dev value;
 *  - runtime-tunable business switches do NOT live here; they live in the settings registry
 *    (`@bb/contracts` settings) and the `app_settings` table, so admins change them without a deploy.
 */

const DEV_SECRET = 'dev-only-secret-change-me-0123456789abcdef';

const bool = (fallback: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => {
      if (v === undefined || v === '') return fallback;
      if (typeof v === 'boolean') return v;
      return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
    });

const int = (fallback: number) => z.coerce.number().int().nonnegative().default(fallback);

const list = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    // ── API process ──────────────────────────────────────────────────────────
    API_PORT: int(4000),
    /** Comma-separated origins allowed to call the API with credentials (web + admin dev servers). */
    CORS_ORIGINS: list('http://localhost:5180,http://localhost:5181'),
    TRUST_PROXY_HOPS: int(1),

    // ── Datastores (Brush & Blush only; never the DocuIntelli database) ───────
    DATABASE_URL: z.string().url().default('postgresql://bb:bb_dev_password@localhost:5544/brushblush?schema=public'),
    REDIS_URL: z.string().default('redis://localhost:6390/0'),

    PUBLIC_URL: z.string().url().default('http://localhost:5180'),
    ADMIN_URL: z.string().url().default('http://localhost:5181'),

    // ── Auth ─────────────────────────────────────────────────────────────────
    JWT_ACCESS_SECRET: z.string().min(32).default(DEV_SECRET + '-access'),
    JWT_REFRESH_SECRET: z.string().min(32).default(DEV_SECRET + '-refresh'),
    JWT_MFA_SECRET: z.string().min(32).default(DEV_SECRET + '-mfa'),
    /** AES-256-GCM key material for TOTP secrets at rest. */
    MFA_ENC_KEY: z.string().min(32).default(DEV_SECRET + '-mfa-enc'),
    ACCESS_TOKEN_TTL_SECONDS: int(900),
    REFRESH_TOKEN_TTL_DAYS: int(30),
    ADMIN_REFRESH_TOKEN_TTL_HOURS: int(12),
    MFA_CHALLENGE_TTL_SECONDS: int(300),
    MAGIC_LINK_TTL_MINUTES: int(15),
    BCRYPT_ROUNDS: int(12),
    COOKIE_SECURE: bool(true),
    COOKIE_DOMAIN: z.string().optional(),
    TOTP_ISSUER: z.string().default('Brush & Blush Admin'),

    GOOGLE_SIGNIN_ENABLED: bool(false),
    GOOGLE_CLIENT_ID: z.string().default(''),
    APPLE_SIGNIN_ENABLED: bool(false),
    APPLE_CLIENT_ID: z.string().default(''),
    /** Dev/test only: accept `dev:<sub>:<email>` as an ID token instead of verifying with Google/Apple. */
    OAUTH_STUB_VERIFIER: bool(false),

    LOGIN_MAX_FAILS_PER_PAIR: int(10),
    LOGIN_MAX_FAILS_PER_ACCOUNT: int(100),
    LOGIN_MAX_FAILS_PER_ADDRESS: int(100),
    LOGIN_WINDOW_SECONDS: int(900),
    MAGIC_LINK_MAX_PER_EMAIL: int(5),

    // ── Providers ────────────────────────────────────────────────────────────
    PAYMENT_DRIVER: z.enum(['mock', 'stripe']).default('mock'),
    STRIPE_SECRET_KEY: z.string().default(''),
    STRIPE_WEBHOOK_SECRET: z.string().default(''),
    FULFILMENT_DRIVER: z.enum(['mock']).default('mock'),
    IMAGE_GENERATOR_DRIVER: z.enum(['mock']).default('mock'),
    /** MOD-8 / MOD-9 vendors. Custom outlines cannot be switched on in production while either is `mock`. */
    CONTENT_CLASSIFIER_DRIVER: z.enum(['mock']).default('mock'),
    HASH_MATCHER_DRIVER: z.enum(['mock']).default('mock'),

    EMAIL_DRIVER: z.enum(['mock', 'smtp']).default('mock'),
    EMAIL_FROM: z.string().default('Brush & Blush <hello@brushandblush.local>'),
    MAIL_OUTBOX_DIR: z.string().default('.data/mail'),
    SMTP_HOST: z.string().default(''),
    SMTP_PORT: int(587),
    SMTP_USER: z.string().default(''),
    SMTP_PASS: z.string().default(''),

    STORAGE_DRIVER: z.enum(['local', 'azure']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('.data/storage'),
    /** HMAC key for the local driver's signed URLs. */
    STORAGE_SIGNING_SECRET: z.string().min(32).default(DEV_SECRET + '-storage'),
    AZURE_STORAGE_CONNECTION_STRING: z.string().default(''),
    /** Public base URL the API uses when signing local-driver URLs. */
    API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),

    // ── Seed ─────────────────────────────────────────────────────────────────
    SEED_OWNER_EMAIL: z.string().email().default('owner@brushandblush.local'),
    SEED_OWNER_PASSWORD: z.string().min(12).default('change-me-owner-password'),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.NODE_ENV !== 'production') return;
    const secrets = [
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'JWT_MFA_SECRET',
      'MFA_ENC_KEY',
      'STORAGE_SIGNING_SECRET',
    ] as const;
    for (const key of secrets) {
      if (cfg[key].startsWith(DEV_SECRET)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'dev default secret used in production' });
      }
    }
    if (cfg.OAUTH_STUB_VERIFIER) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['OAUTH_STUB_VERIFIER'], message: 'stub OAuth verifier is not allowed in production' });
    }
    if (!cfg.COOKIE_SECURE) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['COOKIE_SECURE'], message: 'cookies must be Secure in production' });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Walk up from `start` to the monorepo root (the package.json that declares workspaces). */
export function findRepoRoot(start: string = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        const json = JSON.parse(readFileSync(pkg, 'utf8')) as { workspaces?: unknown };
        if (json.workspaces) return dir;
      } catch {
        /* keep walking */
      }
    }
    const parent = dirname(dir);
    if (parent === dir) return resolve(start);
    dir = parent;
  }
}

/** Parse an env source. Throws one readable error listing every bad key. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}

let cached: Env | undefined;

/**
 * Load `.env` from the repo root (fill-only: real environment variables always win), validate, cache.
 * Relative paths (MAIL_OUTBOX_DIR, STORAGE_LOCAL_DIR) are resolved against the repo root.
 */
export function loadEnv(): Env {
  if (cached) return cached;
  const root = findRepoRoot();
  loadDotenv({ path: join(root, '.env') });
  const parsed = parseEnv(process.env);
  cached = {
    ...parsed,
    MAIL_OUTBOX_DIR: resolve(root, parsed.MAIL_OUTBOX_DIR),
    STORAGE_LOCAL_DIR: resolve(root, parsed.STORAGE_LOCAL_DIR),
  };
  return cached;
}

/** Tests only: forget the cached env so a changed process.env is re-read. */
export function resetEnvCache(): void {
  cached = undefined;
}
