import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Queue, QueueEvents, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { ENV, type Env } from '../config/env.module';
import { QueueService } from '../queue/queue.service';

const QUEUE = 'custom-outlines';

export interface WorkerResult {
  step: 'scan' | 'convert';
  uploadId: string;
  conversionJobId?: string;
  status: string;
  [k: string]: unknown;
}

export type ResultHandler = (result: WorkerResult) => Promise<void>;
export type FailureHandler = (data: { step: string; uploadId: string; conversionJobId?: string }, reason: string) => Promise<void>;

/**
 * The `custom-outlines` queue from the API side: enqueue (validated through QueueService and the contract),
 * read progress for CUS-6, and receive the Python worker's results through QueueEvents. Results are applied
 * idempotently, so several API instances hearing the same event is harmless; `reconcile` picks up anything
 * missed while the API was down. Off in tests (they call the pipeline directly).
 */
@Injectable()
export class CustomQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(CustomQueueService.name);
  private connection: IORedis | null = null;
  private queue: Queue | null = null;
  private events: QueueEvents | null = null;
  private onResult: ResultHandler | null = null;
  private onFailure: FailureHandler | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly queues: QueueService,
  ) {}

  register(onResult: ResultHandler, onFailure: FailureHandler): void {
    this.onResult = onResult;
    this.onFailure = onFailure;
  }

  private q(): Queue {
    if (!this.queue) {
      this.connection ??= new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      this.queue = new Queue(QUEUE, { connection: this.connection });
    }
    return this.queue;
  }

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    this.events = new QueueEvents(QUEUE, { connection: new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null }) });
    this.events.on('completed', ({ jobId, returnvalue }) => void this.completed(jobId, returnvalue));
    this.events.on('failed', ({ jobId, failedReason }) => void this.failed(jobId, failedReason));
    this.events.on('error', (e) => this.log.warn(`queue events: ${String(e)}`));
  }

  async onModuleDestroy(): Promise<void> {
    await this.events?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    await this.connection?.quit().catch(() => undefined);
  }

  /** Job ids are deterministic so reconcile can find them: scan-{uploadId}, convert-{jobId}-{attempt}. */
  async enqueueScan(uploadId: string, params: Record<string, unknown>): Promise<void> {
    await this.queues.enqueue('custom-outlines', { step: 'scan', uploadId, params }, { jobId: `scan-${uploadId}`, attempts: 3, backoff: { type: 'fixed', delay: 2000 } });
  }

  async enqueueConvert(uploadId: string, conversionJobId: string, attempt: number, params: Record<string, unknown>): Promise<void> {
    await this.queues.enqueue('custom-outlines', { step: 'convert', uploadId, conversionJobId, params }, { jobId: `convert-${conversionJobId}-${attempt}`, attempts: 3, backoff: { type: 'fixed', delay: 2000 } });
  }

  async progress(conversionJobId: string, attempt: number): Promise<{ state: string; progress: number } | null> {
    if (this.env.NODE_ENV === 'test') return null;
    try {
      const job = await this.q().getJob(`convert-${conversionJobId}-${attempt}`);
      if (!job) return null;
      return { state: await job.getState(), progress: typeof job.progress === 'number' ? job.progress : 0 };
    } catch {
      return null;
    }
  }

  async workersOnline(): Promise<number> {
    try {
      return (await this.q().getWorkers()).length;
    } catch {
      return 0;
    }
  }

  /** Re-apply results of finished jobs the API may have missed. */
  async lookup(jobId: string): Promise<{ state: string; result: WorkerResult | null; failedReason?: string; data?: Job['data'] } | null> {
    const job = await this.q().getJob(jobId).catch(() => undefined);
    if (!job) return null;
    const state = await job.getState();
    return { state, result: state === 'completed' ? (parse(job.returnvalue) as WorkerResult | null) : null, failedReason: job.failedReason, data: job.data };
  }

  private async completed(jobId: string, returnvalue: unknown): Promise<void> {
    const result = parse(returnvalue) as WorkerResult | null;
    if (!result || !this.onResult) return;
    try {
      await this.onResult(result);
    } catch (e) {
      this.log.error(`applying result of ${jobId}: ${String(e)}`);
    }
  }

  private async failed(jobId: string, reason: string): Promise<void> {
    try {
      const job = await this.q().getJob(jobId);
      if (!job || !this.onFailure) return;
      if (job.attemptsMade < (job.opts.attempts ?? 1)) return; // BullMQ will retry it
      await this.onFailure(job.data as { step: string; uploadId: string; conversionJobId?: string }, reason);
    } catch (e) {
      this.log.error(`handling failure of ${jobId}: ${String(e)}`);
    }
  }
}

function parse(v: unknown): unknown {
  if (typeof v !== 'string') return v ?? null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}
