import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '@bb/config';

/** Transactional email (PRD §12). Templates live in the repo (commerce owns them, M4). */
export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

export interface EmailMessage {
  to: string;
  from?: string;
  subject: string;
  text: string;
  html?: string;
  /** Stable template id, e.g. "auth.magic_link", "order.confirmation". */
  tag: string;
  /** Structured data for tests and the outbox (never secrets beyond the link itself). */
  meta?: Record<string, unknown>;
}

export interface EmailSender {
  readonly name: string;
  send(message: EmailMessage): Promise<{ messageId: string }>;
}

/**
 * Dev/test sender: logs a one-line summary, writes the full message as JSON to MAIL_OUTBOX_DIR, and keeps
 * it in memory (`sent`) so tests can read a magic link without a mail server.
 */
@Injectable()
export class MockEmailSender implements EmailSender {
  readonly name = 'mock';
  readonly sent: Array<EmailMessage & { messageId: string; at: string }> = [];
  private readonly logger = new Logger('MockEmailSender');

  constructor(private readonly outboxDir: string | null, private readonly defaultFrom: string) {}

  async send(message: EmailMessage): Promise<{ messageId: string }> {
    const messageId = `mock-${Date.now()}-${this.sent.length + 1}`;
    const entry = { ...message, from: message.from ?? this.defaultFrom, messageId, at: new Date().toISOString() };
    this.sent.push(entry);
    this.logger.log(`[${message.tag}] to=${message.to} subject="${message.subject}"`);
    if (this.outboxDir) {
      await mkdir(this.outboxDir, { recursive: true });
      await writeFile(join(this.outboxDir, `${messageId}.json`), JSON.stringify(entry, null, 2));
    }
    return { messageId };
  }

  /** Test helper: the newest message to an address. */
  lastTo(to: string): (EmailMessage & { messageId: string }) | undefined {
    return [...this.sent].reverse().find((m) => m.to === to);
  }
}

export class SmtpEmailSender implements EmailSender {
  readonly name = 'smtp';
  private readonly transport: Transporter;

  constructor(private readonly env: Env) {
    this.transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }

  async send(message: EmailMessage): Promise<{ messageId: string }> {
    const info = await this.transport.sendMail({
      from: message.from ?? this.env.EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      headers: { 'X-BB-Template': message.tag },
    });
    return { messageId: info.messageId };
  }
}
