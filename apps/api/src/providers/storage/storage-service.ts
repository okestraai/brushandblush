import type { Readable } from 'node:stream';
import type { StorageContainer } from '@bb/contracts';

/**
 * Private object storage (Azure Blob in production; local filesystem or Azurite in dev).
 * Every container is private. Browsers only ever get short-lived signed URLs from `signedUrl`,
 * issued by the asset service (catalog-gate-engineer, M2) after its checks.
 */
export const STORAGE_SERVICE = Symbol('STORAGE_SERVICE');

export interface PutObjectInput {
  container: StorageContainer;
  key: string;
  body: Buffer;
  contentType: string;
}

export interface SignedUrlOptions {
  /** Lifetime in seconds. Previews: SIGNED_PREVIEW_TTL_SECONDS; downloads: DOWNLOAD_LINK_TTL_HOURS. */
  ttlSeconds: number;
  /** Optional download filename (sets Content-Disposition: attachment). */
  downloadName?: string;
}

export interface StorageService {
  readonly name: string;
  ensureContainers(): Promise<void>;
  put(input: PutObjectInput): Promise<void>;
  get(container: StorageContainer, key: string): Promise<Buffer>;
  stream(container: StorageContainer, key: string): Promise<{ stream: Readable; contentType: string }>;
  exists(container: StorageContainer, key: string): Promise<boolean>;
  delete(container: StorageContainer, key: string): Promise<void>;
  signedUrl(container: StorageContainer, key: string, options: SignedUrlOptions): Promise<string>;
}

/** Keys are relative, slash-separated and never escape their container. */
export function assertSafeKey(key: string): void {
  if (!key || key.length > 1024 || key.startsWith('/') || key.includes('\\') || key.split('/').some((p) => p === '..' || p === '' || p === '.')) {
    throw new Error(`storage: unsafe key "${key}"`);
  }
}
