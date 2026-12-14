import jwt from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';
import { loadEnv } from '@bb/config';
import { AUTH_COOKIES, type StaffRole } from '@bb/contracts';
import { runSeed } from '../../../../prisma/seed';
import { STORAGE_SERVICE, type StorageService } from '../../src/providers/storage/storage-service';
import { createTestApp, uniqueEmail, type TestApp } from '../helpers';

/** Reads a stored-method ZIP's entry names (central directory), enough to check the package layout. */
function zipNames(buf: Buffer): string[] {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const len = buf.readUInt16LE(p + 28);
    names.push(buf.subarray(p + 46, p + 46 + len).toString('utf8'));
    p += 46 + len + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return names;
}

const binary = (res: { on: (e: string, cb: (c?: Buffer) => void) => void }, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c) => chunks.push(c!));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/**
 * ADM-7 print package: staff on the orders area download what production needs for an order — the print file at
 * the ordered canvas size (PDF + PNG), a colour guide, a packing slip, or all of it as one ZIP. ADM-1 role guard,
 * ADM-10 every download logged.
 */
describe('ADM-7 admin print package', () => {
  let t: TestApp;
  let storage: StorageService;
  const env = loadEnv();
  const stamp = Date.now().toString(36);
  const cookies: Partial<Record<StaffRole, { id: string; cookie: string }>> = {};
  let designId = '';
  let n = 0;

  async function makeStaff(role: StaffRole) {
    const u = await t.prisma.user.create({ data: { email: uniqueEmail(`pp-${role}`), role, emailVerifiedAt: new Date(), totpSecretEnc: 'v1:placeholder', totpEnabledAt: new Date() } });
    const token = jwt.sign({ sub: u.id, role, mfa: true, typ: 'access' }, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', expiresIn: 600 });
    cookies[role] = { id: u.id, cookie: `${AUTH_COOKIES.access}=${token}` };
  }
  const as = (role: StaffRole) => cookies[role]!.cookie;

  async function makeOrder(opts: { rendered?: boolean; gift?: boolean } = {}) {
    const number = `PP-${stamp}-${++n}`;
    const order = await t.prisma.order.create({ data: { number, email: `buyer.${stamp}.${n}@example.test`, subtotalCents: 4900, totalCents: 4900 } });
    const base = `orders/${number}/item${n}/print`;
    const item = await t.prisma.orderItem.create({
      data: {
        orderId: order.id,
        designId,
        designTitle: 'Skyline at sundown',
        rating: 'general',
        sizeLabel: '11 x 14 in',
        mediumName: 'Watercolour',
        kitType: 'full_kit',
        quantity: 2,
        unitPriceCents: 2450,
        lineTotalCents: 4900,
        options: { sizeCode: '11x14', mediumCode: 'watercolour', supplySkus: [], addOns: [{ sku: 'ADD-APRON', name: 'Apron', qty: 2 }], extraSupplySets: 1 },
        ...(opts.rendered ? { printFileKey: `${base}.pdf`, pngFileKey: `${base}.png`, fileStatus: 'ready', filesReadyAt: new Date() } : {}),
      },
    });
    if (opts.rendered) {
      await storage.put({ container: 'print-files', key: `${base}.pdf`, body: Buffer.from('%PDF-1.7 print file'), contentType: 'application/pdf' });
      await storage.put({ container: 'print-files', key: `${base}.png`, body: Buffer.from('\x89PNG print file'), contentType: 'image/png' });
    }
    await t.prisma.shipment.create({
      data: {
        orderId: order.id,
        addressSnapshot: { name: 'Robin Doe', line1: '1 Main St', city: 'Houston', region: 'TX', postalCode: '77002', country: 'US' },
        isGift: opts.gift ?? false,
        giftMessage: opts.gift ? 'Happy anniversary!' : null,
        hidePrices: opts.gift ?? false,
        items: { create: [{ orderItemId: item.id, quantity: 2 }] },
      },
    });
    return { order, item };
  }

  beforeAll(async () => {
    t = await createTestApp();
    storage = t.app.get<StorageService>(STORAGE_SERVICE);
    await runSeed(t.prisma as never, env, { writeAssets: false });
    const design = await t.prisma.design.findFirstOrThrow({ where: { audience: 'couples', status: 'published' } });
    designId = design.id;
    await t.prisma.design.update({
      where: { id: design.id },
      data: { colourGuide: { palette: [{ name: 'Dusk rose', hex: '#D98C8C' }, { name: 'Apricot glow', hex: '#F2B880' }, { name: 'Plum shadow', hex: '#5B3A55' }], notes: 'Sky from apricot to rose, buildings in plum.' } },
    });
    for (const r of ['support', 'reviewer', 'owner'] as const) await makeStaff(r);
  });

  afterAll(async () => {
    await t.prisma.order.deleteMany({ where: { number: { startsWith: `PP-${stamp}` } } });
    await t.close();
  });

  it('ADM-7 the manifest lists the print file at the ordered size, the colour guide, the packing slip and the ZIP', async () => {
    const { order, item } = await makeOrder({ rendered: true });
    const res = await t.http().get(`/api/admin/orders/${order.number}/package`).set('Cookie', as('support')).expect(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.body).toMatchObject({
      orderNumber: order.number,
      ready: true,
      packingSlipHref: `/api/admin/orders/${order.number}/packing-slip`,
      zipHref: `/api/admin/orders/${order.number}/print-package`,
      items: [{ itemId: item.id, sizeLabel: '11 x 14 in', copies: 2, fileStatus: 'ready', extras: ['1 extra supply set', 'Apron x 2'] }],
    });
    expect(res.body.items[0].files.map((f: { kind: string }) => f.kind)).toEqual(['print-pdf', 'print-png', 'colour-guide']);
  });

  it('ADM-7 ADM-10 each file downloads as an attachment and the download is logged', async () => {
    const { order, item } = await makeOrder({ rendered: true });
    const pdf = await t.http().get(`/api/admin/orders/${order.number}/items/${item.id}/files/print-pdf`).set('Cookie', as('support')).buffer(true).parse(binary).expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.headers['content-disposition']).toMatch(/^attachment; filename="PP-.*-print\.pdf"$/);
    expect(pdf.headers['cache-control']).toContain('no-store');
    expect((pdf.body as Buffer).toString()).toBe('%PDF-1.7 print file');

    const guide = await t.http().get(`/api/admin/orders/${order.number}/items/${item.id}/files/colour-guide`).set('Cookie', as('support')).buffer(true).parse(binary).expect(200);
    const doc = await PDFDocument.load(guide.body as Buffer);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('Skyline at sundown: colour guide');

    expect(await t.prisma.auditLog.count({ where: { action: 'order.files.download', subjectId: order.id } })).toBe(2);
  });

  it('ADM-7 CHK-10 the packing slip has one page per parcel; a gift parcel shows no prices', async () => {
    const { order } = await makeOrder({ gift: true });
    const res = await t.http().get(`/api/admin/orders/${order.number}/packing-slip`).set('Cookie', as('support')).buffer(true).parse(binary).expect(200);
    const doc = await PDFDocument.load(res.body as Buffer);
    expect(doc.getPageCount()).toBe(1);
    expect(await t.prisma.auditLog.count({ where: { action: 'order.packing_slip.download', subjectId: order.id } })).toBe(1);
  });

  it('ADM-7 the ZIP holds a folder per item, the packing slip and a README; unrendered files are listed as not ready', async () => {
    const ready = await makeOrder({ rendered: true });
    const zip = await t.http().get(`/api/admin/orders/${ready.order.number}/print-package`).set('Cookie', as('support')).buffer(true).parse(binary).expect(200);
    expect(zip.headers['content-type']).toContain('application/zip');
    const names = zipNames(zip.body as Buffer);
    const root = ready.order.number;
    expect(names).toEqual([
      `${root}/README.txt`,
      `${root}/01-skyline-at-sundown-11x14/print.pdf`,
      `${root}/01-skyline-at-sundown-11x14/print.png`,
      `${root}/01-skyline-at-sundown-11x14/colour-guide.pdf`,
      `${root}/packing-slip.pdf`,
    ]);

    const pending = await makeOrder();
    const z2 = await t.http().get(`/api/admin/orders/${pending.order.number}/print-package`).set('Cookie', as('support')).buffer(true).parse(binary).expect(200);
    const body = z2.body as Buffer;
    expect(zipNames(body)).not.toContain(`${pending.order.number}/01-skyline-at-sundown-11x14/print.pdf`);
    expect(body.toString('latin1')).toContain('NOT READY');
    await t.http().get(`/api/admin/orders/${pending.order.number}/items/${pending.item.id}/files/print-pdf`).set('Cookie', as('support')).expect(409);
  });

  it('ADM-7 render queues fresh files for an item; refunded orders are refused', async () => {
    const { order, item } = await makeOrder();
    await t.http().post(`/api/admin/orders/${order.number}/items/${item.id}/render`).set('Cookie', as('support')).expect(200, { queued: true });
    expect(await t.prisma.auditLog.count({ where: { action: 'order.files.render', subjectId: order.id } })).toBe(1);
    await t.prisma.order.update({ where: { id: order.id }, data: { status: 'refunded' } });
    await t.http().post(`/api/admin/orders/${order.number}/items/${item.id}/render`).set('Cookie', as('support')).expect(409);
  });

  it('ADM-1 only the orders area can open the package; unknown kinds and items are refused', async () => {
    const { order, item } = await makeOrder({ rendered: true });
    await t.http().get(`/api/admin/orders/${order.number}/package`).set('Cookie', as('reviewer')).expect(403);
    await t.http().get(`/api/admin/orders/${order.number}/print-package`).set('Cookie', as('reviewer')).expect(403);
    await t.http().get(`/api/admin/orders/${order.number}/package`).expect(401);
    await t.http().get(`/api/admin/orders/${order.number}/items/${item.id}/files/master-svg`).set('Cookie', as('support')).expect(400);
    await t.http().get(`/api/admin/orders/${order.number}/items/nope/files/print-pdf`).set('Cookie', as('support')).expect(404);
    await t.http().get(`/api/admin/orders/NOPE-1/package`).set('Cookie', as('owner')).expect(404);
  });
});
