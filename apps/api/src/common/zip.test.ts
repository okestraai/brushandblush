import { buildZip, crc32 } from './zip';

describe('ADM-7 zip writer (print package)', () => {
  it('ADM-7 crc32 matches the standard check value', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
  });

  it('ADM-7 writes stored entries with correct headers, sizes and a central directory', () => {
    const a = Buffer.from('hello');
    const b = Buffer.from([0, 1, 2, 3, 255]);
    const zip = buildZip([{ name: 'BB-1/a.txt', data: a }, { name: 'BB-1/sub/b.bin', data: b }]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    // First entry: name then raw data (store method).
    const nameLen = zip.readUInt16LE(26);
    expect(zip.subarray(30, 30 + nameLen).toString()).toBe('BB-1/a.txt');
    expect(zip.subarray(30 + nameLen, 30 + nameLen + 5).toString()).toBe('hello');
    expect(zip.readUInt32LE(14)).toBe(crc32(a));
    const end = zip.length - 22;
    expect(zip.readUInt32LE(end)).toBe(0x06054b50);
    expect(zip.readUInt16LE(end + 10)).toBe(2);
    const cd = zip.readUInt32LE(end + 16);
    expect(zip.readUInt32LE(cd)).toBe(0x02014b50);
    expect(cd + zip.readUInt32LE(end + 12)).toBe(end);
  });
});
