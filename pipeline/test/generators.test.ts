import {
  buildImageChain,
  ChainExhaustedError,
  FallbackImageGenerator,
  GeneratorError,
  HiggsfieldImageGenerator,
  PlaceholderImageGenerator,
  TogetherImageGenerator,
  type PipelineGenerateRequest,
  type PipelineImage,
  type PipelineImageGenerator,
} from '../src/generators';
import { PipelineSettings } from '../src/settings';
import { contactSheetHtml, runTrial, type TrialCandidate } from '../src/trial';
import { TemplateStore } from '../src/templates';
import { fakeImaging } from './fakes';

/**
 * Coordinator item B (DECISIONS "Image generation: Higgsfield first, Together AI as fallback"), SEED-2, SEED-4,
 * MOD-5. No real keys exist: every provider call goes to an in-memory HTTP mock.
 */
type Route = (url: string, init: RequestInit) => Response | Promise<Response>;
interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function mockFetch(routes: Route[]): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  let i = 0;
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>));
    calls.push({ url, method: init.method ?? 'GET', headers, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    const route = routes[Math.min(i++, routes.length - 1)];
    return route(url, init);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const png = () => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
const noSleep = async () => undefined;

const req = (over: Partial<PipelineGenerateRequest> = {}): PipelineGenerateRequest => ({
  prompt: 'Colouring book outline: two adults building a sandcastle',
  negativePrompt: 'shading',
  templateId: 'lineart@1',
  job: 'outline',
  count: 1,
  orientation: 'portrait',
  widthPx: 896,
  heightPx: 1120,
  seed: 7,
  idempotencyKey: 'run1:row1:n',
  ...over,
});

const higgs = (fetchImpl: typeof fetch, over: Partial<ConstructorParameters<typeof HiggsfieldImageGenerator>[0]> = {}) =>
  new HiggsfieldImageGenerator({
    keyId: 'kid',
    keySecret: 'ksecret',
    endpoints: { outline: '/v1/text2image/some-model', coloured: '' },
    models: { outline: 'some-model', coloured: '' },
    costMicrosPerImage: 40_000,
    pollIntervalMs: 1,
    fetchImpl,
    sleep: noSleep,
    ...over,
  });

describe('HiggsfieldImageGenerator (SEED-2)', () => {
  it('SEED-2 submits with Key auth + Idempotency-Key, polls status_url to completed, downloads the output at once', async () => {
    const { fetchImpl, calls } = mockFetch([
      () => json({ request_id: 'req-1', status: 'queued', status_url: 'https://api.higgsfield.ai/requests/req-1/status' }),
      () => json({ status: 'queued' }),
      () => json({ status: 'in_progress' }),
      () => json({ status: 'completed', images: [{ url: 'https://cdn.higgsfield.ai/out/1.png' }] }),
      () => png(),
    ]);
    const [img] = await higgs(fetchImpl).generate(req());
    expect(calls[0].url).toBe('https://api.higgsfield.ai/v1/text2image/some-model');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.Authorization).toBe('Key kid:ksecret');
    expect(calls[0].headers['Idempotency-Key']).toBe('run1:row1:n');
    expect(calls[0].body).toMatchObject({ prompt: expect.stringContaining('sandcastle'), model: 'some-model', width: 896, height: 1120, num_images: 1, seed: 7, aspect_ratio: '4:5' });
    expect(calls.slice(1, 4).every((c) => c.url.endsWith('/requests/req-1/status') && c.method === 'GET')).toBe(true);
    expect(calls[4].url).toBe('https://cdn.higgsfield.ai/out/1.png');
    expect(img.bytes.equals(PNG)).toBe(true);
    // MOD-5 / SEED-4: provider, model and cost travel with every image.
    expect(img).toMatchObject({ provider: 'higgsfield', model: 'some-model', costMicros: 40_000, sourceRef: 'req-1' });
  });

  it('SEED-2 backs off on 429 (Retry-After) at submit and while polling, then succeeds', async () => {
    const waits: number[] = [];
    const { fetchImpl, calls } = mockFetch([
      () => json({ error: 'rate limited' }, 429, { 'retry-after': '3' }),
      () => json({ request_id: 'r2', status_url: 'https://api.higgsfield.ai/requests/r2/status' }),
      () => json({}, 429),
      () => json({ status: 'completed', result: { image_url: 'https://cdn.higgsfield.ai/out/2.png' } }),
      () => png(),
    ]);
    const [img] = await higgs(fetchImpl, { sleep: async (ms) => void waits.push(ms) }).generate(req());
    expect(img.provider).toBe('higgsfield');
    expect(waits[0]).toBe(3000);
    expect(waits.length).toBe(2);
    // The retried submit reuses the same Idempotency-Key, so it is not billed twice.
    expect(calls[1].headers['Idempotency-Key']).toBe(calls[0].headers['Idempotency-Key']);
  });

  it('SEED-2 gives up as "throttled" after the 429 retry budget so the chain can fall back', async () => {
    const { fetchImpl } = mockFetch([() => json({}, 429)]);
    await expect(higgs(fetchImpl, { maxThrottleRetries: 2 }).generate(req())).rejects.toMatchObject({ kind: 'throttled', provider: 'higgsfield' });
  });

  it('SEED-2 maps an nsfw status to kind nsfw, failed to error and canceled to canceled', async () => {
    for (const [status, kind] of [['nsfw', 'nsfw'], ['failed', 'error'], ['canceled', 'canceled']] as const) {
      const { fetchImpl } = mockFetch([() => json({ request_id: 'x', status_url: 'https://api.higgsfield.ai/requests/x/status' }), () => json({ status })]);
      await expect(higgs(fetchImpl).generate(req())).rejects.toMatchObject({ kind });
    }
  });

  it('SEED-2 a 422 safety refusal at submit is nsfw; an unset endpoint is not_configured and makes no call', async () => {
    const { fetchImpl } = mockFetch([() => new Response('blocked by safety policy', { status: 422 })]);
    await expect(higgs(fetchImpl).generate(req())).rejects.toMatchObject({ kind: 'nsfw' });
    const unset = mockFetch([() => json({})]);
    const g = higgs(unset.fetchImpl, { endpoints: { outline: '', coloured: '' } });
    expect(g.configured('outline')).toBe(false);
    await expect(g.generate(req())).rejects.toMatchObject({ kind: 'not_configured' });
    expect(unset.calls).toHaveLength(0);
  });

  it('SEED-2 never puts the key in an error message', async () => {
    const { fetchImpl } = mockFetch([() => new Response('server exploded', { status: 500 })]);
    const err = await higgs(fetchImpl).generate(req()).catch((e: Error) => e);
    expect(err).toBeInstanceOf(GeneratorError);
    expect(String((err as Error).message)).not.toContain('ksecret');
  });
});

describe('TogetherImageGenerator (SEED-2 fallback)', () => {
  const together = (fetchImpl: typeof fetch, model = 'black-forest-labs/FLUX.1-schnell') =>
    new TogetherImageGenerator({ apiKey: 'tk-secret', models: { outline: model, coloured: '' }, costMicrosPerImage: 25_000, fetchImpl, sleep: noSleep });

  it('SEED-2 calls the OpenAI-compatible images endpoint with Bearer auth and decodes b64_json', async () => {
    const { fetchImpl, calls } = mockFetch([() => json({ id: 'tg-1', data: [{ b64_json: PNG.toString('base64') }] })]);
    const [img] = await together(fetchImpl).generate(req());
    expect(calls[0].url).toBe('https://api.together.xyz/v1/images/generations');
    expect(calls[0].headers.Authorization).toBe('Bearer tk-secret');
    expect(calls[0].body).toMatchObject({ model: 'black-forest-labs/FLUX.1-schnell', n: 1, width: 896, height: 1120, response_format: 'b64_json' });
    expect(img.bytes.equals(PNG)).toBe(true);
    expect(img).toMatchObject({ provider: 'together', model: 'black-forest-labs/FLUX.1-schnell', costMicros: 25_000 });
  });

  it('SEED-2 downloads url outputs, retries 429, and maps content-policy refusals to nsfw', async () => {
    const ok = mockFetch([() => json({}, 429), () => json({ data: [{ url: 'https://tg.example/out.png' }] }), () => png()]);
    const [img] = await together(ok.fetchImpl).generate(req());
    expect(img.bytes.equals(PNG)).toBe(true);
    expect(ok.calls).toHaveLength(3);
    const refused = mockFetch([() => new Response('{"error":"content policy violation"}', { status: 400 })]);
    await expect(together(refused.fetchImpl).generate(req())).rejects.toMatchObject({ kind: 'nsfw' });
    expect(together(refused.fetchImpl, '').configured('outline')).toBe(false);
  });
});

/** Scripted provider for chain tests. */
class Scripted implements PipelineImageGenerator {
  readonly name: string;
  calls = 0;
  constructor(
    readonly provider: string,
    private readonly script: Array<'ok' | GeneratorError['kind']>,
    readonly terms = { commercialUse: true, kidsContent: true },
    private readonly isConfigured = true,
  ) {
    this.name = provider;
  }
  configured(): boolean {
    return this.isConfigured;
  }
  modelFor(): string {
    return `${this.provider}-model`;
  }
  async generate(r: PipelineGenerateRequest): Promise<PipelineImage[]> {
    const step = this.script[Math.min(this.calls++, this.script.length - 1)];
    if (step !== 'ok') throw new GeneratorError(`${this.provider} ${step}`, step, this.provider);
    return [{ bytes: PNG, contentType: 'image/png', seed: r.seed ?? 0, widthPx: r.widthPx, heightPx: r.heightPx, provider: this.provider, model: this.modelFor(), costMicros: 1000 }];
  }
}

describe('FallbackImageGenerator (Higgsfield first, Together fallback)', () => {
  it('SEED-2 uses the first provider when it works and records provider + model (MOD-5)', async () => {
    const h = new Scripted('higgsfield', ['ok']);
    const t = new Scripted('together', ['ok']);
    const res = await new FallbackImageGenerator([h, t], { retryBudget: 2, sleep: noSleep }).generate(req());
    expect(res).toMatchObject({ provider: 'higgsfield', model: 'higgsfield-model', costMicrosByProvider: { higgsfield: 1000 } });
    expect(t.calls).toBe(0);
  });

  it('SEED-2 retries errors within the budget, then falls back; nsfw falls back at once', async () => {
    const h = new Scripted('higgsfield', ['error', 'timeout']);
    const t = new Scripted('together', ['ok']);
    const res = await new FallbackImageGenerator([h, t], { retryBudget: 2, sleep: noSleep }).generate(req());
    expect(res.provider).toBe('together');
    expect(res.attempts.map((a) => `${a.provider}:${a.outcome}`)).toEqual(['higgsfield:error', 'higgsfield:timeout', 'together:ok']);

    const h2 = new Scripted('higgsfield', ['nsfw']);
    const res2 = await new FallbackImageGenerator([h2, new Scripted('together', ['ok'])], { retryBudget: 3, sleep: noSleep }).generate(req());
    expect(h2.calls).toBe(1);
    expect(res2.provider).toBe('together');
  });

  it('SEED-2 a quality-gate reject retries with a new seed and costs are counted per provider, rejected images included (SEED-4)', async () => {
    const h = new Scripted('higgsfield', ['ok']);
    const t = new Scripted('together', ['ok']);
    const seeds: number[] = [];
    const res = await new FallbackImageGenerator([h, t], { retryBudget: 2, sleep: noSleep }).generate(req(), {
      gate: async (img) => {
        seeds.push(img.seed);
        return img.provider === 'higgsfield' ? 'shaded' : null;
      },
    });
    expect(res.provider).toBe('together');
    expect(new Set(seeds.slice(0, 2)).size).toBe(2);
    expect(res.costMicrosByProvider).toEqual({ higgsfield: 2000, together: 1000 });
  });

  it('EC-SEED-01 every provider refusing raises ChainExhaustedError with refused=true; not-configured or terms-excluded providers are skipped (EC-SEED-06)', async () => {
    const chain = new FallbackImageGenerator(
      [new Scripted('higgsfield', ['refused']), new Scripted('together', ['nsfw']), new Scripted('nokids', ['ok'], { commercialUse: true, kidsContent: false }), new Scripted('unset', ['ok'], undefined, false)],
      { retryBudget: 2, sleep: noSleep },
    );
    const err = await chain.generate(req(), { terms: { kidsContent: true } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ChainExhaustedError);
    expect((err as ChainExhaustedError).refused).toBe(true);
    expect((err as ChainExhaustedError).attempts.map((a) => a.provider)).toEqual(['higgsfield', 'together']);
    expect(chain.configured('outline', { kidsContent: true }).map((p) => p.provider)).toEqual(['higgsfield', 'together']);
  });

  it('SEED-2 M1-F01 IMAGE_GENERATOR_DRIVER picks the providers; buildImageChain reads provider order, endpoints and models from settings (not code); keys from env', async () => {
    const settings = PipelineSettings.fromObject({
      IMAGE_PROVIDER_ORDER: 'higgsfield,together',
      HIGGSFIELD_OUTLINE_ENDPOINT: '/v1/hf/outline',
      HIGGSFIELD_OUTLINE_MODEL: 'hf-model',
      TOGETHER_IMAGE_OUTLINE_MODEL: 'tg-model',
    });
    const { fetchImpl, calls } = mockFetch([
      () => json({ status: 'nsfw', request_id: 'n' }),
      () => json({ data: [{ b64_json: PNG.toString('base64') }] }),
    ]);
    const env = { HIGGSFIELD_KEY_ID: 'a', HIGGSFIELD_KEY_SECRET: 'b', HIGGSFIELD_BASE_URL: 'https://hf.test', TOGETHER_API_KEY: 'c', TOGETHER_BASE_URL: 'https://tg.test' };
    const chain = buildImageChain('fallback', env, settings, { fetchImpl });
    expect(chain.providers.map((p) => p.provider)).toEqual(['higgsfield', 'together']);
    const res = await chain.generate(req());
    expect(calls[0].url).toBe('https://hf.test/v1/hf/outline');
    expect(calls[1].url).toBe('https://tg.test/v1/images/generations');
    expect(res).toMatchObject({ provider: 'together', model: 'tg-model' });
    // With nothing configured, the chain has no usable provider for outlines.
    expect(buildImageChain('higgsfield', env, settings).providers.map((p) => p.provider)).toEqual(['higgsfield']);
    expect(buildImageChain('together', env, settings).providers.map((p) => p.provider)).toEqual(['together']);
    expect(buildImageChain('mock', env, settings).providers.map((p) => p.provider)).toEqual(['placeholder']);
    const empty = buildImageChain('fallback', { ...env, HIGGSFIELD_KEY_ID: '', TOGETHER_API_KEY: '' }, settings, { fetchImpl });
    expect(empty.configured('outline')).toEqual([]);
  });
});

describe('pipeline trial contact sheet (coordinator B)', () => {
  it('SEED-2 runs the same prompts across candidates and writes an HTML sheet with pass/fail, overlap and cost', async () => {
    const candidates: TrialCandidate[] = [
      { label: 'Placeholder A', provider: 'placeholder', endpoint: '', model: '', costMicrosPerImage: 10_000 },
      { label: 'Broken <B>', provider: 'together', endpoint: '', model: 'x' },
    ];
    const broken = new Scripted('together', ['error']);
    const cells = await runTrial({
      candidates,
      generators: [new PlaceholderImageGenerator({ costMicrosPerImage: 10_000 }), broken],
      scenes: ['building a sandcastle together', 'flying a kite on the shore'],
      imaging: fakeImaging(),
      templates: new TemplateStore(),
      sizes: [{ code: '8x10', widthIn: 8, heightIn: 10, linePt: 1.5 }],
      minRegionMm: 2.5,
    });
    expect(cells).toHaveLength(4);
    expect(cells.filter((c) => c.candidate === 'Placeholder A').every((c) => c.passed && c.costMicros === 10_000)).toBe(true);
    expect(cells.filter((c) => c.candidate === 'Broken <B>').every((c) => !c.ok && c.error?.startsWith('error'))).toBe(true);
    const html = contactSheetHtml(candidates, ['building a sandcastle together', 'flying a kite on the shore'], cells);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('2/2</b> passed');
    expect(html).toContain('Broken &lt;B&gt;');
    expect(html).not.toContain('Broken <B>');
    expect(html).toContain('data:image/png;base64,');
  });
});
