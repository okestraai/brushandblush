import { LlmError, parseJsonAnswer, costMicrosFor } from '../../src/llm/llm-client';
import { MockLlmClient, inputLine } from '../../src/llm/mock-llm-client';
import { TogetherLlmClient } from '../../src/llm/together-llm-client';

/** DECISIONS 2026-12-13: Together AI through LlmClient. No real key exists, so fetch is faked. */
const KEY = 'tg-test-key-should-never-appear-0123456789';

function fakeFetch(responses: Array<{ status: number; body?: unknown } | 'hang' | 'throw'>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift() ?? { status: 500 };
    if (next === 'throw') throw new Error('socket hang up');
    if (next === 'hang') {
      return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    }
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const ok = (content: string, usage = { prompt_tokens: 1000, completion_tokens: 500 }) => ({ status: 200, body: { model: 'm', choices: [{ message: { content } }], usage } });

function client(fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof TogetherLlmClient>[0]> = {}) {
  const logs: string[] = [];
  const c = new TogetherLlmClient({ apiKey: KEY, model: async () => 'meta-llama/Llama-3.3-70B-Instruct-Turbo', fetchImpl, retryDelaysMs: [1, 1, 1], firstByteTimeoutMs: 50, log: (m) => logs.push(m), ...extra });
  return { c, logs };
}

describe('LlmClient (Together AI) — SEED-4 cost, DECISIONS 2026-12-13', () => {
  it('sends an OpenAI-compatible request with the model from settings and reasoning disabled', async () => {
    const f = fakeFetch([ok('hello')]);
    const { c } = client(f.impl);
    const res = await c.chat({ label: 'test', messages: [{ role: 'user', content: 'hi' }], json: true });
    expect(res.text).toBe('hello');
    expect(f.calls[0].url).toBe('https://api.together.xyz/v1/chat/completions');
    const body = JSON.parse(String(f.calls[0].init.body));
    expect(body).toMatchObject({ model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', reasoning: { enabled: false }, response_format: { type: 'json_object' } });
    expect((f.calls[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
  });

  it('retries server errors, timeouts, network errors and empty answers, then succeeds', async () => {
    const f = fakeFetch([{ status: 503 }, 'hang', ok('  ')]);
    const { c, logs } = client(f.impl, { retries: 3 });
    const g = fakeFetch(['throw', ok('fine')]);
    const { c: c2 } = client(g.impl);
    await expect(c.chat({ label: 'x', messages: [] })).rejects.toBeInstanceOf(LlmError);
    expect(f.calls).toHaveLength(4);
    expect(logs.join('\n')).toMatch(/503|no answer within|empty answer/);
    expect((await c2.chat({ label: 'x', messages: [] })).attempts).toBe(2);
  });

  it('does not retry a 400 (e.g. retired model) and never puts the API key in errors or logs', async () => {
    const f = fakeFetch([{ status: 400, body: { error: 'model not found' } }]);
    const { c, logs } = client(f.impl);
    const err = (await c.chat({ label: 'x', messages: [] }).catch((e: unknown) => e)) as LlmError;
    expect(err.code).toBe('http_error');
    expect(f.calls).toHaveLength(1);
    expect(`${err.message}${logs.join('')}${JSON.stringify(err)}`).not.toContain(KEY);
  });

  it('tracks token cost per label and stops at the cost cap (SEED-4)', async () => {
    const f = fakeFetch([ok('a'), ok('b'), ok('c')]);
    const { c } = client(f.impl, { costCapMicros: 2000 });
    await c.chat({ label: 'meta', messages: [] });
    await c.chat({ label: 'meta', messages: [] });
    // 1000 * 0.88 + 500 * 0.88 = 1320 micro-dollars per call
    expect(c.totals()).toMatchObject({ calls: 2, costMicros: 2640, byLabel: { meta: { calls: 2, costMicros: 2640 } } });
    await expect(c.chat({ label: 'meta', messages: [] })).rejects.toMatchObject({ code: 'cost_cap' });
    expect(costMicrosFor('unknown/model', { promptTokens: 1_000_000, completionTokens: 0 })).toBe(2_000_000);
  });

  it('refuses to build without a key', () => {
    expect(() => new TogetherLlmClient({ apiKey: '', model: () => 'm' })).toThrow(/TOGETHER_API_KEY/);
  });

  it('mock client answers the pipeline labels deterministically and parses INPUT lines', async () => {
    const m = new MockLlmClient({ costMicrosPerCall: 5 });
    const a = await m.chat({ label: 'design_metadata', messages: [{ role: 'user', content: `x\n${inputLine({ scene: 'two people on a bridge', audience: 'couples' })}` }] });
    const b = await m.chat({ label: 'design_metadata', messages: [{ role: 'user', content: `x\n${inputLine({ scene: 'two people on a bridge', audience: 'couples' })}` }] });
    expect(a.text).toBe(b.text);
    expect(parseJsonAnswer(a.text)).toMatchObject({ title: expect.any(String), colourGuide: { palette: expect.any(Array) } });
    expect(m.totals().costMicros).toBe(10);
    expect(parseJsonAnswer('Sure! ```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
