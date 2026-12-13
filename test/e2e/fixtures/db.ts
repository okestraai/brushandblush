import { PrismaClient } from '@prisma/client';
import { E2E } from './env';

/**
 * Direct DB access for fixtures that have no public API (staff accounts, canary designs, uploads).
 * Uses the root workspace's generated Prisma client, pointed at the compose dev DB.
 * Rule: create only rows tagged with the run ID; never update or delete seeded rows.
 */
let client: PrismaClient | undefined;
export function db(): PrismaClient {
  client ??= new PrismaClient({ datasources: { db: { url: E2E.databaseUrl } } });
  return client;
}
export async function closeDb(): Promise<void> {
  await client?.$disconnect();
  client = undefined;
}
