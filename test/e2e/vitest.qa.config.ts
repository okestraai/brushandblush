import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * QA findings suite (qa-safety-reviewer). NOT part of the root `npm test`: these tests encode
 * review findings and are expected to FAIL until the owning lane fixes them (see tasks/review-*.md).
 * When a finding is fixed, the owning lane moves the test next to its code (apps/api/test) so it
 * guards the fix in the main suite, and QA deletes it here.
 *
 * Run from the repo root:  node scripts/bin.cjs vitest run --config test/e2e/vitest.qa.config.ts
 * Same test DB / Redis db as the main suite (brushblush_test, redis db 15); never touches dev data.
 */
const root = fileURLToPath(new URL('../..', import.meta.url));
const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://bb:bb_dev_password@localhost:5544/brushblush_test?schema=public';

export default defineConfig({
  root,
  plugins: [swc.vite({ module: { type: 'es6' }, jsc: { target: 'es2022', parser: { syntax: 'typescript', decorators: true }, transform: { legacyDecorator: true, decoratorMetadata: true } } })],
  resolve: {
    alias: {
      '@bb/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)),
      '@bb/config': fileURLToPath(new URL('../../packages/config/src/index.ts', import.meta.url)),
    },
  },
  test: {
    name: 'qa',
    globals: true,
    environment: 'node',
    include: ['test/e2e/api/**/*.qa.test.ts'],
    fileParallelism: false,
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
    },
  },
});
