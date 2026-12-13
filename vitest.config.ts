import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * One vitest run for the monorepo. SWC (not esbuild) transpiles so NestJS gets decorator metadata.
 * API tests run against the compose Postgres (database `brushblush_test`, reset in globalSetup) and
 * Redis db 15, never against dev data. Start them first: `npm run db:up`.
 * Two projects: `node` (packages, api, worker) and `packages/ui` (jsdom, its own config).
 */
const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://bb:bb_dev_password@localhost:5544/brushblush_test?schema=public';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' }, jsc: { target: 'es2022', parser: { syntax: 'typescript', decorators: true }, transform: { legacyDecorator: true, decoratorMetadata: true } } })],
  resolve: {
    alias: {
      '@bb/contracts': fileURLToPath(new URL('./packages/contracts/src/index.ts', import.meta.url)),
      '@bb/config': fileURLToPath(new URL('./packages/config/src/index.ts', import.meta.url)),
    },
  },
  test: {
    // DB-backed suites share one test database; run files one at a time (root-level option).
    fileParallelism: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
    globals: true,
    environment: 'node',
    include: ['packages/*/src/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'apps/*/src/**/*.test.ts', 'pipeline/test/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', 'packages/ui/**'],
    globalSetup: ['./test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DB,
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6390/15',
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_DIR: '.data/test-storage',
      EMAIL_DRIVER: 'mock',
      PAYMENT_DRIVER: 'mock',
      BCRYPT_ROUNDS: '4',
      GOOGLE_SIGNIN_ENABLED: 'true',
      GOOGLE_CLIENT_ID: 'test-google-client',
      APPLE_SIGNIN_ENABLED: 'false',
      OAUTH_STUB_VERIFIER: 'true',
      COOKIE_SECURE: 'true',
      API_PUBLIC_URL: 'http://127.0.0.1:4999',
      // Suites sign up many accounts from loopback; the sign-up limiter (M1-F11) and the refresh grace window
      // (M1-F13) are exercised with their own values in apps/api/test/m1-review-fixes.e2e.test.ts.
      SIGNUP_MAX_PER_ADDRESS: '100000',
      REFRESH_REUSE_GRACE_SECONDS: '0',
    },
        },
      },
      // Design system tests (jsdom), owned by ux-designer.
      'packages/ui/vitest.config.ts',
    ],
  },
});
