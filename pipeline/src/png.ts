import { deflateSync } from 'node:zlib';

/** Minimal greyscale bitmap + PNG encoder (no image library needed for placeholder art). */
export class Bitmap {
  readonly data: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
    fill = 255,
  ) {
    this.data = new Uint8Array(width * height).fill(fill);
  }

  /** Filled disc; used as the pen for strokes. */
  dot(cx: number, cy: number, r: number, v = 0): void {
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + r));
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) this.data[y * this.width + x] = v;
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, width: number, v = 0): void {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(len / Math.max(1, width / 3)));
    for (let i = 0; i <= steps; i++) this.dot(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, width / 2, v);
  }

  circle(cx: number, cy: number, r: number, width: number, v = 0): void {
    const steps = Math.max(24, Math.ceil((2 * Math.PI * r) / Math.max(1, width / 3)));
    for (let i = 0; i < steps; i++) {
      const a = (2 * Math.PI * i) / steps;
      this.dot(cx + r * Math.cos(a), cy + r * Math.sin(a), width / 2, v);
    }
  }

  rect(x: number, y: number, w: number, h: number, width: number, v = 0): void {
    this.line(x, y, x + w, y, width, v);
    this.line(x + w, y, x + w, y + h, width, v);
    this.line(x + w, y + h, x, y + h, width, v);
    this.line(x, y + h, x, y, width, v);
  }

  fillRect(x: number, y: number, w: number, h: number, v: number): void {
    for (let yy = Math.max(0, y); yy < Math.min(this.height, y + h); yy++) this.data.fill(v, yy * this.width + Math.max(0, x), yy * this.width + Math.min(this.width, x + w));
  }

  toPng(): Buffer {
    return encodePng(this.width, this.height, this.data);
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** 8-bit greyscale PNG, no metadata chunks. */
export function encodePng(width: number, height: number, grey: Uint8Array): Buffer {
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    raw.set(grey.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Width and height of a PNG from its IHDR chunk. */
export function pngSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24 || buf.readUInt32BE(12) !== 0x49484452) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
