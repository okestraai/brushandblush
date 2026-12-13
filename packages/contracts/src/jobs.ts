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
  /** commerce adds `render_print_file`: params = RenderFileParams (commerce.ts); output PDF + PNG in `print-files`. */
  task: z.enum(['clean_lineart', 'quality_check', 'watermark_preview', 'render_master', 'vector_trace', 'coloured_example', 'render_print_file']),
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
  /**
   * custom-outline-engineer (2026-12-13): storage keys and conversion settings. IDs and keys only: never photo
   * bytes, signed URLs or personal data (QA review-custom C-09). Keys always sit under `custom/{uploadId}/`.
   */
  params: z.record(z.unknown()).default({}),
});
export type CustomOutlineJob = z.infer<typeof CustomOutlineJob>;

/** commerce: `shipmentId` targets one shipment of a two-address order (CFG-8, FUL-11); omitted = every shipment. */
export const FulfilmentJob = z.object({ orderId: z.string(), action: z.enum(['submit', 'sync_status', 'cancel']), shipmentId: z.string().optional() });
export type FulfilmentJob = z.infer<typeof FulfilmentJob>;

/**
 * commerce (FUL-1, DIG-2): `render` asks apps/imaging to render the vector master at the ordered size
 * (ImagingJob task `render_master`, params = RenderFileParams in commerce.ts); `collect` checks the outputs exist.
 */
export const PrintFileJob = z.object({ orderId: z.string(), orderItemId: z.string(), step: z.enum(['render', 'collect']).default('render') });
export type PrintFileJob = z.infer<typeof PrintFileJob>;

export const JOB_SCHEMAS = {
  email: EmailJob,
  imaging: ImagingJob,
  'custom-outlines': CustomOutlineJob,
  fulfilment: FulfilmentJob,
  'print-files': PrintFileJob,
} as const satisfies Record<QueueName, z.ZodTypeAny>;

export type JobPayload<Q extends QueueName> = z.input<(typeof JOB_SCHEMAS)[Q]>;
