import { EmailJob, FulfilmentJob, PrintFileJob, type QueueName } from '@bb/contracts';

/**
 * Job handlers. Commerce queues (email, fulfilment, print-files) are relayed to the API's internal job runner
 * (`POST {API_INTERNAL_URL}/api/internal/jobs/:queue`, header `x-bb-internal`), which owns Prisma, providers and
 * templates (DECISIONS "Worker relays commerce jobs to the API"). A non-2xx answer throws so BullMQ retries with
 * backoff; after the final attempt the job is reported to the dead-letter endpoint (FUL-2).
 */
export interface JobMeta {
  attempt: number;
  maxAttempts: number;
}
export type Handler = (data: unknown, meta?: JobMeta) => Promise<Record<string, unknown>>;

export interface RelayConfig {
  apiUrl: string;
  secret: string;
  fetchImpl?: typeof fetch;
}

let relayConfig: RelayConfig | null = null;
export function configureRelay(cfg: RelayConfig): void {
  relayConfig = cfg;
}

async function post(path: string, body: unknown): Promise<Response> {
  if (!relayConfig) throw new Error('relay not configured');
  const f = relayConfig.fetchImpl ?? fetch;
  return f(`${relayConfig.apiUrl.replace(/\/$/, '')}/api/internal/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-bb-internal': relayConfig.secret },
    body: JSON.stringify(body),
  });
}

export function relay(queue: QueueName, parse: (d: unknown) => unknown): Handler {
  return async (data, meta = { attempt: 1, maxAttempts: 1 }) => {
    const payload = parse(data);
    let error: string;
    try {
      const res = await post(`jobs/${queue}`, { payload, attempt: meta.attempt });
      if (res.ok) return (await res.json()) as Record<string, unknown>;
      error = `API answered ${res.status}: ${(await res.text()).slice(0, 300)}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    if (meta.attempt >= meta.maxAttempts) {
      await post('jobs/dead-letter', { queue, payload, error, attempts: meta.attempt }).catch((e) => console.error(`[worker:${queue}] dead-letter report failed: ${String(e)}`));
    }
    throw new Error(error);
  };
}

export const handlers: Partial<Record<QueueName, Handler>> = {
  email: relay('email', (d) => EmailJob.parse(d)),
  fulfilment: relay('fulfilment', (d) => FulfilmentJob.parse(d)),
  'print-files': relay('print-files', (d) => PrintFileJob.parse(d)),
};
