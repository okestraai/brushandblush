import { EmailJob, FulfilmentJob, PrintFileJob, type QueueName } from '@bb/contracts';

/**
 * Job handlers. M1 skeleton: each validates its payload against the shared contract and logs.
 * commerce-engineer fills in email rendering (M4), fulfilment submission (M8) and print files (M8).
 */
export type Handler = (data: unknown) => Promise<Record<string, unknown>>;

export const handlers: Partial<Record<QueueName, Handler>> = {
  email: async (data) => {
    const job = EmailJob.parse(data);
    console.log(`[worker:email] template=${job.template} to=${job.to}`);
    return { delivered: false, reason: 'not implemented in M1' };
  },
  fulfilment: async (data) => {
    const job = FulfilmentJob.parse(data);
    console.log(`[worker:fulfilment] ${job.action} order=${job.orderId}`);
    return { ok: true };
  },
  'print-files': async (data) => {
    const job = PrintFileJob.parse(data);
    console.log(`[worker:print-files] order=${job.orderId} item=${job.orderItemId}`);
    return { ok: true };
  },
};
