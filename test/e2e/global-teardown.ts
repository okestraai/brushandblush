import { db, closeDb } from './fixtures/db';
import { deleteCanaries } from './fixtures/canaries';
import { RUN_EMAIL_PREFIX, runId } from './fixtures/run';

/** Removes exactly the rows this run created (canary designs, then users with the run's email prefix). */
export default async function globalTeardown(): Promise<void> {
  const id = runId();
  try {
    const designs = await deleteCanaries(id);
    // One by one: staff users who wrote audit rows can't be deleted today (review-M1 M1-F03b); keep going.
    const rows = await db().user.findMany({ where: { email: { startsWith: RUN_EMAIL_PREFIX(id) } }, select: { id: true } });
    let removed = 0;
    for (const row of rows) {
      await db().user.delete({ where: { id: row.id } }).then(() => removed++, () => undefined);
    }
    const users = { count: removed, left: rows.length - removed };
    console.log(`e2e teardown ${id}: ${designs} canary designs, ${users.count} users removed, ${users.left} left (M1-F03)`);
  } finally {
    await closeDb();
  }
}
