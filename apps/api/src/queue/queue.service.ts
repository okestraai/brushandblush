import { Global, Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { Queue, type JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { JOB_SCHEMAS, type JobPayload, type QueueName } from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';

/**
 * BullMQ producer. Payloads are validated against the shared contract before they reach Redis, so a
 * worker (Node or the Python imaging worker) never receives a malformed job. Queues open lazily.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private connection: IORedis | null = null;
  private readonly queues = new Map<QueueName, Queue>();

  constructor(@Inject(ENV) private readonly env: Env) {}

  private queue(name: QueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      this.connection ??= new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      q = new Queue(name, {
        connection: this.connection,
        defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: 1000, removeOnFail: 5000 },
      });
      this.queues.set(name, q);
    }
    return q;
  }

  async enqueue<Q extends QueueName>(name: Q, payload: JobPayload<Q>, opts?: JobsOptions): Promise<string> {
    const data = JOB_SCHEMAS[name].parse(payload);
    const job = await this.queue(name).add(name, data, opts);
    return job.id!;
  }

  async counts(name: QueueName): Promise<Record<string, number>> {
    return this.queue(name).getJobCounts();
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
    await this.connection?.quit().catch(() => undefined);
  }
}

@Global()
@Module({ providers: [QueueService], exports: [QueueService] })
export class QueueModule {}
