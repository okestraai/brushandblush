/**
 * Text LLM seam (DECISIONS 2026-12-13: Together AI, as in DocuIntelli). Inject with
 * `@Inject(LLM_CLIENT) llm: LlmClient`. Decorator-free so the seeding pipeline (tsx) can use it too.
 */
export const LLM_CLIENT = Symbol('LLM_CLIENT');

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  /** Short tag for logs and cost reports, e.g. "scene_expansion". Never put user data here. */
  label: string;
  maxTokens?: number;
  temperature?: number;
  /** Ask for a JSON object answer (`response_format: json_object`). */
  json?: boolean;
}

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface ChatResult {
  text: string;
  model: string;
  usage: LlmUsage;
  /** Cost of this call in micro-dollars (1e-6 USD), from the price table. */
  costMicros: number;
  attempts: number;
}

export interface LlmTotals {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  costMicros: number;
  byLabel: Record<string, { calls: number; costMicros: number }>;
}

export interface LlmClient {
  readonly name: string;
  chat(req: ChatRequest): Promise<ChatResult>;
  /** Running totals for this client instance (a pipeline run creates its own instance). */
  totals(): LlmTotals;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly code: 'cost_cap' | 'empty_answer' | 'http_error' | 'timeout' | 'network' | 'not_configured' | 'bad_json',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

/** Shared bookkeeping + per-run cost cap (SEED-4) for every implementation. */
export class CostTracker {
  private readonly t: LlmTotals = { calls: 0, promptTokens: 0, completionTokens: 0, costMicros: 0, byLabel: {} };

  constructor(private readonly capMicros: number | null = null) {}

  /** Throws before a call when the cap is already reached, so a run stops cleanly. */
  assertBudget(label: string): void {
    if (this.capMicros !== null && this.t.costMicros >= this.capMicros) {
      throw new LlmError(`LLM cost cap reached before "${label}"`, 'cost_cap');
    }
  }

  add(label: string, usage: LlmUsage, costMicros: number): void {
    this.t.calls++;
    this.t.promptTokens += usage.promptTokens;
    this.t.completionTokens += usage.completionTokens;
    this.t.costMicros += costMicros;
    const row = (this.t.byLabel[label] ??= { calls: 0, costMicros: 0 });
    row.calls++;
    row.costMicros += costMicros;
  }

  totals(): LlmTotals {
    return JSON.parse(JSON.stringify(this.t)) as LlmTotals;
  }
}

/**
 * USD per million tokens (input, output). Together's list prices change; unknown models use the
 * conservative default so the cost cap errs on the safe side. Update when the LLM_MODEL setting changes.
 */
export const LLM_PRICES_PER_MTOK: Record<string, { input: number; output: number }> = {
  'meta-llama/Llama-3.3-70B-Instruct-Turbo': { input: 0.88, output: 0.88 },
  'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo': { input: 0.18, output: 0.18 },
  'Qwen/Qwen2.5-72B-Instruct-Turbo': { input: 1.2, output: 1.2 },
  default: { input: 2.0, output: 2.0 },
};

export function costMicrosFor(model: string, usage: LlmUsage): number {
  const p = LLM_PRICES_PER_MTOK[model] ?? LLM_PRICES_PER_MTOK.default;
  // USD/Mtok * tokens = micro-dollars.
  return Math.ceil(p.input * usage.promptTokens + p.output * usage.completionTokens);
}

/** Pulls the first JSON object out of an answer (models sometimes wrap it in prose or ``` fences). */
export function parseJsonAnswer(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[{[]/);
  if (start === -1) throw new LlmError('The model answer has no JSON', 'bad_json');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    throw new LlmError('The model answer is not valid JSON', 'bad_json');
  }
}
