import { fetchWithTimeout, realSleep, retryAfterMs, safeText, type FetchLike, type Sleep } from './http';
import { GeneratorError, type ImageJob, type PipelineGenerateRequest, type PipelineImage, type PipelineImageGenerator } from './types';

/**
 * Together AI images (OpenAI-compatible `POST /v1/images/generations`), the fallback after Higgsfield.
 * Model per job comes from settings (TOGETHER_IMAGE_OUTLINE_MODEL / TOGETHER_IMAGE_COLOURED_MODEL).
 * Coloured examples send the outline as `image_url` (data URI) for edit-capable models such as Kontext.
 */
export interface TogetherImageOptions {
  apiKey: string;
  baseUrl?: string;
  models: Record<ImageJob, string>;
  costMicrosPerImage: number;
  timeoutMs?: number;
  maxThrottleRetries?: number;
  fetchImpl?: FetchLike;
  sleep?: Sleep;
}

interface TogetherImageAnswer {
  id?: string;
  model?: string;
  data?: Array<{ b64_json?: string; url?: string }>;
}

export class TogetherImageGenerator implements PipelineImageGenerator {
  readonly name = 'together';
  readonly provider = 'together';
  readonly terms = { commercialUse: true, kidsContent: true };
  private readonly base: string;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: Sleep;

  constructor(private readonly opts: TogetherImageOptions) {
    this.base = (opts.baseUrl ?? 'https://api.together.xyz').replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? realSleep;
  }

  configured(job: ImageJob): boolean {
    return Boolean(this.opts.apiKey && this.opts.models[job]);
  }

  modelFor(job: ImageJob): string {
    return this.opts.models[job] || 'unset';
  }

  private fail(message: string, kind: GeneratorError['kind'], retryAfter?: number): GeneratorError {
    return new GeneratorError(`together: ${message}`, kind, this.provider, retryAfter);
  }

  async generate(req: PipelineGenerateRequest): Promise<PipelineImage[]> {
    if (!this.configured(req.job)) throw this.fail(`no model configured for ${req.job}`, 'not_configured');
    const model = this.opts.models[req.job];
    const body = {
      model,
      prompt: req.prompt,
      ...(req.negativePrompt ? { negative_prompt: req.negativePrompt } : {}),
      width: req.widthPx,
      height: req.heightPx,
      n: req.count,
      ...(req.seed !== undefined ? { seed: req.seed } : {}),
      response_format: 'b64_json',
      ...(req.referenceImage ? { image_url: `data:image/png;base64,${req.referenceImage.toString('base64')}` } : {}),
    };
    const timeoutMs = this.opts.timeoutMs ?? 120_000;
    const maxThrottle = this.opts.maxThrottleRetries ?? 3;
    for (let n = 0; ; n++) {
      let res: Response;
      try {
        res = await fetchWithTimeout(this.fetchImpl, `${this.base}/v1/images/generations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.opts.apiKey}` },
          body: JSON.stringify(body),
        }, timeoutMs);
      } catch (e) {
        const timeout = e instanceof Error && e.name === 'AbortError';
        throw this.fail(timeout ? `no answer within ${timeoutMs} ms` : `network error: ${e instanceof Error ? e.message : String(e)}`, timeout ? 'timeout' : 'error');
      }
      if (res.status === 429) {
        const wait = retryAfterMs(res) ?? 2_000 * 2 ** n;
        if (n >= maxThrottle) throw this.fail('throttled (429)', 'throttled', wait);
        await this.sleep(wait);
        continue;
      }
      if (!res.ok) {
        const detail = await safeText(res);
        if (/nsfw|safety|content policy|moderat/i.test(detail)) throw this.fail(`refused: ${detail}`, 'nsfw');
        throw this.fail(`request failed (${res.status}) ${detail}`, res.status === 400 || res.status === 422 ? 'refused' : 'error');
      }
      const json = (await res.json()) as TogetherImageAnswer;
      const items = json.data ?? [];
      if (!items.length) throw this.fail('no images in the answer', 'error');
      const out: PipelineImage[] = [];
      for (const [i, item] of items.entries()) {
        let bytes: Buffer;
        let contentType = 'image/png';
        if (item.b64_json) bytes = Buffer.from(item.b64_json, 'base64');
        else if (item.url) {
          const dl = await fetchWithTimeout(this.fetchImpl, item.url, {}, timeoutMs);
          if (!dl.ok) throw this.fail(`download failed (${dl.status})`, 'error');
          bytes = Buffer.from(await dl.arrayBuffer());
          contentType = dl.headers.get('content-type') ?? contentType;
        } else throw this.fail('image without data', 'error');
        out.push({ bytes, contentType, seed: (req.seed ?? 0) + i, widthPx: req.widthPx, heightPx: req.heightPx, provider: this.provider, model, costMicros: this.opts.costMicrosPerImage, sourceRef: json.id });
      }
      return out;
    }
  }
}
