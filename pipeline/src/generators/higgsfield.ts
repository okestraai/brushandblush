import { fetchWithTimeout, findImageUrls, realSleep, retryAfterMs, safeText, type FetchLike, type Sleep } from './http';
import { GeneratorError, type ImageJob, type PipelineGenerateRequest, type PipelineImage, type PipelineImageGenerator } from './types';

/**
 * Higgsfield (DECISIONS "Image generation: Higgsfield first, Together AI as fallback").
 *  - `Authorization: Key <HIGGSFIELD_KEY_ID>:<HIGGSFIELD_KEY_SECRET>`; an `Idempotency-Key` on every submit.
 *  - Async: submit to the job's endpoint (a setting), then poll `status_url` until
 *    queued / in_progress -> completed | failed | nsfw | canceled.
 *  - Outputs live only ~7 days at Higgsfield, so they are downloaded at once and returned as bytes.
 *  - Rate limits are not published: honour 429 (Retry-After) with backoff, then give up so the chain falls back.
 * Endpoint paths and model IDs come from the provider docs via settings, never from code.
 */
export interface HiggsfieldOptions {
  keyId: string;
  keySecret: string;
  baseUrl?: string;
  endpoints: Record<ImageJob, string>;
  models: Record<ImageJob, string>;
  costMicrosPerImage: number;
  timeoutMs?: number;
  pollIntervalMs?: number;
  maxThrottleRetries?: number;
  fetchImpl?: FetchLike;
  sleep?: Sleep;
}

interface SubmitAnswer {
  request_id?: string;
  id?: string;
  status?: string;
  status_url?: string;
}

const RUNNING = new Set(['queued', 'in_progress', 'pending', 'processing']);

export class HiggsfieldImageGenerator implements PipelineImageGenerator {
  readonly name = 'higgsfield';
  readonly provider = 'higgsfield';
  /** Higgsfield's terms §4.4 allow commercial use of outputs; outputs still pass MOD-4 review. */
  readonly terms = { commercialUse: true, kidsContent: true };
  private readonly base: string;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: Sleep;

  constructor(private readonly opts: HiggsfieldOptions) {
    this.base = (opts.baseUrl ?? 'https://api.higgsfield.ai').replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? realSleep;
  }

  configured(job: ImageJob): boolean {
    return Boolean(this.opts.keyId && this.opts.keySecret && this.opts.endpoints[job]);
  }

  modelFor(job: ImageJob): string {
    return this.opts.models[job] || this.opts.endpoints[job] || 'unset';
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Key ${this.opts.keyId}:${this.opts.keySecret}`, Accept: 'application/json', ...extra };
  }

  private fail(message: string, kind: GeneratorError['kind'], retryAfter?: number): GeneratorError {
    return new GeneratorError(`higgsfield: ${message}`, kind, this.provider, retryAfter);
  }

  async generate(req: PipelineGenerateRequest): Promise<PipelineImage[]> {
    if (!this.configured(req.job)) throw this.fail(`no endpoint configured for ${req.job}`, 'not_configured');
    const deadline = Date.now() + (this.opts.timeoutMs ?? 300_000);
    const body: Record<string, unknown> = {
      prompt: req.prompt,
      ...(this.opts.models[req.job] ? { model: this.opts.models[req.job] } : {}),
      ...(req.negativePrompt ? { negative_prompt: req.negativePrompt } : {}),
      width: req.widthPx,
      height: req.heightPx,
      aspect_ratio: req.widthPx === req.heightPx ? '1:1' : req.widthPx > req.heightPx ? '5:4' : '4:5',
      num_images: req.count,
      ...(req.seed !== undefined ? { seed: req.seed } : {}),
      // Catalog only: this is our own rendered outline, never a customer photo (DECISIONS: customer photos never go to Higgsfield).
      ...(req.referenceImage ? { input_images: [`data:image/png;base64,${req.referenceImage.toString('base64')}`] } : {}),
    };
    const submit = await this.submit(req.job, body, req.idempotencyKey, deadline);
    const statusUrl = submit.status_url ?? null;
    if (!statusUrl) throw this.fail('submit answer has no status_url', 'error');
    const done = await this.poll(statusUrl, deadline);
    const urls = findImageUrls(done).slice(0, req.count);
    if (!urls.length) throw this.fail('completed without image URLs', 'error');
    const out: PipelineImage[] = [];
    for (const [i, url] of urls.entries()) {
      const res = await fetchWithTimeout(this.fetchImpl, url, {}, Math.max(5_000, deadline - Date.now()));
      if (!res.ok) throw this.fail(`download failed (${res.status})`, 'error');
      const bytes = Buffer.from(await res.arrayBuffer());
      out.push({
        bytes,
        contentType: res.headers.get('content-type') ?? 'image/png',
        seed: (req.seed ?? 0) + i,
        widthPx: req.widthPx,
        heightPx: req.heightPx,
        provider: this.provider,
        model: this.modelFor(req.job),
        costMicros: this.opts.costMicrosPerImage,
        sourceRef: submit.request_id ?? submit.id,
      });
    }
    return out;
  }

  private async submit(job: ImageJob, body: Record<string, unknown>, idempotencyKey: string, deadline: number): Promise<SubmitAnswer> {
    const maxThrottle = this.opts.maxThrottleRetries ?? 3;
    for (let n = 0; ; n++) {
      if (Date.now() > deadline) throw this.fail('timed out before the job was accepted', 'timeout');
      let res: Response;
      try {
        res = await fetchWithTimeout(this.fetchImpl, `${this.base}${this.opts.endpoints[job]}`, {
          method: 'POST',
          headers: this.headers({ 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey }),
          body: JSON.stringify(body),
        }, Math.max(1_000, Math.min(60_000, deadline - Date.now())));
      } catch (e) {
        throw this.fail(e instanceof Error && e.name === 'AbortError' ? 'submit timed out' : `network error: ${e instanceof Error ? e.message : String(e)}`, e instanceof Error && e.name === 'AbortError' ? 'timeout' : 'error');
      }
      if (res.status === 429) {
        const wait = retryAfterMs(res) ?? 2_000 * 2 ** n;
        if (n >= maxThrottle) throw this.fail('throttled (429)', 'throttled', wait);
        await this.sleep(wait);
        continue;
      }
      if (res.status === 400 || res.status === 422) {
        const detail = await safeText(res);
        throw this.fail(`refused: ${detail}`, /nsfw|safety|policy|moderat/i.test(detail) ? 'nsfw' : 'refused');
      }
      if (!res.ok) throw this.fail(`submit failed (${res.status}) ${await safeText(res)}`, 'error');
      const json = (await res.json()) as SubmitAnswer;
      if (json.status === 'nsfw') throw this.fail('nsfw', 'nsfw');
      return json;
    }
  }

  private async poll(statusUrl: string, deadline: number): Promise<unknown> {
    const interval = this.opts.pollIntervalMs ?? 2_000;
    let throttled = 0;
    for (;;) {
      if (Date.now() > deadline) throw this.fail('timed out waiting for the job', 'timeout');
      let res: Response;
      try {
        res = await fetchWithTimeout(this.fetchImpl, statusUrl, { headers: this.headers() }, 30_000);
      } catch {
        await this.sleep(interval);
        continue; // a lost poll is not a lost job
      }
      if (res.status === 429) {
        throttled++;
        if (throttled > (this.opts.maxThrottleRetries ?? 3) * 3) throw this.fail('throttled while polling', 'throttled');
        await this.sleep(retryAfterMs(res) ?? interval * 2 ** Math.min(4, throttled));
        continue;
      }
      if (!res.ok) throw this.fail(`status failed (${res.status})`, 'error');
      const json = (await res.json()) as { status?: string } & Record<string, unknown>;
      const status = String(json.status ?? '').toLowerCase();
      if (status === 'completed') return json;
      if (status === 'nsfw') throw this.fail('nsfw', 'nsfw');
      if (status === 'failed') throw this.fail('job failed', 'error');
      if (status === 'canceled' || status === 'cancelled') throw this.fail('job canceled', 'canceled');
      if (!RUNNING.has(status)) throw this.fail(`unknown status ${status || '(none)'}`, 'error');
      await this.sleep(interval);
    }
  }
}
