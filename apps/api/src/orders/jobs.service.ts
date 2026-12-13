import { Inject, Injectable, Logger } from '@nestjs/common';
import type { JobPayload, QueueName } from '@bb/contracts';
import type { JobsOptions } from 'bullmq';
import { ENV, type Env } from '../config/env.module';
import { QueueService } from '../queue/queue.service';

export interface RecordedJob {
  queue: QueueName;
  payload: unknown;
  opts?: JobsOptions;
}

/**
 * Commerce's enqueue seam. In production/dev it puts jobs on BullMQ (the worker relays them back to the API's
 * internal job runner). In tests it only records them, so suites can run them deterministically with
 * `JobRunner.runRecorded()` instead of waiting on Redis and a worker.
 * Enqueue failures never fail the caller (a paid order must be recorded even if Redis blips); they are logged.
 */
@Injectable()
export class JobsService {
  private readonly logger = new Logger('JobsService');
  readonly recorded: RecordedJob[] = [];

  constructor(
    private readonly queue: QueueService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async enqueue<Q extends QueueName>(name: Q, payload: JobPayload<Q>, opts?: JobsOptions): Promise<void> {
    if (this.env.NODE_ENV === 'test') {
      this.recorded.push({ queue: name, payload, opts });
      return;
    }
    try {
      await this.queue.enqueue(name, payload, opts);
    } catch (e) {
      this.logger.error(`could not enqueue ${name}: ${String(e)}`);
    }
  }

  /** Tests: take every recorded job (FIFO). */
  take(): RecordedJob[] {
    return this.recorded.splice(0, this.recorded.length);
  }
}
