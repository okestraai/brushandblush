import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import IORedis from 'ioredis';

/**
 * Brings the TEST database (`brushblush_test`, never the dev one) up to the checked-in migrations with
 * `prisma migrate deploy`. Nothing is dropped or flushed: every test uses unique emails / addresses and
 * the seed is idempotent, so the suite passes on a fresh or a reused test database. To start from empty,
 * recreate the test database yourself (e.g. `docker compose down -v && npm run db:up`).
 */
export default async function setup(): Promise<void> {
  const dbUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://bb:bb_dev_password@localhost:5544/brushblush_test?schema=public';
  if (!/brushblush_test/.test(dbUrl)) throw new Error(`Refusing to run tests against a non-test database: ${dbUrl}`);
  const redisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6390/15';

  const redis = new IORedis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, retryStrategy: () => null });
  try {
    await redis.connect();
    await redis.ping();
  } catch (e) {
    throw new Error(`Redis not reachable at ${redisUrl}. Run \`npm run db:up\` first. (${String(e)})`);
  } finally {
    redis.disconnect();
  }

  const root = join(__dirname, '..');
  try {
    execFileSync(process.execPath, [join(root, 'scripts', 'bin.cjs'), 'prisma', 'migrate', 'deploy'], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: dbUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
      stdio: 'pipe',
    });
  } catch (e) {
    const err = e as { stderr?: Buffer; stdout?: Buffer };
    throw new Error(`Could not migrate the test database. Is Postgres up (\`npm run db:up\`)?\n${err.stderr?.toString() ?? ''}${err.stdout?.toString() ?? ''}`);
  }
}
