import { AzureStorageService } from '../src/providers/storage/azure-storage.service';
import { stripSvgMetadata, watermarkSvgToPng, watermarkWrapperSvg } from '../src/assets/watermark';
import { sniffImageType } from '../src/reviews/image-sniff';

const AZURITE =
  'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://azurite:10000/devstoreaccount1;';

describe('AssetModule units (CAT-5, M1 signed-URL gap)', () => {
  it('signed Azure URLs use the browser-reachable endpoint when AZURE_STORAGE_PUBLIC_ENDPOINT is set', async () => {
    const internal = new AzureStorageService(AZURITE);
    const pub = new AzureStorageService(AZURITE, 'http://localhost:10010/devstoreaccount1/');
    const a = await internal.signedUrl('masters', 'designs/x/master.svg', { ttlSeconds: 60 });
    const b = await pub.signedUrl('masters', 'designs/x/master.svg', { ttlSeconds: 60 });
    expect(a.startsWith('http://azurite:10000/devstoreaccount1/masters/designs/x/master.svg?')).toBe(true);
    expect(b.startsWith('http://localhost:10010/devstoreaccount1/masters/designs/x/master.svg?')).toBe(true);
    // Same SAS query: the signature covers the resource path, not the host.
    expect(new URL(b).searchParams.get('sp')).toBe('r');
    expect(new URL(b).searchParams.get('sig')).toBeTruthy();
    expect(pub.toPublicUrl('https://elsewhere.example/x')).toBe('https://elsewhere.example/x');
  });

  it('CAT-5 SVG previews become watermarked PNGs <= 1200 px; the wrapper strips scripts and metadata', () => {
    const src = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3000 2400"><script>x()</script><path onclick="y()" d="M0 0 L3000 2400" stroke="#000"/></svg>';
    const { svg, w, h } = watermarkWrapperSvg(src);
    expect([w, h]).toEqual([1200, 960]);
    expect(svg).toContain('pattern id="bbwm"');
    expect(Buffer.from(/base64,([A-Za-z0-9+/=]+)/.exec(svg)![1], 'base64').toString()).not.toMatch(/<script|onclick/);
    const out = watermarkSvgToPng(src);
    expect(out.png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect([out.w, out.h]).toEqual([1200, 960]);
    expect(stripSvgMetadata('<?xml version="1.0"?><!--c--><svg><metadata>m</metadata></svg>')).toBe('<svg></svg>');
  });

  it('NFR-7 sniffs image types from bytes', () => {
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffImageType(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(Buffer.from('<svg>'))).toBeNull();
  });
});
