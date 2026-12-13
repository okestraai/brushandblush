import type { Readable } from 'node:stream';
import { BlobSASPermissions, BlobServiceClient } from '@azure/storage-blob';
import { STORAGE_CONTAINERS, type StorageContainer } from '@bb/contracts';
import { assertSafeKey, type PutObjectInput, type SignedUrlOptions, type StorageService } from './storage-service';

/**
 * Azure Blob Storage (production) or Azurite (compose). Containers are private (no public access level);
 * reads from browsers go through user-delegation-free service SAS URLs signed with the account key.
 * Separate storage account from DocuIntelli (CLAUDE.md rule).
 */
export class AzureStorageService implements StorageService {
  readonly name = 'azure';
  private readonly client: BlobServiceClient;

  constructor(connectionString: string) {
    if (!connectionString) throw new Error('AZURE_STORAGE_CONNECTION_STRING is required for STORAGE_DRIVER=azure');
    this.client = BlobServiceClient.fromConnectionString(connectionString);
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

  async signedUrl(container: StorageContainer, key: string, options: SignedUrlOptions): Promise<string> {
    return this.blob(container, key).generateSasUrl({
      permissions: BlobSASPermissions.parse('r'),
      startsOn: new Date(Date.now() - 60_000),
      expiresOn: new Date(Date.now() + options.ttlSeconds * 1000),
      ...(options.downloadName ? { contentDisposition: `attachment; filename="${options.downloadName.replace(/"/g, '')}"` } : {}),
    });
  }
}
