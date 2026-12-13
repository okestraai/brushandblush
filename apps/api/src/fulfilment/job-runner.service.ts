import { Injectable, Logger } from '@nestjs/common';
import type { QueueName } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../orders/email.service';
import { FulfilmentService } from './fulfilment.service';
import { PrintFilesService, type JobOutcome } from './print-files.service';

/** Commerce queues the API runs itself. The Node worker relays BullMQ jobs here (DECISIONS: worker relay). */
export const COMMERCE_QUEUES = ['email', 'fulfilment', 'print-files'] as const satisfies readonly QueueName[];
export type CommerceQueue = (typeof COMMERCE_QUEUES)[number];

export function isCommerceQueue(q: string): q is CommerceQueue {
  return (COMMERCE_QUEUES as readonly string[]).includes(q);
}

@Injectable()
export class JobRunner {
  private readonly logger = new Logger('JobRunner');

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly fulfilment: FulfilmentService,
    private readonly printFiles: PrintFilesService,
  ) {}

  async run(queue: CommerceQueue, payload: unknown, attempt = 1): Promise<JobOutcome> {
    switch (queue) {
      case 'email': {
        const r = await this.email.send(payload);
        return { retry: false, detail: r.messageId };
      }
      case 'fulfilment':
        return this.fulfilment.handleJob(payload);
      case 'print-files':
        return this.printFiles.handleJob(payload, attempt);
    }
  }

  /** The worker gave up on a job after its final attempt: keep it for support (FUL-2). */
  async deadLetter(queue: string, payload: unknown, error: string, attempts: number): Promise<{ id: string }> {
    this.logger.error(`dead letter on ${queue}: ${error}`);
    const row = await this.prisma.deadLetterJob.create({ data: { queue, payload: (payload ?? {}) as object, error: error.slice(0, 1000), attempts } });
    return { id: row.id };
  }
}
