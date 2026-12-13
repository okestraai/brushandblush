import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type Redis from 'ioredis';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { CustomPipelineService } from './custom-pipeline.service';
import { CustomQueueService } from './custom-queue.service';
import { CustomService } from './custom.service';

const DAY = 86_400_000;
/** CUS-8: while an order with the design is open, check again in a week. */
export const RETENTION_ACTIVE_ORDER_EXTEND_DAYS = 7;
/** CUS-8 / EC-CUS-10: after delivery, keep through the claim window. PRD leaves it open (G-21); 90 days is the promise in docs/design/flows/custom.md §3. */
export const RETENTION_AFTER_DELIVERY_DAYS = 90;
/** CUS-6 / EC-CUS-09: a job queued this long with no worker online means the service is down. */
export const SERVICE_DOWN_AFTER_MS = 2 * 60_000;
const OPEN_ORDER = ['paid', 'in_production', 'shipped', 'on_hold'] as const;

/**
 * Background jobs for custom outlines: photo retention (CUS-8) and conversion health (CUS-6, EC-CUS-09).
 * Runs on a timer in every API instance; a Redis NX lock makes one instance do each tick. Off in tests, where
 * the methods are called directly.
 */
@Injectable()
export class CustomRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(CustomRetentionService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly custom: CustomService,
    private readonly pipeline: CustomPipelineService,
    private readonly queue: CustomQueueService,
  ) {}

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    try {
      if ((await this.redis.set('custom:maintenance:lock', '1', 'EX', 55, 'NX')) !== 'OK') return;
      await this.detectServiceDown();
      await this.reconcile();
      if ((await this.redis.set('custom:retention:lock', '1', 'EX', 3600, 'NX')) === 'OK') await this.runRetention();
    } catch (e) {
      this.log.error(`custom maintenance failed: ${String(e)}`);
    }
  }

  /**
   * CUS-8: delete photos past `deleteAfter` unless an order still needs them.
   *  - no order with a design from this photo -> delete (30 days from upload, UPLOAD_RETENTION_DAYS)
   *  - an open order -> push deleteAfter out a week and look again
   *  - delivered -> keep until delivery + 90 days (custom.md §3; claim window G-21), then delete
   * Frozen uploads (legal hold, MOD-10) are never selected, and the DB refuses to delete them anyway (M1-F02).
   */
  async runRetention(now = new Date()): Promise<{ deleted: number; extended: number }> {
    const due = await this.prisma.upload.findMany({
      where: { deleteAfter: { lte: now }, status: { notIn: ['frozen', 'deleted'] }, frozenAt: null },
      select: { id: true },
      take: 500,
    });
    let deleted = 0;
    let extended = 0;
    for (const { id } of due) {
      const items = await this.prisma.orderItem.findMany({
        where: { design: { isCustom: true, sourceJob: { uploadId: id } } },
        select: { order: { select: { status: true, updatedAt: true } } },
      });
      const open = items.some((i) => (OPEN_ORDER as readonly string[]).includes(i.order.status));
      const delivered = items.filter((i) => i.order.status === 'delivered').map((i) => i.order.updatedAt.getTime() + RETENTION_AFTER_DELIVERY_DAYS * DAY);
      const keepUntil = open ? now.getTime() + RETENTION_ACTIVE_ORDER_EXTEND_DAYS * DAY : delivered.length ? Math.max(...delivered) : 0;
      if (keepUntil > now.getTime()) {
        await this.prisma.upload.updateMany({ where: { id, frozenAt: null }, data: { deleteAfter: new Date(keepUntil) } });
        extended++;
        continue;
      }
      if (await this.custom.purge(id, { actorId: null, reason: 'retention' })) deleted++;
    }
    if (deleted || extended) this.log.log(`retention: deleted ${deleted}, extended ${extended}`);
    return { deleted, extended };
  }

  /** EC-CUS-09: jobs stuck in the queue with no worker -> mark them so the customer gets an email on recovery. */
  async detectServiceDown(now = new Date()): Promise<number> {
    const stuck = await this.prisma.conversionJob.findMany({
      where: { status: 'queued', notifyOnRecovery: false, createdAt: { lte: new Date(now.getTime() - SERVICE_DOWN_AFTER_MS) } },
      select: { id: true, attempts: true },
      take: 200,
    });
    if (!stuck.length) return 0;
    let marked = 0;
    const workers = await this.queue.workersOnline();
    for (const j of stuck) {
      const p = await this.queue.progress(j.id, j.attempts);
      if (workers > 0 && p && p.progress > 0) continue;
      await this.prisma.conversionJob.update({ where: { id: j.id }, data: { notifyOnRecovery: true } });
      marked++;
    }
    return marked;
  }

  /** Apply worker results we missed (API restarted while the worker finished). Idempotent. */
  async reconcile(now = new Date()): Promise<void> {
    const old = new Date(now.getTime() - 60_000);
    const scans = await this.prisma.upload.findMany({ where: { status: 'scanning', updatedAt: { lte: old } }, select: { id: true }, take: 100 });
    for (const u of scans) await this.settle(`scan-${u.id}`, { step: 'scan', uploadId: u.id });
    const jobs = await this.prisma.conversionJob.findMany({ where: { status: { in: ['queued', 'running'] }, updatedAt: { lte: old } }, select: { id: true, uploadId: true, attempts: true }, take: 100 });
    for (const j of jobs) await this.settle(`convert-${j.id}-${j.attempts}`, { step: 'convert', uploadId: j.uploadId, conversionJobId: j.id });
  }

  private async settle(jobId: string, data: { step: string; uploadId: string; conversionJobId?: string }): Promise<void> {
    const found = await this.queue.lookup(jobId);
    if (!found) return;
    if (found.state === 'completed' && found.result) await this.pipeline.apply(found.result);
    else if (found.state === 'failed') await this.pipeline.onJobFailed(data, found.failedReason ?? 'failed');
  }
}
