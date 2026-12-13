import { Injectable } from '@nestjs/common';

/**
 * MOD-8: nudity / sexual-content (and other unsafe-content) classification of every custom upload and
 * review photo BEFORE conversion or display. The vendor is not chosen yet; this is the seam.
 */
export const CONTENT_CLASSIFIER = Symbol('CONTENT_CLASSIFIER');

export type ClassifierLabel = 'nudity' | 'sexual' | 'violence' | 'minor_present' | 'text_overlay' | 'logo_or_trademark' | 'celebrity';

export interface ClassificationResult {
  provider: string;
  /** 0..1 per label. Labels the vendor did not score are absent. */
  scores: Partial<Record<ClassifierLabel, number>>;
  /**
   * Decision under the vendor-independent policy in `decide()`:
   * `pass` -> may convert; `review` -> moderation queue; `refuse` -> stop with a plain reason.
   */
  verdict: 'pass' | 'review' | 'refuse';
  reasons: string[];
}

export interface ContentClassifier {
  readonly name: string;
  classify(image: Buffer, contentType: string): Promise<ClassificationResult>;
}

/**
 * Policy (PRD §6/§9): custom is general rating only. Photos with children in ordinary family settings
 * are allowed, but a child together with any nudity/sexual signal is refused outright and escalated.
 */
export function decide(provider: string, scores: ClassificationResult['scores']): ClassificationResult {
  const s = (k: ClassifierLabel) => scores[k] ?? 0;
  const reasons: string[] = [];
  if (s('minor_present') >= 0.5 && (s('nudity') >= 0.2 || s('sexual') >= 0.2)) {
    return { provider, scores, verdict: 'refuse', reasons: ['minor_with_nudity'] };
  }
  if (s('nudity') >= 0.8 || s('sexual') >= 0.8) reasons.push('adult_content');
  if (s('violence') >= 0.8) reasons.push('violence');
  if (reasons.length) return { provider, scores, verdict: 'refuse', reasons };
  for (const k of ['nudity', 'sexual', 'violence', 'celebrity', 'logo_or_trademark'] as const) if (s(k) >= 0.4) reasons.push(`review_${k}`);
  return { provider, scores, verdict: reasons.length ? 'review' : 'pass', reasons };
}

/**
 * Dev/test classifier. Scores are all zero unless the image bytes contain a marker such as
 * `BB_TEST:nudity=0.9,minor_present=0.7` — so tests can drive every branch without real images.
 */
@Injectable()
export class MockContentClassifier implements ContentClassifier {
  readonly name = 'mock';
  async classify(image: Buffer, _contentType?: string): Promise<ClassificationResult> {
    const marker = /BB_TEST:([a-z_=0-9.,]+)/.exec(image.toString('latin1'));
    const scores: ClassificationResult['scores'] = {};
    for (const pair of marker?.[1].split(',') ?? []) {
      const [k, v] = pair.split('=');
      if (k && v) scores[k as ClassifierLabel] = Number(v);
    }
    return decide(this.name, scores);
  }
}
