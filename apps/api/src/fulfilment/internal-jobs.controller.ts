import { timingSafeEqual } from 'node:crypto';
import { Body, Controller, Headers, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { ENV, type Env } from '../config/env.module';
import { ApiException } from '../common/api-exception';
import { ZodPipe } from '../common/zod.pipe';
import { JobRunner, isCommerceQueue } from './job-runner.service';
import { PrintFilesService } from './print-files.service';

const RunJob = z.object({ payload: z.unknown(), attempt: z.number().int().min(1).default(1) });
const DeadLetter = z.object({ queue: z.string().min(1).max(60), payload: z.unknown(), error: z.string().max(2000), attempts: z.number().int().min(0) });

/**
 * Worker relay (DECISIONS): the Node worker posts each commerce job here with the shared secret. 503 asks BullMQ
 * to retry later. Not reachable without INTERNAL_JOB_SECRET; nginx does not route /api/internal publicly.
 */
@Controller('internal')
export class InternalJobsController {
  constructor(
    private readonly runner: JobRunner,
    private readonly printFiles: PrintFilesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private check(secret: string | undefined): void {
    const a = Buffer.from(secret ?? '');
    const b = Buffer.from(this.env.INTERNAL_JOB_SECRET);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Not found');
  }

  /** Custom outline print-file retention (custom lane's sweep / a cron calls this daily). */
  @Post('maintenance/purge-custom-print-files')
  @HttpCode(200)
  purgeCustom(@Headers('x-bb-internal') secret: string | undefined) {
    this.check(secret);
    return this.printFiles.purgeCustomPrintFiles();
  }

  @Post('jobs/dead-letter')
  @HttpCode(200)
  deadLetter(@Headers('x-bb-internal') secret: string | undefined, @Body(new ZodPipe(DeadLetter)) body: z.infer<typeof DeadLetter>) {
    this.check(secret);
    return this.runner.deadLetter(body.queue, body.payload, body.error, body.attempts);
  }

  @Post('jobs/:queue')
  @HttpCode(200)
  async run(@Headers('x-bb-internal') secret: string | undefined, @Param('queue') queue: string, @Body(new ZodPipe(RunJob)) body: z.infer<typeof RunJob>) {
    this.check(secret);
    if (!isCommerceQueue(queue)) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Unknown queue');
    const outcome = await this.runner.run(queue, body.payload, body.attempt);
    if (outcome.retry) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'retry_later', outcome.detail ?? 'Retry later');
    return { ok: true, detail: outcome.detail ?? null };
  }
}
