import { loadEnv } from '@bb/config';
import { MockFulfilmentProvider, quoteFromTable } from '../src/providers/fulfilment/fulfilment-provider';
import { MockImageGenerator } from '../src/providers/image/image-generator';
import { LocalStorageService } from '../src/providers/storage/local-storage.service';
import { assertSafeKey } from '../src/providers/storage/storage-service';
import { createTestApp, type TestApp } from './helpers';

const US = { name: 'A', line1: '1 Main St', city: 'Houston', region: 'TX', postalCode: '77002', country: 'US' };

describe('Provider mocks', () => {
  it('FulfilmentProvider: quotes from the rate table, US only, with oversize surcharge (CHK-4)', async () => {
    const rates = quoteFromTable(US, [{ sizeCode: '8x10', kit: 'full_kit', quantity: 2, supplySkus: [] }]);
    expect(rates.map((r) => r.methodCode)).toEqual(['standard', 'expedited', 'express']);
    expect(rates[0].amountCents).toBe(599 + 2 * 150);
    const big = quoteFromTable(US, [{ sizeCode: '16x20', kit: 'outline_only', quantity: 1, supplySkus: [] }]);
    expect(big[0].amountCents).toBe(599 + 50 + 400);
    expect(quoteFromTable({ ...US, country: 'CA' }, [{ sizeCode: '8x10', kit: 'full_kit', quantity: 1, supplySkus: [] }])).toEqual([]);
    expect(rates.every((r) => Number.isInteger(r.amountCents))).toBe(true);
  });

  it('FulfilmentProvider: submit, advance, status, cancel', async () => {
    const ff = new MockFulfilmentProvider();
    const { partnerRef } = await ff.submitOrder({ orderId: 'o1', orderNumber: 'BB-1', address: US, methodCode: 'standard', lines: [] });
    expect((await ff.getStatus(partnerRef)).status).toBe('submitted');
    ff.advance(partnerRef, 'shipped');
    expect(await ff.getStatus(partnerRef)).toMatchObject({ status: 'shipped', carrier: 'USPS' });
    expect((await ff.cancel(partnerRef)).cancelled).toBe(false);
  });

  it('ImageGenerator: deterministic placeholder candidates', async () => {
    const gen = new MockImageGenerator();
    const a = await gen.generate({ prompt: 'Two people dancing', templateId: 't1@1', count: 2, orientation: 'portrait', seed: 7 });
    const b = await gen.generate({ prompt: 'Two people dancing', templateId: 't1@1', count: 2, orientation: 'portrait', seed: 7 });
    expect(a).toHaveLength(2);
    expect(a[0].bytes.equals(b[0].bytes)).toBe(true);
    expect(a[0].contentType).toBe('image/svg+xml');
  });

  it('StorageService: refuses keys that escape their container', () => {
    for (const bad of ['../x', '/abs', 'a//b', 'a\\b', '']) expect(() => assertSafeKey(bad)).toThrow();
    expect(() => assertSafeKey('designs/x/preview.svg')).not.toThrow();
  });

  describe('StorageService (local driver) signed URLs over HTTP', () => {
    let t: TestApp;
    beforeAll(async () => {
      t = await createTestApp();
    });
    afterAll(() => t.close());

    it('serves a valid signed URL, and rejects tampered or expired ones', async () => {
      const env = loadEnv();
      const storage = new LocalStorageService(env.STORAGE_LOCAL_DIR, env.STORAGE_SIGNING_SECRET, env.API_PUBLIC_URL);
      await storage.put({ container: 'previews', key: 'test/hello.svg', body: Buffer.from('<svg/>'), contentType: 'image/svg+xml' });
      const url = new URL(await storage.signedUrl('previews', 'test/hello.svg', { ttlSeconds: 60 }));
      const path = url.pathname + url.search;
      const ok = await t.http().get(path).expect(200);
      expect(ok.headers['content-type']).toContain('image/svg+xml');
      await t.http().get(path.replace(/sig=[^&]+/, 'sig=AAAA')).expect(404);
      await t.http().get(url.pathname).expect(404);
      // Signed two minutes ago with a 60 s lifetime (negative lifetimes are refused since M1-F08b).
      const realNow = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(realNow - 120_000);
      const expired = new URL(await storage.signedUrl('previews', 'test/hello.svg', { ttlSeconds: 60 }));
      clock.mockRestore();
      await t.http().get(expired.pathname + expired.search).expect(404);
      // The masters container is private: a signature for previews does not open masters.
      await t.http().get(path.replace('/previews/', '/masters/')).expect(404);
    });
  });
});
