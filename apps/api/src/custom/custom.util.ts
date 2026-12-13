import { randomBytes } from 'node:crypto';
import { CUSTOM_FRAME, CUSTOM_MIN_SOURCE_PPI, type CropRect, type CustomOrientation } from '@bb/contracts';

/**
 * NFR-7: the type comes from the bytes, never the file name or the browser's claim. Returns the canonical MIME
 * type for JPEG, PNG, WebP and HEIC/HEIF, or null. Polyglots (an image with an archive or markup glued on) are
 * refused outright even though only the worker's re-encoded copy is ever served.
 */
export function sniffImage(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | null {
  if (buf.length < 16) return null;
  let mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | null = null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) mime = 'image/jpeg';
  else if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) mime = 'image/png';
  else if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') mime = 'image/webp';
  else if (buf.toString('latin1', 4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(buf.toString('latin1', 8, 12))) mime = 'image/heic';
  if (!mime) return null;
  if (looksLikePolyglot(buf)) return null;
  return mime;
}

export function looksLikePolyglot(buf: Buffer): boolean {
  const head = buf.toString('latin1', 0, Math.min(buf.length, 4096)).toLowerCase();
  if (/<script|<svg|<html|<\?php|<\?xml|<!doctype/.test(head)) return true;
  // ZIP end-of-central-directory record near the end = an archive appended to the image (JPEG+ZIP polyglot).
  const tail = buf.subarray(Math.max(0, buf.length - 66_000));
  return tail.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])) && tail.includes(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
}

/** Upload ids double as storage prefixes; they never contain user data. */
export function newUploadId(): string {
  return `u${Date.now().toString(36)}${randomBytes(9).toString('hex')}`;
}

/** Every blob of an upload lives under `custom/{uploadId}/` in the private `uploads` container. */
export const keys = {
  prefix: (uploadId: string) => `custom/${uploadId}/`,
  original: (uploadId: string) => `custom/${uploadId}/original`,
  normalised: (uploadId: string) => `custom/${uploadId}/normalised.jpg`,
  clearance: (uploadId: string) => `custom/${uploadId}/clearance.json`,
  jobPrefix: (uploadId: string, jobId: string) => `custom/${uploadId}/jobs/${jobId}`,
  variant: (uploadId: string, jobId: string, i: number) => ({
    svgKey: `custom/${uploadId}/jobs/${jobId}/v${i}.svg`,
    cleanKey: `custom/${uploadId}/jobs/${jobId}/v${i}-clean.png`,
    previewKey: `custom/${uploadId}/jobs/${jobId}/v${i}-preview.png`,
  }),
  designMaster: (designId: string) => `custom/${designId}/master.svg`,
  designPreview: (designId: string) => `custom/${designId}/preview.png`,
};

/**
 * Every blob in the `uploads` container that belongs to one upload: original, working copy, clearance marker and
 * each job's variants (SVG, clean PNG, watermarked preview). Hook for account deletion (platform AccountService,
 * M1-F02) and retention, so neither has to know the layout. Picked designs live in `masters` and are not listed.
 */
export function uploadBlobKeys(uploadId: string, jobIds: string[], variants = 3): string[] {
  const out = [keys.original(uploadId), keys.normalised(uploadId), keys.clearance(uploadId)];
  for (const j of jobIds) for (let i = 0; i < variants; i++) out.push(...Object.values(keys.variant(uploadId, j, i)));
  return out;
}

/** MOD-13: one business day (Mon-Fri, UTC). Friday afternoon -> Monday afternoon. */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from.getTime());
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d;
}

export interface SizeRow {
  id: string;
  code: string;
  label: string;
  widthIn: number;
  heightIn: number;
}

/** Physical size for an orientation (portrait = short side across). */
export function orientSize(s: SizeRow, orientation: CustomOrientation): { w: number; h: number } {
  const short = Math.min(s.widthIn, s.heightIn);
  const long = Math.max(s.widthIn, s.heightIn);
  return orientation === 'portrait' ? { w: short, h: long } : { w: long, h: short };
}

/**
 * CUS-2: pixel size of the crop as it will be used (trimmed to the 4:5 frame), and whether it carries enough real
 * detail (CUSTOM_MIN_SOURCE_PPI) on both sides for each print size.
 */
export function printableFor(widthPx: number, heightPx: number, rect: CropRect, orientation: CustomOrientation, sizes: SizeRow[]): Array<SizeRow & { printable: boolean }> {
  const frame = CUSTOM_FRAME[orientation];
  let cw = Math.min(rect.w, 1 - rect.x) * widthPx;
  let ch = Math.min(rect.h, 1 - rect.y) * heightPx;
  if (cw / ch > frame.w / frame.h) cw = ch * (frame.w / frame.h);
  else ch = cw / (frame.w / frame.h);
  return sizes.map((s) => {
    const o = orientSize(s, orientation);
    return { ...s, printable: cw >= o.w * CUSTOM_MIN_SOURCE_PPI && ch >= o.h * CUSTOM_MIN_SOURCE_PPI };
  });
}

/** Whole photo, best orientation for its shape. */
export function wholePhotoOrientation(widthPx: number, heightPx: number): CustomOrientation {
  return widthPx > heightPx ? 'landscape' : 'portrait';
}
