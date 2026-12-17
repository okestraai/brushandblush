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
/** Dev default for the seeded owner. Production refuses it and the seed never uses it there (M1-F01b). */
export const DEFAULT_SEED_OWNER_PASSWORD = 'change-me-owner-password';

/** Hostnames that must never appear in production URLs or CORS origins (M1-F01e/f). */
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1', 'azurite', 'host.docker.internal'];
function isLocalOrInsecureUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol !== 'https:' || LOCAL_HOSTS.includes(u.hostname) || u.hostname.endsWith('.local') || u.hostname.endsWith('.localhost');
  } catch {
    return true;
  }
}
/** `DefaultEndpointsProtocol=http` or any `...Endpoint=http://` part (Azurite) = plain HTTP storage (M1-F01g). */
function azureConnectionIsInsecure(conn: string): boolean {
  const parts = conn.split(';').map((p) => p.trim()).filter(Boolean);
  for (const p of parts) {
    const i = p.indexOf('=');
    const key = p.slice(0, i).toLowerCase();
    const value = p.slice(i + 1);
    if (key === 'defaultendpointsprotocol' && value.toLowerCase() !== 'https') return true;
    if (key === 'usedevelopmentstorage' && value.toLowerCase() === 'true') return true;
    if (key.endsWith('endpoint') && isLocalOrInsecureUrl(value)) return true;
    if (key === 'accountname' && value === 'devstoreaccount1') return true;
  }
  return false;
}
/** Express `trust proxy` values that trust every peer, so any client could forge X-Forwarded-For (M1-F06). */
function trustsEveryone(entries: string[]): boolean {
  return entries.some((e) => ['true', '*', '0.0.0.0/0', '::/0'].includes(e.toLowerCase()) || /^\d+$/.test(e));
}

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
    /**
     * M1-F06: peers whose X-Forwarded-For is believed (Express `trust proxy` list: IPs, CIDRs or the names
     * loopback / linklocal / uniquelocal). Requests from any other peer are keyed on the socket address, so a
     * client hitting the API port directly cannot pick its own rate-limit bucket. Production: the nginx address(es)
     * only; nginx restores the client address from CF-Connecting-IP (see DECISIONS "Client address").
     * Hop counts and "true" are refused in production because they trust whoever connects.
     */
    TRUST_PROXY: list('loopback'),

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
    /** M1-F11 (NFR-6): sign-ups per client address per SIGNUP_WINDOW_SECONDS. */
    SIGNUP_MAX_PER_ADDRESS: int(10),
    SIGNUP_WINDOW_SECONDS: int(3600),
    /**
     * M1-F13: a refresh token rotated less than this many seconds ago may be presented once more (a second tab
     * refreshing at the same moment) and gets a sibling token instead of revoking the family. 0 = strict.
     */
    REFRESH_REUSE_GRACE_SECONDS: int(20),

    // ── Providers ────────────────────────────────────────────────────────────
    /** `none`: no payment account connected yet (pre-launch). The store runs; checkout stays closed and payment webhooks are refused. */
    PAYMENT_DRIVER: z.enum(['none', 'mock', 'stripe']).default('mock'),
    STRIPE_SECRET_KEY: z.string().default(''),
    STRIPE_WEBHOOK_SECRET: z.string().default(''),
    /** commerce: Stripe Tax calculations for the pre-payment total (CHK-4). Off = placeholder tax table. */
    STRIPE_TAX_ENABLED: bool(true),
    /** commerce (FUL-3): HMAC key the fulfilment partner signs status webhooks with. */
    FULFILMENT_WEBHOOK_SECRET: z.string().min(16).default(DEV_SECRET + '-fulfilment'),
    /**
     * commerce (FUL-1, DIG-2): `imaging` (default) renders print files through apps/imaging `render_print_file` (vector PDF +
     * 300 DPI PNG from the SVG master); `stub` renders a vector PDF in-process with no PNG (tests only; production refuses it).
     */
    PRINT_RENDERER: z.enum(['imaging', 'stub']).default('imaging'),
    /** commerce: the worker relays email/fulfilment/print-file jobs to the API's internal job runner. */
    API_INTERNAL_URL: z.string().url().default('http://localhost:4000'),
    INTERNAL_JOB_SECRET: z.string().min(32).default(DEV_SECRET + '-internal-jobs'),
    /** commerce: where support alerts go (dead letters, print-file rejections, problem reports). */
    SUPPORT_EMAIL: z.string().email().default('support@brushandblush.local'),
    FULFILMENT_DRIVER: z.enum(['mock']).default('mock'),
    /**
     * M1-F01: production refuses FULFILMENT_DRIVER=mock unless this is true. No fulfilment partner exists yet
     * (DECISIONS: fulfilment partner is a mock), so launch needs a deliberate, visible opt-in; remove it when the
     * partner driver lands.
     */
    ALLOW_MOCK_FULFILMENT: bool(false),
    /**
     * Catalog image generation for the seeding pipeline (DECISIONS: Higgsfield first, Together fallback).
     * `mock` = deterministic placeholder line art (dev/test); `higgsfield` or `together` = that provider only;
     * `fallback` = the providers in the IMAGE_PROVIDER_ORDER setting. Customer photos never go to any of them.
     */
    IMAGE_GENERATOR_DRIVER: z.enum(['mock', 'higgsfield', 'together', 'fallback']).default('mock'),
    /** Text LLM (DECISIONS 2026-12-13: Together AI). `mock` in dev/test; the model name is the LLM_MODEL setting. */
    LLM_DRIVER: z.enum(['mock', 'together']).default('mock'),
    /** Secret: never logged, never stored in settings. */
    TOGETHER_API_KEY: z.string().default(''),
    TOGETHER_BASE_URL: z.string().url().default('https://api.together.xyz'),
    /** Image generation (DECISIONS: Higgsfield first, Together fallback). Secrets: never logged. */
    HIGGSFIELD_KEY_ID: z.string().default(''),
    HIGGSFIELD_KEY_SECRET: z.string().default(''),
    HIGGSFIELD_BASE_URL: z.string().url().default('https://api.higgsfield.ai'),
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
    /**
     * Browser-reachable blob endpoint used in signed URLs when the API reaches storage on an internal host
     * (compose: API talks to http://azurite:10000/devstoreaccount1, browsers need http://localhost:10010/devstoreaccount1).
     * Empty = use the connection string's endpoint. SAS signatures cover the path, not the host, so rewriting is safe.
     */
    AZURE_STORAGE_PUBLIC_ENDPOINT: z.string().default(''),
    /** Public base URL the API uses when signing local-driver URLs. */
    API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
    /** Built storefront index.html the API injects head tags into (SEO, DECISIONS D2). Relative to the repo root. */
    WEB_INDEX_HTML: z.string().default('apps/web/dist/index.html'),

    // ── Seed ─────────────────────────────────────────────────────────────────
    SEED_OWNER_EMAIL: z.string().email().default('owner@brushandblush.local'),
    SEED_OWNER_PASSWORD: z.string().min(12).default(DEFAULT_SEED_OWNER_PASSWORD),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.NODE_ENV !== 'production') return;
    if (cfg.PRINT_RENDERER !== 'imaging') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['PRINT_RENDERER'], message: 'production prints only from apps/imaging (PRINT_RENDERER=imaging)' });
    const secrets = [
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'JWT_MFA_SECRET',
      'MFA_ENC_KEY',
      'STORAGE_SIGNING_SECRET',
      'FULFILMENT_WEBHOOK_SECRET',
      'INTERNAL_JOB_SECRET',
    ] as const;
    for (const key of secrets) {
      if (cfg[key].startsWith(DEV_SECRET)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'dev default secret used in production' });
      }
    }
    if (cfg.OAUTH_STUB_VERIFIER) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['OAUTH_STUB_VERIFIER'], message: 'stub OAuth verifier is not allowed in production' });
    }
    if (cfg.PAYMENT_DRIVER === 'stripe' && (!cfg.STRIPE_SECRET_KEY || !cfg.STRIPE_WEBHOOK_SECRET)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['STRIPE_SECRET_KEY'], message: 'PAYMENT_DRIVER=stripe needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET' });
    }
    if (!cfg.COOKIE_SECURE) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['COOKIE_SECURE'], message: 'cookies must be Secure in production' });
    }
    if (cfg.LLM_DRIVER === 'together' && !cfg.TOGETHER_API_KEY) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['TOGETHER_API_KEY'], message: 'required when LLM_DRIVER=together' });
    }

    // ── M1-F01: no mocks, dev credentials or local endpoints in production ────
    const refuse = (key: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message });
    // F01a: the mock's webhook secret is a public constant, so anyone could forge a paid order.
    if (cfg.PAYMENT_DRIVER === 'mock') refuse('PAYMENT_DRIVER', 'mock payments are not allowed in production (forgeable webhooks)');
    // F01h: webhooks must be verifiable.
    if (cfg.PAYMENT_DRIVER === 'stripe' && !cfg.STRIPE_WEBHOOK_SECRET) refuse('STRIPE_WEBHOOK_SECRET', 'required when PAYMENT_DRIVER=stripe');
    // F01c
    if (cfg.EMAIL_DRIVER === 'mock') refuse('EMAIL_DRIVER', 'mock email is not allowed in production (mail would be written to disk)');
    if (cfg.EMAIL_DRIVER === 'smtp' && !cfg.SMTP_HOST) refuse('SMTP_HOST', 'required when EMAIL_DRIVER=smtp');
    // F01d / F01g
    if (cfg.STORAGE_DRIVER === 'local') refuse('STORAGE_DRIVER', 'local storage is not allowed in production');
    if (cfg.STORAGE_DRIVER === 'azure' && !cfg.AZURE_STORAGE_CONNECTION_STRING) refuse('AZURE_STORAGE_CONNECTION_STRING', 'required when STORAGE_DRIVER=azure');
    if (cfg.AZURE_STORAGE_CONNECTION_STRING && azureConnectionIsInsecure(cfg.AZURE_STORAGE_CONNECTION_STRING)) {
      refuse('AZURE_STORAGE_CONNECTION_STRING', 'storage must use https and a real account (no Azurite / http endpoints)');
    }
    if (cfg.AZURE_STORAGE_PUBLIC_ENDPOINT && isLocalOrInsecureUrl(cfg.AZURE_STORAGE_PUBLIC_ENDPOINT)) {
      refuse('AZURE_STORAGE_PUBLIC_ENDPOINT', 'must be an https, non-local URL in production');
    }
    // Other provider mocks. Fulfilment has no partner yet, so it needs an explicit, documented opt-in.
    if (cfg.FULFILMENT_DRIVER === 'mock' && !cfg.ALLOW_MOCK_FULFILMENT) {
      refuse('FULFILMENT_DRIVER', 'mock fulfilment needs ALLOW_MOCK_FULFILMENT=true in production (no partner connected)');
    }
    if (cfg.IMAGE_GENERATOR_DRIVER === 'mock') refuse('IMAGE_GENERATOR_DRIVER', 'mock image generation is not allowed in production');
    if ((cfg.IMAGE_GENERATOR_DRIVER === 'higgsfield' || cfg.IMAGE_GENERATOR_DRIVER === 'fallback') && (!cfg.HIGGSFIELD_KEY_ID || !cfg.HIGGSFIELD_KEY_SECRET)) {
      refuse('HIGGSFIELD_KEY_ID', `HIGGSFIELD_KEY_ID and HIGGSFIELD_KEY_SECRET are required when IMAGE_GENERATOR_DRIVER=${cfg.IMAGE_GENERATOR_DRIVER}`);
    }
    if ((cfg.IMAGE_GENERATOR_DRIVER === 'together' || cfg.IMAGE_GENERATOR_DRIVER === 'fallback') && !cfg.TOGETHER_API_KEY) {
      refuse('TOGETHER_API_KEY', `required when IMAGE_GENERATOR_DRIVER=${cfg.IMAGE_GENERATOR_DRIVER}`);
    }
    if (cfg.LLM_DRIVER === 'mock') refuse('LLM_DRIVER', 'mock LLM is not allowed in production');
    // F01b: the seed would create the owner with a publicly known password and no TOTP.
    if (cfg.SEED_OWNER_PASSWORD === DEFAULT_SEED_OWNER_PASSWORD) refuse('SEED_OWNER_PASSWORD', 'dev default owner password used in production');
    // F01e / F01f: links, CORS and signed URLs must point at the real https origins.
    for (const key of ['PUBLIC_URL', 'ADMIN_URL', 'API_PUBLIC_URL'] as const) {
      if (isLocalOrInsecureUrl(cfg[key])) refuse(key, 'must be an https, non-local URL in production');
    }
    if (cfg.CORS_ORIGINS.length === 0) refuse('CORS_ORIGINS', 'set the storefront and admin origins');
    for (const origin of cfg.CORS_ORIGINS) {
      if (origin === '*' || isLocalOrInsecureUrl(origin)) refuse('CORS_ORIGINS', `origin not allowed in production: ${origin}`);
    }
    // M1-F06: X-Forwarded-For is only believed from named proxies.
    if (trustsEveryone(cfg.TRUST_PROXY)) refuse('TRUST_PROXY', 'list the proxy addresses; hop counts and "true" trust any client');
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
  // PRINT_RENDERER defaults to the in-process stub only under NODE_ENV=test (suites run without the imaging worker).
  const withDefaults = source.PRINT_RENDERER === undefined && source.NODE_ENV === 'test' ? { ...source, PRINT_RENDERER: 'stub' } : source;
  const result = envSchema.safeParse(withDefaults);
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
    WEB_INDEX_HTML: resolve(root, parsed.WEB_INDEX_HTML),
  };
  return cached;
}

/** Tests only: forget the cached env so a changed process.env is re-read. */
export function resetEnvCache(): void {
  cached = undefined;
}
