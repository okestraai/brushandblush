import { createHash } from 'node:crypto';
import { GeneratorError, type PipelineGenerateRequest, type PipelineImage, type PipelineImageGenerator, type ProviderTerms } from '../src/generators';
import type { CheckResult, CleanResult, ImagingClient, PreviewResult, SizeSpec, TraceResult } from '../src/imaging';

/** 1x1 white PNG, used for previews and coloured examples from the fake worker. */
export const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAG7buVgAAAABJRU5ErkJggg==';
export const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 125"><path d="M10 10 L90 10 L90 115 L10 115 Z" fill="none" stroke="#000"/></svg>';

/**
 * Stand-in for the Python imaging worker (its own tests live in apps/imaging). Images from `ScriptedGenerator`
 * carry their prompt as JSON; a prompt containing SHADE (without the strict suffix) comes back "shaded", and an
 * image whose hash is already known is a duplicate. Any other bytes (e.g. placeholder PNGs) pass.
 */
export function fakeImaging(opts: { offered?: (size: SizeSpec) => boolean } = {}): ImagingClient & { calls: Record<string, number>; requiredSeen: string[][] } {
  const calls: Record<string, number> = {};
  const requiredSeen: string[][] = [];
  const count = (k: string) => (calls[k] = (calls[k] ?? 0) + 1);
  const hash = (b64: string) => createHash('sha256').update(b64).digest('hex').slice(0, 16);
  return {
    calls,
    requiredSeen,
    async clean(imageB64: string): Promise<CleanResult> {
      count('clean');
      let reasons: string[] = [];
      try {
        const meta = JSON.parse(Buffer.from(imageB64, 'base64').toString('utf8')) as { prompt?: string };
        if (meta.prompt?.includes('SHADE') && !meta.prompt.includes('STRICT:')) reasons = ['shaded'];
      } catch {
        /* a real image */
      }
      return { passed: reasons.length === 0, reasons, greyShare: 0, colourShare: 0, widthPx: 896, heightPx: 1120, phash: hash(imageB64), cleanedB64: imageB64 };
    },
    async check(_b64: string, p: { phash: string; existingHashes: Array<{ id: string; hash: string }> }): Promise<CheckResult> {
      count('check');
      const dup = p.existingHashes.find((h) => h.hash === p.phash);
      return { passed: !dup, reasons: dup ? ['duplicate'] : [], inkShare: 0.08, linePx: 6, gapLeaks: 0, regions: 12, phash: p.phash, duplicateOf: dup?.id ?? null, duplicateDistance: dup ? 0 : null };
    },
    async trace(_b64: string, p: { sizes: SizeSpec[]; requiredSizes?: string[] }): Promise<TraceResult> {
      count('trace');
      requiredSeen.push(p.requiredSizes ?? []);
      // Mirrors the worker's SIZE-1 rule: a required size that is not colourable fails the trace.
      const reasons = p.sizes.filter((s) => p.requiredSizes?.includes(s.code) && opts.offered && !opts.offered(s)).map((s) => `size_not_colourable:${s.code}`);
      return {
        passed: reasons.length === 0,
        reasons,
        overlap: { precision: 0.97, recall: 0.96, regions_cleaned: 12, regions_rendered: 12 },
        vectorGapLeaks: 0,
        paths: 9,
        segments: 120,
        sizes: p.sizes.map((s) => ({ code: s.code, linePt: s.linePt, smallestRegionMm: 4, offered: opts.offered ? opts.offered(s) : true })),
        svg: SVG,
      };
    },
    async masters(svg: string, sizes: SizeSpec[]) {
      count('masters');
      return { masters: sizes.map((s) => ({ code: s.code, linePt: s.linePt, svg })) };
    },
    async preview(): Promise<PreviewResult> {
      count('preview');
      return { widthPx: 1, heightPx: 1, pngB64: TINY_PNG_B64 };
    },
    async coloured(): Promise<PreviewResult> {
      count('coloured');
      return { widthPx: 1, heightPx: 1, pngB64: TINY_PNG_B64 };
    },
    async close() {
      /* nothing */
    },
  };
}

/**
 * Deterministic outline provider for runner tests. A prompt containing REFUSE is refused (EC-SEED-01).
 * Each image is the JSON {prompt, seed}, so the fake worker can see what was asked.
 */
export class ScriptedGenerator implements PipelineImageGenerator {
  readonly name: string;
  readonly prompts: string[] = [];
  constructor(
    readonly provider = 'scripted',
    private readonly opts: { costMicrosPerImage?: number; terms?: ProviderTerms; fail?: boolean } = {},
  ) {
    this.name = provider;
  }
  get terms(): ProviderTerms {
    return this.opts.terms ?? { commercialUse: true, kidsContent: true };
  }
  configured(job: 'outline' | 'coloured'): boolean {
    return job === 'outline';
  }
  modelFor(): string {
    return `${this.provider}-v1`;
  }
  async generate(req: PipelineGenerateRequest): Promise<PipelineImage[]> {
    this.prompts.push(req.prompt);
    if (this.opts.fail) throw new GeneratorError(`${this.provider} is down`, 'error', this.provider);
    if (req.prompt.includes('REFUSE')) throw new GeneratorError(`${this.provider} refused`, 'refused', this.provider);
    return Array.from({ length: req.count }, (_, i) => ({
      bytes: Buffer.from(JSON.stringify({ prompt: req.prompt, seed: (req.seed ?? 0) + i, key: req.idempotencyKey })),
      contentType: 'image/png',
      seed: (req.seed ?? 0) + i,
      widthPx: req.widthPx,
      heightPx: req.heightPx,
      provider: this.provider,
      model: this.modelFor(),
      costMicros: this.opts.costMicrosPerImage ?? 0,
    }));
  }
}
