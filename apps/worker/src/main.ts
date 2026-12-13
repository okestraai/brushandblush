import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { loadEnv } from '@bb/config';
import type { QueueName } from '@bb/contracts';
import { configureRelay, handlers } from './handlers';

/** Node BullMQ consumer. The `imaging` queue is consumed by apps/imaging (Python), not here. */
async function main(): Promise<void> {
  const env = loadEnv();
  configureRelay({ apiUrl: env.API_INTERNAL_URL, secret: env.INTERNAL_JOB_SECRET });
  const connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const workers = (Object.keys(handlers) as QueueName[]).map(
    (name) =>
      new Worker(name, async (job) => handlers[name]!(job.data, { attempt: job.attemptsMade + 1, maxAttempts: job.opts.attempts ?? 1 }), { connection, concurrency: 4 })
        .on('failed', (job, err) => console.error(`[worker:${name}] job ${job?.id} failed: ${err.message}`))
        .on('ready', () => console.log(`[worker:${name}] ready`)),
  );
  const shutdown = async () => {
    await Promise.all(workers.map((w) => w.close()));
    await connection.quit();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
