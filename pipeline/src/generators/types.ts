import type { GenerateRequest, GeneratedImage, ImageGenerator } from '../../../apps/api/src/providers/image/image-generator';

/**
 * SEED-2: the image model sits behind the platform's `ImageGenerator` interface
 * (apps/api/src/providers/image/image-generator.ts). The pipeline extends it with what the
 * Higgsfield-first chain needs: the job kind, an optional reference image, an idempotency key, and
 * per-image provider/model/cost so every candidate records where it came from (MOD-5, SEED-4).
 */
export type ImageJob = 'outline' | 'coloured';

/** ~1 MP per DECISIONS "Every outline master is a vector": generation size no longer limits print size. */
export const GENERATION_PX = {
  portrait: { widthPx: 896, heightPx: 1120 },
  landscape: { widthPx: 1120, heightPx: 896 },
  square: { widthPx: 1024, heightPx: 1024 },
} as const;

export interface PipelineGenerateRequest extends GenerateRequest {
  job: ImageJob;
  negativePrompt?: string;
  widthPx: number;
  heightPx: number;
  /** Stable per row + attempt, sent as Idempotency-Key so a retried submit is not billed twice. */
  idempotencyKey: string;
  /** Coloured examples: the outline rendered from the vector, as PNG. */
  referenceImage?: Buffer;
}

export interface PipelineImage extends GeneratedImage {
  provider: string;
  model: string;
  costMicros: number;
  /** Provider-side id or URL, for audit only (outputs are downloaded at once; Higgsfield keeps them ~7 days). */
  sourceRef?: string;
}

/** What a provider's terms allow. Checked per collection before any run (EC-SEED-06, EC-GEN-07). */
export interface ProviderTerms {
  commercialUse: boolean;
  kidsContent: boolean;
}

export interface PipelineImageGenerator extends ImageGenerator {
  readonly provider: string;
  readonly terms: ProviderTerms;
  /** False when the endpoint/model for this job is not set in settings: the chain skips it. */
  configured(job: ImageJob): boolean;
  modelFor(job: ImageJob): string;
  generate(req: PipelineGenerateRequest): Promise<PipelineImage[]>;
}

export type GeneratorErrorKind = 'error' | 'timeout' | 'throttled' | 'nsfw' | 'refused' | 'canceled' | 'not_configured';

export class GeneratorError extends Error {
  constructor(
    message: string,
    readonly kind: GeneratorErrorKind,
    readonly provider: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'GeneratorError';
  }
}

export type { GenerateRequest, GeneratedImage, ImageGenerator };
