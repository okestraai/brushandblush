import { GeneratorError, type ImageJob, type PipelineGenerateRequest, type PipelineImage, type PipelineImageGenerator, type ProviderTerms } from './types';
import { realSleep, type Sleep } from './http';

export interface Attempt {
  provider: string;
  model: string;
  outcome: 'ok' | 'quality_reject' | GeneratorError['kind'];
  reason?: string;
}

export interface ChainResult {
  images: PipelineImage[];
  provider: string;
  model: string;
  attempts: Attempt[];
  /** Images paid for, including rejected ones, per provider (SEED-4). */
  costMicrosByProvider: Record<string, number>;
}

/** Quality gate hook: return null to accept the image, or a rejection reason. */
export type QualityGate = (img: PipelineImage, attempt: number) => Promise<string | null>;

export class ChainExhaustedError extends Error {
  constructor(
    readonly attempts: Attempt[],
    readonly costMicrosByProvider: Record<string, number>,
    readonly refused: boolean,
  ) {
    super(`every image provider failed: ${attempts.map((a) => `${a.provider}:${a.outcome}`).join(', ') || 'none configured'}`);
    this.name = 'ChainExhaustedError';
  }
}

/**
 * Higgsfield first, then Together (DECISIONS 2026-12-13). Per provider, up to `retryBudget` attempts:
 *  - throttled: wait (Retry-After) and retry within the budget, then fall back;
 *  - error / timeout / canceled: retry within the budget, then fall back;
 *  - nsfw / refused: fall back at once (the same prompt will be refused again);
 *  - quality-gate reject: retry within the budget (new seed), then fall back.
 * Providers that are not configured for the job, or whose terms do not allow this collection, are skipped.
 */
export class FallbackImageGenerator {
  constructor(
    readonly providers: PipelineImageGenerator[],
    private readonly opts: { retryBudget: number; sleep?: Sleep } = { retryBudget: 2 },
  ) {}

  configured(job: ImageJob, terms?: Partial<ProviderTerms>): PipelineImageGenerator[] {
    return this.providers.filter((p) => p.configured(job) && allows(p.terms, terms));
  }

  async generate(req: PipelineGenerateRequest, opts: { gate?: QualityGate; terms?: Partial<ProviderTerms> } = {}): Promise<ChainResult> {
    const attempts: Attempt[] = [];
    const cost: Record<string, number> = {};
    const sleep = this.opts.sleep ?? realSleep;
    const chain = this.configured(req.job, opts.terms);
    for (const p of chain) {
      const model = p.modelFor(req.job);
      for (let n = 1; n <= Math.max(1, this.opts.retryBudget); n++) {
        try {
          const images = await p.generate({ ...req, seed: (req.seed ?? 1) + (n - 1) * 1000, idempotencyKey: `${req.idempotencyKey}:${p.provider}:${n}` });
          for (const img of images) cost[p.provider] = (cost[p.provider] ?? 0) + img.costMicros;
          if (opts.gate) {
            const kept: PipelineImage[] = [];
            let lastReason = '';
            for (const img of images) {
              const reason = await opts.gate(img, n);
              if (reason === null) kept.push(img);
              else lastReason = reason;
            }
            if (!kept.length) {
              attempts.push({ provider: p.provider, model, outcome: 'quality_reject', reason: lastReason });
              continue;
            }
            attempts.push({ provider: p.provider, model, outcome: 'ok' });
            return { images: kept, provider: p.provider, model, attempts, costMicrosByProvider: cost };
          }
          attempts.push({ provider: p.provider, model, outcome: 'ok' });
          return { images, provider: p.provider, model, attempts, costMicrosByProvider: cost };
        } catch (e) {
          const err = e instanceof GeneratorError ? e : new GeneratorError(e instanceof Error ? e.message : String(e), 'error', p.provider);
          attempts.push({ provider: p.provider, model, outcome: err.kind, reason: err.message.slice(0, 200) });
          if (err.kind === 'nsfw' || err.kind === 'refused' || err.kind === 'not_configured') break;
          if (err.kind === 'throttled' && n < this.opts.retryBudget) await sleep(err.retryAfterMs ?? 2_000);
        }
      }
    }
    const refused = attempts.length > 0 && attempts.every((a) => a.outcome === 'nsfw' || a.outcome === 'refused');
    throw new ChainExhaustedError(attempts, cost, refused);
  }
}

function allows(have: ProviderTerms, need?: Partial<ProviderTerms>): boolean {
  if (!need) return true;
  return (!need.commercialUse || have.commercialUse) && (!need.kidsContent || have.kidsContent);
}
