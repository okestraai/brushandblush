import { CostTracker, LlmError, costMicrosFor, type ChatRequest, type ChatResult, type LlmClient, type LlmTotals } from './llm-client';

/**
 * Together AI's OpenAI-compatible chat API, ported from DocuIntelli `llmRouter.ts`:
 *  - the model comes from the LLM_MODEL admin setting, read per call (changes without a release);
 *  - `reasoning: { enabled: false }`, or thinking models spend max_tokens on hidden reasoning and answer
 *    with an empty string and HTTP 200 (an empty answer is treated as a failure and retried);
 *  - retries with backoff; a first-byte timeout (the timer clears once headers arrive);
 *  - usage-based cost tracking and an optional per-instance cost cap (SEED-4).
 * The API key is only ever placed in the Authorization header. It is never logged or put in an error.
 */
export const TOGETHER_NO_THINKING = { reasoning: { enabled: false } } as const;

export interface TogetherOptions {
  apiKey: string;
  baseUrl?: string;
  model: () => Promise<string> | string;
  retries?: number;
  retryDelaysMs?: number[];
  firstByteTimeoutMs?: number;
  defaultMaxTokens?: number;
  costCapMicros?: number | null;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
}

interface TogetherResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class TogetherLlmClient implements LlmClient {
  readonly name = 'together';
  private readonly tracker: CostTracker;
  private readonly retries: number;
  private readonly delays: number[];
  private readonly timeoutMs: number;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly log: (msg: string) => void;

  constructor(private readonly opts: TogetherOptions) {
    if (!opts.apiKey) throw new LlmError('TOGETHER_API_KEY is not set', 'not_configured');
    this.tracker = new CostTracker(opts.costCapMicros ?? null);
    this.retries = opts.retries ?? 2;
    this.delays = opts.retryDelaysMs ?? [500, 1000, 2000];
    this.timeoutMs = opts.firstByteTimeoutMs ?? 20_000;
    this.baseUrl = (opts.baseUrl ?? 'https://api.together.xyz').replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.log = opts.log ?? ((m) => console.warn(m));
  }

  totals(): LlmTotals {
    return this.tracker.totals();
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    this.tracker.assertBudget(req.label);
    const model = await this.opts.model();
    const body = JSON.stringify({
      model,
      messages: req.messages,
      max_tokens: req.maxTokens ?? this.opts.defaultMaxTokens ?? 1024,
      temperature: req.temperature ?? 0.7,
      ...(req.json ? { response_format: { type: 'json_object' } } : {}),
      ...TOGETHER_NO_THINKING,
    });
    const tries = 1 + this.retries;
    let last: LlmError | undefined;
    for (let n = 1; n <= tries; n++) {
      try {
        const res = await this.attempt(body);
        if (!res.ok) {
          const detail = (await res.text().catch(() => '')).slice(0, 200);
          last = new LlmError(`Together ${res.status}: ${detail}`, 'http_error', res.status);
          // A bad request, auth problem or unknown model will not fix itself on retry.
          if ([400, 401, 403, 404, 422].includes(res.status)) break;
        } else {
          const json = (await res.json()) as TogetherResponse;
          const text = json.choices?.[0]?.message?.content?.trim() ?? '';
          const usage = { promptTokens: json.usage?.prompt_tokens ?? 0, completionTokens: json.usage?.completion_tokens ?? 0 };
          const costMicros = costMicrosFor(model, usage);
          // Paid for even when empty: count it before deciding to retry.
          this.tracker.add(req.label, usage, costMicros);
          if (text) return { text, model: json.model ?? model, usage, costMicros, attempts: n };
          last = new LlmError('Together returned an empty answer', 'empty_answer', res.status);
        }
      } catch (err) {
        if (err instanceof LlmError) last = err;
        else if (err instanceof Error && err.name === 'AbortError') last = new LlmError(`no answer within ${this.timeoutMs} ms`, 'timeout');
        else last = new LlmError(err instanceof Error ? err.message : String(err), 'network');
      }
      this.log(`[llm:${req.label}] ${model} attempt ${n}/${tries} failed: ${last?.message}`);
      if (n < tries) {
        this.tracker.assertBudget(req.label);
        await sleep(this.delays[n - 1] ?? 2000);
      }
    }
    throw last ?? new LlmError('Together request failed', 'network');
  }

  private async attempt(body: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(`${this.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.opts.apiKey}` },
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
