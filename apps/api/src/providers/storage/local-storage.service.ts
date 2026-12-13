import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { STORAGE_CONTAINERS, type StorageContainer } from '@bb/contracts';
import { assertSafeKey, assertSignedUrlTtl, type PutObjectInput, type SignedUrlOptions, type StorageService } from './storage-service';

const CONTENT_TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf', json: 'application/json' };

/**
 * Filesystem storage for dev and tests. Signed URLs point at the API's `/api/storage/local/...` route
 * with an HMAC over container, key, expiry and filename, mirroring Azure SAS semantics.
 */
export class LocalStorageService implements StorageService {
  readonly name = 'local';

  constructor(private readonly root: string, private readonly signingSecret: string, private readonly publicApiUrl: string) {}

  private path(container: StorageContainer, key: string): string {
    assertSafeKey(key);
    return join(this.root, container, ...key.split('/'));
  }

  async ensureContainers(): Promise<void> {
    await Promise.all(STORAGE_CONTAINERS.map((c) => mkdir(join(this.root, c), { recursive: true })));
  }

  async put({ container, key, body, contentType }: PutObjectInput): Promise<void> {
    const p = this.path(container, key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
    await writeFile(`${p}.meta.json`, JSON.stringify({ contentType }));
  }

  async get(container: StorageContainer, key: string): Promise<Buffer> {
    return readFile(this.path(container, key));
  }

  async stream(container: StorageContainer, key: string) {
    const p = this.path(container, key);
    let contentType = CONTENT_TYPES[key.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
    try {
      contentType = (JSON.parse(await readFile(`${p}.meta.json`, 'utf8')) as { contentType: string }).contentType;
    } catch {
      /* fall back to the extension */
    }
    await access(p);
    return { stream: createReadStream(p), contentType };
  }

  async exists(container: StorageContainer, key: string): Promise<boolean> {
    try {
      await access(this.path(container, key));
      return true;
    } catch {
      return false;
    }
  }

  async delete(container: StorageContainer, key: string): Promise<void> {
    const p = this.path(container, key);
    await rm(p, { force: true });
    await rm(`${p}.meta.json`, { force: true });
  }

  sign(container: string, key: string, exp: number, name = ''): string {
    return createHmac('sha256', this.signingSecret).update(`${container}\n${key}\n${exp}\n${name}`).digest('base64url');
  }

  verify(container: string, key: string, exp: number, name: string, sig: string): boolean {
    if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
    const expected = Buffer.from(this.sign(container, key, exp, name));
    const given = Buffer.from(sig);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  async signedUrl(container: StorageContainer, key: string, options: SignedUrlOptions): Promise<string> {
    assertSafeKey(key);
    assertSignedUrlTtl(options.ttlSeconds);
    const exp = Math.floor(Date.now() / 1000) + options.ttlSeconds;
    const name = options.downloadName ?? '';
    const qs = new URLSearchParams({ exp: String(exp), sig: this.sign(container, key, exp, name), ...(name ? { name } : {}) });
    return `${this.publicApiUrl}/api/storage/local/${container}/${key.split('/').map(encodeURIComponent).join('/')}?${qs}`;
  }
}
