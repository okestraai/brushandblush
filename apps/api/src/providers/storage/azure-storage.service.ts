import type { Readable } from 'node:stream';
import { BlobSASPermissions, BlobServiceClient, SASProtocol } from '@azure/storage-blob';
import { STORAGE_CONTAINERS, type StorageContainer } from '@bb/contracts';
import { assertSafeKey, assertSignedUrlTtl, type PutObjectInput, type SignedUrlOptions, type StorageService } from './storage-service';

/**
 * Azure Blob Storage (production) or Azurite (compose). Containers are private (no public access level);
 * reads from browsers go through user-delegation-free service SAS URLs signed with the account key.
 * Separate storage account from DocuIntelli (CLAUDE.md rule).
 */
export class AzureStorageService implements StorageService {
  readonly name = 'azure';
  private readonly client: BlobServiceClient;

  /**
   * @param publicEndpoint Browser-reachable base for signed URLs (AZURE_STORAGE_PUBLIC_ENDPOINT). In compose the API
   *   reaches Azurite at azurite:10000, which browsers cannot resolve. The SAS signature covers the resource path,
   *   not the host, so swapping the origin + account prefix keeps the URL valid. Empty = use the client's own URL.
   */
  constructor(connectionString: string, private readonly publicEndpoint = '') {
    if (!connectionString) throw new Error('AZURE_STORAGE_CONNECTION_STRING is required for STORAGE_DRIVER=azure');
    this.client = BlobServiceClient.fromConnectionString(connectionString);
  }

  /** Rewrites a signed URL from the internal blob endpoint to the public one (catalog-gate, M2). */
  toPublicUrl(url: string): string {
    if (!this.publicEndpoint) return url;
    const internal = this.client.url.replace(/\/+$/, '');
    const pub = this.publicEndpoint.replace(/\/+$/, '');
    return url.startsWith(internal) ? pub + url.slice(internal.length) : url;
  }

  private blob(container: StorageContainer, key: string) {
    assertSafeKey(key);
    return this.client.getContainerClient(container).getBlockBlobClient(key);
  }

  async ensureContainers(): Promise<void> {
    for (const c of STORAGE_CONTAINERS) await this.client.getContainerClient(c).createIfNotExists();
  }

  async put({ container, key, body, contentType }: PutObjectInput): Promise<void> {
    await this.blob(container, key).uploadData(body, { blobHTTPHeaders: { blobContentType: contentType } });
  }

  async get(container: StorageContainer, key: string): Promise<Buffer> {
    return this.blob(container, key).downloadToBuffer();
  }

  async stream(container: StorageContainer, key: string): Promise<{ stream: Readable; contentType: string }> {
    const res = await this.blob(container, key).download();
    return { stream: res.readableStreamBody as Readable, contentType: res.contentType ?? 'application/octet-stream' };
  }

  async exists(container: StorageContainer, key: string): Promise<boolean> {
    return this.blob(container, key).exists();
  }

  async delete(container: StorageContainer, key: string): Promise<void> {
    await this.blob(container, key).deleteIfExists();
  }

  /**
   * M1-F08: SAS URLs are HTTPS-only (`spr=https`) whenever the endpoint browsers use is https, which production
   * config enforces. Only a plain-http dev endpoint (Azurite) gets `https,http`.
   */
  private sasProtocol(): SASProtocol {
    const browserFacing = this.publicEndpoint || this.client.url;
    return browserFacing.toLowerCase().startsWith('https:') ? SASProtocol.Https : SASProtocol.HttpsAndHttp;
  }

  async signedUrl(container: StorageContainer, key: string, options: SignedUrlOptions): Promise<string> {
    assertSignedUrlTtl(options.ttlSeconds);
    const url = await this.blob(container, key).generateSasUrl({
      permissions: BlobSASPermissions.parse('r'),
      protocol: this.sasProtocol(),
      startsOn: new Date(Date.now() - 60_000),
      expiresOn: new Date(Date.now() + options.ttlSeconds * 1000),
      ...(options.downloadName ? { contentDisposition: `attachment; filename="${options.downloadName.replace(/"/g, '')}"` } : {}),
    });
    return this.toPublicUrl(url);
  }
}
