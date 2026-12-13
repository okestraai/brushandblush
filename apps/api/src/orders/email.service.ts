import { Inject, Injectable } from '@nestjs/common';
import { EmailJob } from '@bb/contracts';
import { EMAIL_SENDER, type EmailSender } from '../providers/email/email-sender';
import { JobsService } from './jobs.service';
import { renderEmail } from './email-templates';

/** ORD-2: order emails go through the `email` queue; the job runner renders and sends them. */
@Injectable()
export class EmailService {
  constructor(
    private readonly jobs: JobsService,
    @Inject(EMAIL_SENDER) private readonly sender: EmailSender,
  ) {}

  queue(template: string, to: string, data: Record<string, unknown>): Promise<void> {
    return this.jobs.enqueue('email', { template, to, data: JSON.parse(JSON.stringify(data)) as Record<string, unknown> });
  }

  /** Runs an `email` job. */
  async send(raw: unknown): Promise<{ messageId: string }> {
    const job = EmailJob.parse(raw);
    const { subject, text, html } = renderEmail(job.template, job.data);
    return this.sender.send({ to: job.to, subject, text, html, tag: job.template, meta: job.data });
  }
}
