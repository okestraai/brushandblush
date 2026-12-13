import { createHash } from 'node:crypto';
import { Bitmap } from '../png';
import { GeneratorError, type ImageJob, type PipelineGenerateRequest, type PipelineImage, type PipelineImageGenerator } from './types';

export interface PlaceholderOptions {
  /** Prompts containing this marker are refused (tests for EC-SEED-01). */
  refuseMarker?: string;
  /** Prompts containing this marker come back shaded unless the prompt carries the strict suffix (EC-SEED-02). */
  shadeMarker?: string;
  costMicrosPerImage?: number;
}

/**
 * Default generator for dev, tests and the CI proof run: deterministic ~1 MP line art (closed shapes, uniform
 * strokes) drawn from a hash of prompt + seed, so duplicates, refusals and shaded output can be simulated.
 */
export class PlaceholderImageGenerator implements PipelineImageGenerator {
  readonly name = 'placeholder';
  readonly provider = 'placeholder';
  readonly terms = { commercialUse: true, kidsContent: true };

  constructor(private readonly opts: PlaceholderOptions = {}) {}

  /** Outlines only: coloured examples fall back to the imaging worker's palette fill. */
  configured(job: ImageJob): boolean {
    return job === 'outline';
  }

  modelFor(job: ImageJob): string {
    return `placeholder-${job}-v1`;
  }

  async generate(req: PipelineGenerateRequest): Promise<PipelineImage[]> {
    if (this.opts.refuseMarker && req.prompt.includes(this.opts.refuseMarker)) {
      throw new GeneratorError('placeholder refused the prompt', 'refused', this.provider);
    }
    const shaded = Boolean(this.opts.shadeMarker && req.prompt.includes(this.opts.shadeMarker) && !req.prompt.includes('STRICT:'));
    return Array.from({ length: req.count }, (_, i) => {
      const seed = (req.seed ?? 1) + i;
      const bytes = drawLineArt(req.prompt, seed, req.widthPx, req.heightPx, shaded);
      return { bytes, contentType: 'image/png', seed, widthPx: req.widthPx, heightPx: req.heightPx, provider: this.provider, model: this.modelFor(req.job), costMicros: this.opts.costMicrosPerImage ?? 0 };
    });
  }
}

/** Non-overlapping circles and boxes inside a frame, plus a ground line: every region is closed and colourable. */
export function drawLineArt(prompt: string, seed: number, w: number, h: number, shaded = false): Buffer {
  const hash = createHash('sha256').update(`${prompt}#${seed}`).digest();
  const rnd = (() => {
    let i = 0;
    return () => {
      const v = hash.readUInt16BE((i * 2) % 30) / 65535;
      i++;
      return v;
    };
  })();
  const bmp = new Bitmap(w, h);
  const stroke = Math.max(5, Math.round(Math.min(w, h) / 150));
  const m = Math.round(Math.min(w, h) * 0.05);
  bmp.rect(m, m, w - 2 * m, h - 2 * m, stroke);
  const ground = Math.round(h * (0.68 + rnd() * 0.12));
  bmp.line(m, ground, w - m, ground, stroke);
  const placed: Array<{ x: number; y: number; r: number }> = [];
  const shapes = 4 + Math.floor(rnd() * 4);
  for (let tries = 0; placed.length < shapes && tries < 60; tries++) {
    const r = Math.round(Math.min(w, h) * (0.06 + rnd() * 0.1));
    const x = Math.round(m + r + stroke + rnd() * (w - 2 * (m + r + stroke)));
    const y = Math.round(m + r + stroke + rnd() * (ground - 2 * stroke - r - (m + r + stroke)));
    if (y + r + stroke * 2 > ground) continue;
    if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + stroke * 4)) continue;
    placed.push({ x, y, r });
    if (placed.length % 3 === 0) bmp.rect(x - r, y - r, 2 * r, 2 * r, stroke);
    else bmp.circle(x, y, r, stroke);
  }
  // A few closed boxes below the ground line ("flowers in pots").
  const pots = 2 + Math.floor(rnd() * 3);
  const potW = Math.round((w - 2 * m) / (pots * 2));
  for (let i = 0; i < pots; i++) {
    const x = m + potW / 2 + i * potW * 2;
    bmp.rect(Math.round(x), ground + stroke * 3, potW, Math.round((h - m - ground) * 0.5), stroke);
  }
  if (shaded) bmp.fillRect(Math.round(w * 0.2), Math.round(h * 0.2), Math.round(w * 0.5), Math.round(h * 0.4), 128);
  return bmp.toPng();
}
