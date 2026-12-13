import { Inject, Injectable } from '@nestjs/common';
import { CONTENT_CLASSIFIER, type ClassificationResult, type ContentClassifier } from '../providers/safety/content-classifier';
import { HASH_MATCHER, type HashMatchResult, type HashMatcher } from '../providers/safety/hash-matcher';

export type SafetyOutcome = 'csam' | 'refuse' | 'review' | 'pass';

export interface SafetyScan {
  outcome: SafetyOutcome;
  hash: HashMatchResult;
  classification: ClassificationResult | null;
  reasons: string[];
}

/**
 * One scan for every customer image (MOD-8, MOD-9): custom uploads, their outlines (MOD-11) and review photos
 * (QA M2-F01: reviews can call this too). Hash matching runs first; on a match the classifier is not even called.
 * `csam` = known hash match or the classifier's child-with-nudity refusal: the caller runs the MOD-10 path.
 */
@Injectable()
export class ImageSafetyService {
  constructor(
    @Inject(CONTENT_CLASSIFIER) private readonly classifier: ContentClassifier,
    @Inject(HASH_MATCHER) private readonly hashes: HashMatcher,
  ) {}

  async hashOnly(image: Buffer): Promise<HashMatchResult> {
    return this.hashes.match(image);
  }

  async scan(image: Buffer, contentType: string): Promise<SafetyScan> {
    const hash = await this.hashes.match(image);
    if (hash.matched) return { outcome: 'csam', hash, classification: null, reasons: ['hash_match'] };
    const classification = await this.classifier.classify(image, contentType);
    if (classification.verdict === 'refuse' && classification.reasons.includes('minor_with_nudity')) {
      return { outcome: 'csam', hash, classification, reasons: classification.reasons };
    }
    return { outcome: classification.verdict, hash, classification, reasons: classification.reasons };
  }
}
