/**
 * Custom photo-to-outline, customer flow (PRD §6). Edge cases EC-CUS-01..13 (docs/qa/edge-cases.md) and the QA
 * attack plan in tasks/review-custom.md. The Python worker is simulated (see custom-helpers.ts).
 * Safety (MOD-8..MOD-14) lives in custom-safety.e2e.test.ts; CUS-9 privacy guards in custom-privacy.test.ts.
 */
import { loadEnv } from '@bb/config';
import { CUSTOM_CONSENT_VERSION, CUSTOM_MAX_BYTES } from '@bb/contracts';
import { runSeed } from '../../../prisma/seed';
import { CustomRetentionService } from '../src/custom/custom-retention.service';
import { CustomLimitsService, CUSTOM_LIMITS } from '../src/custom/custom-limits.service';
import { keys } from '../src/custom/custom.util';
import { createTestApp, uniqueIp, type TestApp } from './helpers';
import { CustomFixture, JPEG, PNG } from './custom-helpers';

describe('Custom outlines: customer flow (CUS-1..CUS-8, NFR-6, NFR-7)', () => {
  let t: TestApp;
  let f: CustomFixture;

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, loadEnv(), { writeAssets: false });
    f = new CustomFixture(t);
    await f.enable(true);
  });
  afterAll(async () => {
    await f.restore();
    await t.close();
  });

  // ── switch, session, intake validation ──────────────────────────────────────

  it('C-10 CUS-1 every custom endpoint is 404 while CUSTOM_OUTLINES_ENABLED is off, and config says so', async () => {
    const c = await f.customer();
    await f.enable(false);
    try {
      expect((await t.http().get('/api/custom/config').expect(200)).body.enabled).toBe(false);
      const res = await f.upload(c, JPEG()).expect(404);
      expect(res.body.code).toBe('feature_off');
      await t.http().get('/api/custom/uploads/u123456789').set('Cookie', c.cookie).expect(404);
      await f.convertReq(c, 'u123456789').expect(404);
      expect(await t.prisma.upload.count({ where: { userId: c.id } })).toBe(0);
    } finally {
      await f.enable(true);
    }
    expect((await t.http().get('/api/custom/config').expect(200)).body).toMatchObject({ enabled: true, consentVersion: CUSTOM_CONSENT_VERSION, maxBytes: CUSTOM_MAX_BYTES });
  });

  it('CUS-1 uploading needs a signed-in, active account', async () => {
    await t.http().post('/api/custom/uploads').attach('photo', JPEG(), 'p.jpg').expect(401);
    const c = await f.customer();
    await t.prisma.user.update({ where: { id: c.id }, data: { disabledAt: new Date() } });
    await f.upload(c, JPEG()).expect(401); // M2-F05: the JWT alone is not trusted
  });

  it('MOD-12 CUS-1 consent is required, and must be the current statement; it is recorded with IP and version', async () => {
    const c = await f.customer();
    expect((await f.upload(c, JPEG(), { consent: null }).expect(400)).body.code).toBe('consent_required');
    expect((await f.upload(c, JPEG(), { consent: 'false' }).expect(400)).body.code).toBe('consent_required');
    expect((await f.upload(c, JPEG(), { version: 'custom-consent-2020-01-01' }).expect(400)).body.code).toBe('consent_outdated');
    const ok = await f.upload(c, JPEG()).expect(201);
    expect(ok.body).toMatchObject({ status: 'checking', refusalCode: null, workingImageUrl: null, jobs: [] });
    const row = await t.prisma.upload.findUniqueOrThrow({ where: { id: ok.body.id } });
    expect(row).toMatchObject({ consentVersion: CUSTOM_CONSENT_VERSION, consentIp: c.ip, status: 'scanning' });
    expect(row.consentAcceptedAt).not.toBeNull();
  });

  it('NFR-7 the type comes from the bytes: wrong content, polyglots and fake extensions are refused', async () => {
    const c = await f.customer();
    const gif = Buffer.from('GIF89a' + 'x'.repeat(40));
    expect((await f.upload(c, gif, { name: 'photo.jpg' }).expect(415)).body.code).toBe('unsupported_type');
    const html = Buffer.from('<html><script>alert(1)</script></html>' + ' '.repeat(20));
    await f.upload(c, html, { name: 'photo.png' }).expect(415);
    const svgPoly = Buffer.concat([JPEG(), Buffer.from('<svg onload="alert(1)"></svg>')]);
    await f.upload(c, svgPoly).expect(415);
    const zipPoly = Buffer.concat([JPEG(), Buffer.from([0x50, 0x4b, 0x01, 0x02, 0, 0, 0, 0, 0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(20)]);
    await f.upload(c, zipPoly).expect(415);
    // A real PNG named .gif is fine: the name is ignored.
    await f.upload(c, PNG(), { name: 'odd.gif' }).expect(201);
    expect(await t.prisma.upload.count({ where: { userId: c.id } })).toBe(1);
  });

  it('CUS-1 files over 25 MB are refused with 413', async () => {
    const c = await f.customer();
    const big = Buffer.concat([JPEG(), Buffer.alloc(CUSTOM_MAX_BYTES + 10, 0x20)]);
    const res = await f.upload(c, big);
    expect(res.status).toBe(413);
    expect(await t.prisma.upload.count({ where: { userId: c.id } })).toBe(0);
  });

  it('CUS-3 MOD-8 nothing is shown back and no conversion can start before both scans pass (QA #1)', async () => {
    const c = await f.customer();
    const res = await f.upload(c, JPEG()).expect(201);
    const dto = await f.get(c, res.body.id);
    expect(dto).toMatchObject({ status: 'checking', workingImageUrl: null, printableSizeIds: [] });
    expect((await f.convertReq(c, res.body.id).expect(409)).body.code).toBe('not_ready');
    expect(await t.prisma.conversionJob.count({ where: { uploadId: res.body.id } })).toBe(0);
    // No worker clearance marker exists until the API accepts the photo (the worker refuses to convert without it).
    expect(await f.storage.exists('uploads', keys.clearance(res.body.id))).toBe(false);
    await f.scan(res.body.id);
    expect(await f.storage.exists('uploads', keys.clearance(res.body.id))).toBe(true);
    const ready = await f.get(c, res.body.id);
    expect(ready.status).toBe('ready');
    expect(ready.workingImageUrl).toEqual(expect.any(String));
  });

  // ── refusals with tips (EC-CUS-01/02/05/07) and acceptances (EC-CUS-03/04/12) ─

  it('EC-CUS-02 CUS-3 dark, blurry and subject-less photos are refused with their own code before any job runs', async () => {
    const c = await f.customer();
    for (const [issue, code] of [['too_dark', 'too_dark'], ['too_blurry', 'blurry'], ['no_clear_subject', 'no_subject']] as const) {
      const res = await f.upload(c, JPEG()).expect(201);
      await f.scan(res.body.id, { issues: [issue] });
      const dto = await f.get(c, res.body.id);
      expect(dto).toMatchObject({ status: 'refused', refusalCode: code, workingImageUrl: null });
      expect(await t.prisma.conversionJob.count({ where: { uploadId: res.body.id } })).toBe(0);
    }
  });

  it('EC-CUS-01 CUS-2 low resolution: only sizes the crop can carry are offered; none at all -> too_small', async () => {
    const c = await f.customer();
    // 1000x1250 px at 75 ppi carries 5x7 (375x525) and 8x10 (600x750) and 11x14 (825x1050) but not 16x20 (1200x1500).
    const id = await f.ready(c, { width: 1000, height: 1250 });
    const dto = await f.get(c, id);
    const codes = dto.printableSizes.filter((s) => s.printable).map((s) => s.code);
    expect(codes.length).toBeGreaterThan(0);
    expect(dto.printableSizes.some((s) => !s.printable)).toBe(true);
    // A tight crop loses sizes (crop-check), and the API refuses to convert a crop that fits nothing.
    const crop = await t.http().post(`/api/custom/uploads/${id}/crop-check`).set('Cookie', c.cookie).send({ rect: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, orientation: 'portrait' }).expect(200);
    expect(crop.body.printableSizeIds).toEqual([]);
    expect((await f.convertReq(c, id, { rect: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 } }).expect(422)).body.code).toBe('too_small');

    const tiny = await f.upload(c, JPEG()).expect(201);
    await f.scan(tiny.body.id, { width: 300, height: 400 });
    expect(await f.get(c, tiny.body.id)).toMatchObject({ status: 'refused', refusalCode: 'too_small' });
  });

  it('EC-CUS-05 MOD-8 a nude or sexual photo is refused with the neutral policy code; no conversion', async () => {
    const c = await f.customer();
    const res = await f.upload(c, JPEG('BB_TEST:nudity=0.95')).expect(201);
    await f.scan(res.body.id);
    expect(await f.get(c, res.body.id)).toMatchObject({ status: 'refused', refusalCode: 'policy', workingImageUrl: null });
    expect(await f.storage.exists('uploads', keys.clearance(res.body.id))).toBe(false);
  });

  it('EC-CUS-07 MOD-15 a celebrity / logo photo goes to review with a reply-by time and an email', async () => {
    const c = await f.customer();
    const res = await f.upload(c, JPEG('BB_TEST:celebrity=0.7')).expect(201);
    await f.scan(res.body.id);
    const dto = await f.get(c, res.body.id);
    expect(dto).toMatchObject({ status: 'in_review', refusalCode: null, workingImageUrl: null });
    expect(new Date(dto.reviewReplyBy!).getTime()).toBeGreaterThan(Date.now());
    expect(t.email.sent.some((m) => m.to === c.email && m.tag === 'custom.in_review')).toBe(true);
    expect(await t.prisma.moderationCase.count({ where: { subjectId: res.body.id, queue: 'upload', status: 'open' } })).toBe(1);
  });

  it('EC-CUS-03 a group photo with many faces is accepted with the many-faces warning', async () => {
    const c = await f.customer();
    const id = await f.ready(c, { faces: 9, warnings: ['many_faces'] });
    expect(await f.get(c, id)).toMatchObject({ status: 'ready', faceCount: 'many' });
    const few = await f.ready(c, { faces: 2 });
    expect((await f.get(c, few)).faceCount).toBe('few');
  });

  it('EC-CUS-04 EC-CUS-12 a child in an ordinary family photo (and a memorial photo) is accepted; the design is general-rated', async () => {
    const c = await f.customer();
    const res = await f.upload(c, JPEG('BB_TEST:minor_present=0.9')).expect(201);
    await f.scan(res.body.id);
    expect((await f.get(c, res.body.id)).status).toBe('ready');
    await f.convertReq(c, res.body.id).expect(202);
    const job = await f.latestJob(res.body.id);
    await f.convert(res.body.id, job.id);
    const pick = await t.http().post(`/api/custom/uploads/${res.body.id}/pick`).set('Cookie', c.cookie).send({ jobId: job.id, variant: 0 }).expect(201);
    const design = await t.prisma.design.findUniqueOrThrow({ where: { id: pick.body.designId } });
    expect(design).toMatchObject({ rating: 'general', storefront: 'main', isCustom: true, ownerUserId: c.id });
  });

  // ── conversion, variants, regeneration, retry (CUS-4..CUS-6) ────────────────

  it('CUS-5 CUS-6 up to three watermarked variants per run; regeneration is capped per upload', async () => {
    const c = await f.customer();
    const id = await f.ready(c);
    const cap = await f.settings.get('CONVERSION_REGENERATIONS_PER_UPLOAD');
    const first = await f.convertReq(c, id).expect(202);
    expect(first.body.jobs[0]).toMatchObject({ status: 'queued', stage: 'waiting', isRegeneration: false });
    // Only one run at a time.
    expect((await f.convertReq(c, id).expect(409)).body.code).toBe('in_progress');
    await f.convert(id, (await f.latestJob(id)).id);
    const done = await f.get(c, id);
    expect(done.jobs[0].status).toBe('ready');
    expect(done.jobs[0].variants).toHaveLength(3);
    expect(done.jobs[0].variants.map((v) => v.letter)).toEqual(['A', 'B', 'C']);
    expect(done.jobs[0].variants[0]).toMatchObject({ level: 'medium', maxSizeId: expect.any(String), previewUrl: expect.any(String) });
    expect(done.regenerationsLeft).toBe(cap);
    for (let i = 0; i < cap; i++) {
      const r = await f.convertReq(c, id, { detailLevel: 'intricate' }).expect(202);
      expect(r.body.regenerationsLeft).toBe(cap - i - 1);
      const job = await f.latestJob(id);
      expect(job).toMatchObject({ isRegeneration: true, seed: i + 1 });
      await f.convert(id, job.id);
    }
    const capped = await f.convertReq(c, id).expect(409);
    expect(capped.body.code).toBe('regeneration_cap');
    expect((await f.get(c, id)).regenerationsLeft).toBe(0);
  });

  it('CUS-4 variants that fail the worker quality gate are never offered; job payloads carry IDs and keys only (C-09)', async () => {
    const c = await f.customer();
    const id = await f.ready(c);
    await f.convertReq(c, id).expect(202);
    const job = await f.latestJob(id);
    await f.convert(id, job.id, { ok: [true, false, true] });
    const dto = await f.get(c, id);
    expect(dto.jobs[0].variants.map((v) => v.index)).toEqual([0, 2]);
    // The queued payload: ids, storage keys, crop and numbers. No URLs, no bytes.
    const stored = JSON.stringify(job);
    expect(stored).not.toMatch(/https?:\/\/|sig=|base64/);
  });

  it('EC-CUS-09 CUS-6 a failed run can be retried without using a regeneration; service-down jobs email on recovery', async () => {
    const c = await f.customer();
    const id = await f.ready(c);
    await f.convertReq(c, id).expect(202);
    let job = await f.latestJob(id);
    await f.pipeline.onJobFailed({ step: 'convert', uploadId: id, conversionJobId: job.id }, 'timeout');
    let dto = await f.get(c, id);
    expect(dto.jobs[0]).toMatchObject({ status: 'failed', failure: 'retryable' });
    const retry = await t.http().post(`/api/custom/uploads/${id}/conversions/${job.id}/retry`).set('Cookie', c.cookie).expect(202);
    expect(retry.body.regenerationsLeft).toBe(dto.regenerationsLeft);
    job = await f.latestJob(id);
    expect(job).toMatchObject({ status: 'queued', attempts: 1 });

    // Service down: a job queued over 2 minutes with no worker online is flagged; the customer is emailed when it lands.
    await t.prisma.conversionJob.update({ where: { id: job.id }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
    const retention = t.app.get(CustomRetentionService);
    expect(await retention.detectServiceDown()).toBeGreaterThanOrEqual(1);
    dto = await f.get(c, id);
    expect(dto.jobs[0].failure).toBe('service_down');
    await f.convert(id, job.id);
    expect(t.email.sent.some((m) => m.to === c.email && m.tag === 'custom.outline_ready')).toBe(true);
  });

  // ── pick -> private design, owner-only access (CUS-7, G-36, C-01..C-03) ─────

  it('CUS-7 picking a variant makes a private design whose master is the SVG, handed to the configurator', async () => {
    const c = await f.customer();
    const { designId, uploadId, jobId } = await f.design(c);
    const d = await t.prisma.design.findUniqueOrThrow({ where: { id: designId }, include: { assets: true, sizes: true, mediums: true } });
    expect(d).toMatchObject({ isCustom: true, ownerUserId: c.id, status: 'approved', sourceJobId: jobId, publishedAt: null });
    expect(d.assets.find((a) => a.kind === 'master')).toMatchObject({ container: 'masters', contentType: 'image/svg+xml' });
    expect(await f.storage.exists('masters', keys.designMaster(designId))).toBe(true);
    expect(d.sizes.length).toBeGreaterThan(0);
    expect(d.mediums.length).toBeGreaterThan(0);
    // Picking the same job again returns the same design.
    const again = await t.http().post(`/api/custom/uploads/${uploadId}/pick`).set('Cookie', c.cookie).send({ jobId, variant: 1 }).expect(201);
    expect(again.body.designId).toBe(designId);
    const detail = await t.http().get(`/api/custom/designs/${designId}/detail`).set('Cookie', c.cookie).expect(200);
    expect(detail.body).toMatchObject({ id: designId, sizeIds: expect.any(Array), sizes: expect.any(Array) });
    expect((await f.get(c, uploadId)).designId).toBe(designId);
    const mine = await t.http().get('/api/custom/mine').set('Cookie', c.cookie).expect(200);
    expect(mine.body.designs.map((x: { id: string }) => x.id)).toContain(designId);
    // Never listed in the public catalog.
    const cat = await t.http().get(`/api/catalog/designs/${d.slug}`);
    expect(cat.status).toBe(404);
    // Rename (ACC-2), HTML refused.
    await t.http().patch(`/api/custom/designs/${designId}`).set('Cookie', c.cookie).send({ title: 'Our wedding' }).expect(200);
    await t.http().patch(`/api/custom/designs/${designId}`).set('Cookie', c.cookie).send({ title: '<b>x</b>' }).expect(400);
  });

  it('G-36 C-01 C-02 C-03 only the customer can read their upload and design; others get the never-existed 404', async () => {
    const a = await f.customer();
    const b = await f.customer();
    const { uploadId, designId, jobId } = await f.design(a);
    const owner = await f.staff('owner');
    const support = await f.staff('support');
    const content = await f.staff('content_manager');
    const missing = await t.http().get('/api/custom/uploads/u000000000000').set('Cookie', b.cookie).expect(404);
    for (const who of [b, owner, support, content]) {
      const r1 = await t.http().get(`/api/custom/uploads/${uploadId}`).set('Cookie', who.cookie);
      expect(r1.status).toBe(404);
      expect(r1.body).toEqual(missing.body);
      expect((await t.http().get(`/api/custom/designs/${designId}`).set('Cookie', who.cookie)).status).toBe(404);
      expect((await t.http().get(`/api/custom/designs/${designId}/detail`).set('Cookie', who.cookie)).status).toBe(404);
      expect((await t.http().post(`/api/custom/uploads/${uploadId}/pick`).set('Cookie', who.cookie).send({ jobId, variant: 0 })).status).toBe(404);
      expect((await t.http().delete(`/api/custom/uploads/${uploadId}`).set('Cookie', who.cookie)).status).toBe(404);
      // Asset URLs (catalog lane's AssetService): the store owner gets nothing either.
      expect((await t.http().get(`/api/assets/designs/${designId}/master/url`).set('Cookie', who.cookie)).status).toBe(404);
    }
    await t.http().get(`/api/custom/uploads/${uploadId}`).expect(401);
    // Moderators may open the master, and the view is logged (MOD-14).
    const mod = await f.staff('moderator');
    await t.http().get(`/api/assets/designs/${designId}/master/url`).set('Cookie', mod.cookie).expect(200);
    expect(await t.prisma.auditLog.count({ where: { actorId: mod.id, subjectId: designId, action: 'custom_design.asset_view' } })).toBe(1);
  });

  // ── deletion and retention (CUS-8, EC-CUS-10, EC-CUS-11, ACC-4) ─────────────

  it('CUS-8 EC-CUS-10 deleting the photo removes it and every variant at once but keeps the picked outline for orders', async () => {
    const c = await f.customer();
    const { uploadId, designId, jobId } = await f.design(c);
    const res = await t.http().delete(`/api/custom/uploads/${uploadId}`).set('Cookie', c.cookie).expect(200);
    expect(res.body.status).toBe('deleted');
    for (const key of [keys.original(uploadId), keys.normalised(uploadId), keys.clearance(uploadId), ...Object.values(keys.variant(uploadId, jobId, 0))]) {
      expect(await f.storage.exists('uploads', key)).toBe(false);
    }
    expect(await f.storage.exists('masters', keys.designMaster(designId))).toBe(true);
    const design = await t.http().get(`/api/custom/designs/${designId}`).set('Cookie', c.cookie).expect(200);
    expect(design.body).toMatchObject({ photoDeleted: true, photoDeleteAfter: null });
    // EC-CUS-11: a new outline needs a new upload; the deleted one can't be converted again.
    expect((await f.convertReq(c, uploadId).expect(409)).body.code).toBe('not_ready');
    expect(await t.prisma.auditLog.count({ where: { subjectId: uploadId, action: 'upload.delete.customer_request' } })).toBe(1);
  });

  it('CUS-8 retention: no order -> deleted after the window; open order -> kept a week more; delivered -> kept through the claim window', async () => {
    const retention = t.app.get(CustomRetentionService);
    const c = await f.customer();
    const past = new Date(Date.now() - 1000);
    const plain = await f.ready(c);
    const ordered = await f.design(c);
    const delivered = await f.design(c);
    await t.prisma.upload.updateMany({ where: { id: { in: [plain, ordered.uploadId, delivered.uploadId] } }, data: { deleteAfter: past } });
    const order = async (designId: string, status: 'in_production' | 'delivered') =>
      t.prisma.order.create({
        data: {
          number: `BB-T-${Math.random().toString(36).slice(2, 10)}`,
          userId: c.id,
          email: c.email,
          status,
          subtotalCents: 1000,
          totalCents: 1000,
          items: { create: { designId, designTitle: 'x', rating: 'general', sizeLabel: '8 x 10', kitType: 'outline_only', quantity: 1, unitPriceCents: 1000, lineTotalCents: 1000 } },
        },
      });
    await order(ordered.designId, 'in_production');
    await order(delivered.designId, 'delivered');

    await retention.runRetention();
    const rows = await t.prisma.upload.findMany({ where: { id: { in: [plain, ordered.uploadId, delivered.uploadId] } } });
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by[plain].status).toBe('deleted');
    expect(await f.storage.exists('uploads', keys.original(plain))).toBe(false);
    expect(by[ordered.uploadId].status).toBe('accepted');
    expect(by[ordered.uploadId].deleteAfter.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    expect(by[delivered.uploadId].status).toBe('accepted');
    expect(by[delivered.uploadId].deleteAfter.getTime()).toBeGreaterThan(Date.now() + 89 * 86_400_000);
    expect(await t.prisma.auditLog.count({ where: { subjectId: plain, action: 'upload.delete.retention' } })).toBe(1);
  });

  // ── rate limits (MOD-17, NFR-6) ──────────────────────────────────────────────

  it('MOD-17 NFR-6 three refusals in a day pause uploads; five in a week opens an account review case', async () => {
    const c = await f.customer();
    for (let i = 0; i < CUSTOM_LIMITS.refusalsPerDay; i++) {
      const res = await f.upload(c, JPEG()).expect(201);
      await f.scan(res.body.id, { issues: ['too_dark'] });
    }
    const blocked = await f.upload(c, JPEG()).expect(429);
    expect(blocked.body).toMatchObject({ code: 'rate_limited' });
    const limits = t.app.get(CustomLimitsService);
    const last = await t.prisma.upload.findFirstOrThrow({ where: { userId: c.id }, orderBy: { createdAt: 'desc' } });
    await limits.recordRefusal(c.id, last.id);
    await limits.recordRefusal(c.id, last.id);
    const kase = await t.prisma.moderationCase.findMany({ where: { reason: 'repeated_refusals', signals: { path: ['userId'], equals: c.id } } });
    expect(kase).toHaveLength(1);
  });

  it('NFR-6 uploads are limited per account per hour', async () => {
    const c = await f.customer();
    const limits = t.app.get(CustomLimitsService);
    for (let i = 0; i < CUSTOM_LIMITS.uploadsPerUserHour; i++) await limits.assertUploadAllowed(c.id, uniqueIp());
    const res = await f.upload(c, JPEG()).expect(429);
    expect(res.body.code).toBe('rate_limited');
  });
});
