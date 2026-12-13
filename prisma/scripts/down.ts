/**
 * Roll back the most recent applied migration: runs its down.sql, then marks it rolled back in
 * Prisma's history so `prisma migrate deploy` re-applies it later. Every migration folder must
 * contain a down.sql (checked by apps/api/test/migrations.test.ts).
 *
 *   npm run db:down-migration            # roll back the latest
 *   npm run db:down-migration -- <name>  # must be the latest applied migration
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

const bin = join(__dirname, '..', '..', 'scripts', 'bin.cjs');

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const applied = await prisma.$queryRaw<Array<{ migration_name: string }>>`
      SELECT migration_name FROM _prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
      ORDER BY finished_at DESC LIMIT 1`;
    const latest = applied[0]?.migration_name;
    if (!latest) throw new Error('No applied migrations');
    const requested = process.argv[2];
    if (requested && requested !== latest) throw new Error(`Only the latest migration (${latest}) can be rolled back`);
    const downPath = join(__dirname, '..', 'migrations', latest, 'down.sql');
    if (!existsSync(downPath)) throw new Error(`${latest} has no down.sql`);
    // `prisma db execute` runs multi-statement SQL in one transaction-less batch against DATABASE_URL.
    execFileSync(process.execPath, [bin, 'prisma', 'db', 'execute', '--file', downPath, '--schema', join(__dirname, '..', 'schema.prisma')], { stdio: 'inherit' });
    await prisma.$executeRaw`DELETE FROM _prisma_migrations WHERE migration_name = ${latest}`;
    console.log(`Rolled back ${latest}`);
  } finally {
    await prisma.$disconnect();
  }
  try {
    execFileSync(process.execPath, [bin, 'prisma', 'migrate', 'status'], { stdio: 'inherit' });
  } catch {
    /* migrate status exits non-zero when a migration is pending, which is expected right after a rollback */
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
