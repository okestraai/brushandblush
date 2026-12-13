import { z } from 'zod';

/**
 * BullMQ queues on Redis. The API enqueues through `QueueService.enqueue(name, payload)` which validates
 * the payload against these schemas; workers parse with the same schema before acting.
 * `imaging` is consumed by the Python worker (apps/imaging) using the BullMQ Python client.
 */
export const QUEUE_NAMES = ['email', 'imaging', 'custom-outlines', 'fulfilment', 'print-files'] as const;
export const QueueName = z.enum(QUEUE_NAMES);
export type QueueName = z.infer<typeof QueueName>;

export const EmailJob = z.object({
  template: z.string(),
  to: z.string().email(),
  data: z.record(z.unknown()).default({}),
});
export type EmailJob = z.infer<typeof EmailJob>;

export const ImagingJob = z.object({
  task: z.enum(['clean_lineart', 'quality_check', 'watermark_preview', 'render_master', 'vector_trace']),
  designId: z.string().optional(),
  sourceKey: z.string(),
  container: z.string(),
  params: z.record(z.unknown()).default({}),
});
export type ImagingJob = z.infer<typeof ImagingJob>;

/** Custom outlines (PRD §6): scan then convert. Consumed by the imaging worker. */
export const CustomOutlineJob = z.object({
  step: z.enum(['scan', 'convert']),
  uploadId: z.string(),
  conversionJobId: z.string().optional(),
});
export type CustomOutlineJob = z.infer<typeof CustomOutlineJob>;

export const FulfilmentJob = z.object({ orderId: z.string(), action: z.enum(['submit', 'sync_status', 'cancel']) });
export type FulfilmentJob = z.infer<typeof FulfilmentJob>;

export const PrintFileJob = z.object({ orderId: z.string(), orderItemId: z.string() });
export type PrintFileJob = z.infer<typeof PrintFileJob>;

export const JOB_SCHEMAS = {
  email: EmailJob,
  imaging: ImagingJob,
  'custom-outlines': CustomOutlineJob,
  fulfilment: FulfilmentJob,
  'print-files': PrintFileJob,
} as const satisfies Record<QueueName, z.ZodTypeAny>;

export type JobPayload<Q extends QueueName> = z.input<(typeof JOB_SCHEMAS)[Q]>;
