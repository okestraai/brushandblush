import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';

/**
 * MOD-9: known-CSAM hash matching (e.g. PhotoDNA / industry hash lists) on every upload before anything
 * else happens. Vendors approve customers before granting access; the owner applies early (DECISIONS
 * 2026-12-13). A match freezes the upload (status `frozen`), blocks the account and starts the
 * MOD-10 reporting procedure. It is never shown to a moderator as a normal review item.
 */
export const HASH_MATCHER = Symbol('HASH_MATCHER');

export interface HashMatchResult {
  provider: string;
  matched: boolean;
  /** Opaque vendor reference for the report; never the image. */
  matchRef?: string;
  /** Our own perceptual hash, stored on the upload for near-duplicate checks. */
  perceptualHash?: string;
}

export interface HashMatcher {
  readonly name: string;
  match(image: Buffer): Promise<HashMatchResult>;
}

/**
 * Dev/test matcher. Never matches real content. Matches only bytes whose sha256 is on its in-memory
 * test list (`addTestHash`), so tests can exercise the freeze path.
 */
@Injectable()
export class MockHashMatcher implements HashMatcher {
  readonly name = 'mock';
  private readonly list = new Set<string>();

  addTestHash(image: Buffer): void {
    this.list.add(createHash('sha256').update(image).digest('hex'));
  }

  async match(image: Buffer): Promise<HashMatchResult> {
    const sha = createHash('sha256').update(image).digest('hex');
    return { provider: this.name, matched: this.list.has(sha), matchRef: this.list.has(sha) ? `mock-${sha.slice(0, 12)}` : undefined, perceptualHash: sha.slice(0, 16) };
  }
}
