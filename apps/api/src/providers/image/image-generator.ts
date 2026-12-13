import { Injectable } from '@nestjs/common';
import { placeholderSvg } from './placeholder';

/** SEED-3 / ADM-2: the image model sits behind this interface (model choice is owner decision D3). */
export const IMAGE_GENERATOR = Symbol('IMAGE_GENERATOR');

export interface GenerateRequest {
  prompt: string;
  /** Prompt template id + version, stored with every candidate (ADM-2). */
  templateId: string;
  count: number;
  orientation: 'portrait' | 'landscape' | 'square';
  seed?: number;
}

export interface GeneratedImage {
  bytes: Buffer;
  contentType: string;
  seed: number;
  widthPx: number;
  heightPx: number;
}

export interface ImageGenerator {
  readonly name: string;
  generate(req: GenerateRequest): Promise<GeneratedImage[]>;
}

@Injectable()
export class MockImageGenerator implements ImageGenerator {
  readonly name = 'mock';
  async generate(req: GenerateRequest): Promise<GeneratedImage[]> {
    const base = req.seed ?? 1;
    return Array.from({ length: req.count }, (_, i) => {
      const { svg, w, h } = placeholderSvg(req.prompt.slice(0, 40), req.orientation, base + i);
      return { bytes: Buffer.from(svg), contentType: 'image/svg+xml', seed: base + i, widthPx: w, heightPx: h };
    });
  }
}
