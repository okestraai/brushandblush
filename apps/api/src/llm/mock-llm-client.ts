import { createHash } from 'node:crypto';
import { CostTracker, type ChatRequest, type ChatResult, type LlmClient, type LlmTotals } from './llm-client';

export type MockHandler = (req: ChatRequest, input: Record<string, unknown> | null) => string | Promise<string>;

export interface MockLlmOptions {
  /** Override answers per label; return a string (usually JSON). */
  handlers?: Record<string, MockHandler>;
  /** Pretend cost per call, to exercise cost caps in tests. */
  costMicrosPerCall?: number;
  costCapMicros?: number | null;
}

/** Callers put structured input on one line as `INPUT: {...}` so the mock (and humans) can read it. */
export function inputLine(input: unknown): string {
  return `INPUT: ${JSON.stringify(input)}`;
}
function readInput(req: ChatRequest): Record<string, unknown> | null {
  const msg = [...req.messages].reverse().find((m) => m.role === 'user');
  const line = msg?.content.split('\n').find((l) => l.startsWith('INPUT: '));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(7)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const VARIATIONS = ['at golden hour', 'on a quiet morning', 'under string lights', 'in soft rain', 'beside a window', 'with a picnic basket', 'among wildflowers', 'in the first snow', 'with a sleepy cat', 'on a little bridge'];
const PALETTE = [
  ['Rose', '#e8a0a8'],
  ['Cream', '#f6ead2'],
  ['Sage', '#a8c3a0'],
  ['Sky', '#9cc5e0'],
  ['Sunshine', '#f4d06f'],
  ['Lavender', '#c3b1e1'],
  ['Terracotta', '#d98c6a'],
  ['Mint', '#b8e2cf'],
];

const pick = <T,>(arr: T[], seed: string, i = 0): T => arr[createHash('sha256').update(`${seed}:${i}`).digest()[0] % arr.length];
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** Default deterministic answers for the labels the pipeline uses. Same input => same answer. */
export const DEFAULT_MOCK_HANDLERS: Record<string, MockHandler> = {
  scene_expansion: (_req, input) => {
    const seeds = (input?.scenes as string[] | undefined) ?? ['a quiet scene'];
    const count = Number(input?.count ?? 10);
    const scenes: string[] = [];
    for (let i = 0; scenes.length < count && i < count * 4; i++) {
      const s = `${seeds[i % seeds.length]} ${VARIATIONS[Math.floor(i / seeds.length) % VARIATIONS.length]}`;
      if (!scenes.includes(s)) scenes.push(s);
    }
    return JSON.stringify({ scenes });
  },
  design_metadata: (_req, input) => {
    const scene = String(input?.scene ?? 'A scene');
    const kids = input?.audience === 'kids';
    const colours = [0, 1, 2, 3, 4].map((i) => pick(PALETTE, scene, i)).filter((c, i, a) => a.findIndex((x) => x[0] === c[0]) === i);
    return JSON.stringify({
      title: titleCase(scene.split(' ').slice(0, 6).join(' ')),
      description: `${titleCase(scene)}: a ${input?.detailLevel ?? 'medium'} colouring outline${kids ? ' for young artists' : ' for two'}.`,
      tags: [String(input?.category ?? 'scene'), String(input?.detailLevel ?? 'medium'), kids ? 'kids' : 'couples', scene.split(' ')[1] ?? 'scene'].map((t) => t.toLowerCase()),
      detailLevel: input?.detailLevel ?? 'medium',
      ageBand: kids ? (input?.ageBand ?? 'age_6_8') : null,
      colourGuide: { palette: colours.map(([name, hex]) => ({ name, hex })), notes: 'Start with the large areas, then add the small details.' },
    });
  },
  text_check: () => JSON.stringify({ ok: true, reasons: [] }),
};

export class MockLlmClient implements LlmClient {
  readonly name = 'mock';
  readonly calls: ChatRequest[] = [];
  private readonly tracker: CostTracker;
  private readonly handlers: Record<string, MockHandler>;

  constructor(private readonly opts: MockLlmOptions = {}) {
    this.tracker = new CostTracker(opts.costCapMicros ?? null);
    this.handlers = { ...DEFAULT_MOCK_HANDLERS, ...opts.handlers };
  }

  totals(): LlmTotals {
    return this.tracker.totals();
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    this.tracker.assertBudget(req.label);
    this.calls.push(req);
    const handler = this.handlers[req.label];
    const text = handler ? await handler(req, readInput(req)) : 'ok';
    const usage = { promptTokens: Math.ceil(req.messages.reduce((n, m) => n + m.content.length, 0) / 4), completionTokens: Math.ceil(text.length / 4) };
    const costMicros = this.opts.costMicrosPerCall ?? 0;
    this.tracker.add(req.label, usage, costMicros);
    return { text, model: 'mock-llm', usage, costMicros, attempts: 1 };
  }
}
