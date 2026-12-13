/**
 * Custom uploads: the safety pipeline and the upload moderation queue.
 * MOD-8 (classifier), MOD-9 (hash match), MOD-10 (suspected-CSAM procedure), MOD-11 (outline rescan),
 * MOD-13 (review within one business day), MOD-14 (staff views logged), ADM-8 (queue), EC-CUS-06, EC-OPS-06,
 * M1-F02 (frozen uploads are never deleted), G-36 (store owner has no access to customer photos).
 */
import { loadEnv } from '@bb/config';
import { runSeed } from '../../../prisma/seed';
import { HASH_MATCHER, type MockHashMatcher } from '../src/providers/safety/hash-matcher';
import { CSAM_REPORT_HOOK, type MockCsamReportHook } from '../src/moderation/csam-report';
import { CustomRetentionService } from '../src/custom/custom-retention.service';
import { CustomService } from '../src/custom/custom.service';
import { QueueService } from '../src/queue/queue.service';
import { keys } from '../src/custom/custom.util';
import { createTestApp, type TestApp } from './helpers';
import { CustomFixture, JPEG } from './custom-helpers';

describe('Custom uploads: safety and moderation (MOD-8..MOD-14, ADM-8)', () => {
  let t: TestApp;
  let f: CustomFixture;
  let hashes: MockHashMatcher;
  let reports: MockCsamReportHook;

  beforeAll(async () => {
    t = await createTestApp();
    await runSeed(t.prisma, loadEnv(), { writeAssets: false });
    f = new CustomFixture(t);
    await f.enable(true);
    hashes = t.app.get(HASH_MATCHER);
    reports = t.app.get(CSAM_REPORT_HOOK);
  });
  afterAll(async () => {
    await f.restore();
    await t.close();
  });

  /** Every MOD-10 invariant for one frozen upload. */
  async function expectLegalHold(c: { id: string; cookie: string; email: string }, uploadId: string, source: string) {
    const upload = await t.prisma.upload.findUniqueOrThrow({ where: { id: uploadId }, include: { conversionJobs: true } });
    // Evidence preserved: the row, its hash, consent record and the original bytes.
    expect(upload).toMatchObject({ status: 'frozen', refusalReason: 'generic' });
    expect(upload.frozenAt).not.toBeNull();
    expect(upload.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(upload.consentIp).not.toBeNull();
    expect(await f.storage.exists('uploads', upload.storageKey)).toBe(true);
    // Nothing converted: no running job, no clearance marker for the worker.
    expect(upload.conversionJobs.every((j) => j.status === 'failed' || j.status === 'succeeded')).toBe(true);
    expect(await f.storage.exists('uploads', keys.clearance(uploadId))).toBe(false);
    // Account frozen: disabled, every refresh token revoked.
    const user = await t.prisma.user.findUniqueOrThrow({ where: { id: c.id } });
    expect(user.disabledAt).not.toBeNull();
    expect(await t.prisma.refreshToken.count({ where: { userId: c.id, revokedAt: null } })).toBe(0);
    // Report hook called with references only.
    const filed = reports.filed.find((r) => r.uploadId === uploadId);
    expect(filed).toMatchObject({ uploadId, userId: c.id, source, sha256: upload.sha256 });
    expect(JSON.stringify(filed)).not.toMatch(/base64|https?:/);
    // Case and audit.
    expect(await t.prisma.moderationCase.count({ where: { subjectId: uploadId, reason: 'legal_hold', decision: 'escalate' } })).toBe(1);
    expect(await t.prisma.auditLog.count({ where: { subjectId: uploadId, action: 'upload.legal_hold' } })).toBe(1);
    // Nothing shown back to the customer: the session is dead, and the DTO (read directly) only says `generic`.
    expect((await t.http().get(`/api/custom/uploads/${uploadId}`).set('Cookie', c.cookie)).status).toBe(401);
    const dto = await t.app.get(CustomService).getUpload(c.id, uploadId);
    expect(dto).toMatchObject({ status: 'refused', refusalCode: 'generic', workingImageUrl: null, jobs: [], printableSizeIds: [], widthPx: null });
    // The customer is not emailed about it.
    expect(t.email.sent.filter((m) => m.to === c.email && String(m.tag).startsWith('custom.'))).toEqual([]);
    return upload;
  }

  it('EC-CUS-06 MOD-9 MOD-10 a known-CSAM hash at intake: same "checking" answer, then frozen, preserved, reported; never converted', async () => {
    const c = await f.customer();
    const photo = JPEG('csam-intake');
    hashes.addTestHash(photo);
    const enqueue = vi.spyOn(t.app.get(QueueService), 'enqueue');
    const res = await f.upload(c, photo).expect(201);
    // Indistinguishable from a normal upload in the response.
    expect(Object.keys(res.body).sort()).toEqual(Object.keys((await f.upload(await f.customer(), JPEG()).expect(201)).body).sort());
    expect(res.body).toMatchObject({ status: 'checking', refusalCode: null });
    expect(enqueue.mock.calls.filter((call) => (call[1] as { uploadId?: string }).uploadId === res.body.id)).toEqual([]);
    enqueue.mockRestore();
    await expectLegalHold(c, res.body.id, 'hash_match');
  });

  it('MOD-8 MOD-10 the classifier seeing a child with nudity runs the CSAM path and only ever returns `generic`', async () => {
    const c = await f.customer();
    const res = await f.upload(c, JPEG('BB_TEST:nudity=0.9,minor_present=0.9')).expect(201);
    await f.scan(res.body.id);
    await expectLegalHold(c, res.body.id, 'classifier');
  });

  it('MOD-9 the hash is checked again on the normalised copy the worker produced', async () => {
    const c = await f.customer();
    const res = await f.upload(c, JPEG()).expect(201);
    const normalised = JPEG('normalised-match');
    hashes.addTestHash(normalised);
    await f.scan(res.body.id, { bytes: normalised });
    await expectLegalHold(c, res.body.id, 'hash_match');
  });

  it('MOD-11 MOD-10 an outline that rescans as CSAM freezes the upload and offers nothing; a flagged variant is withheld', async () => {
    const c = await f.customer();
    const id = await f.ready(c);
    await f.convertReq(c, id).expect(202);
    let job = await f.latestJob(id);
    await f.convert(id, job.id, { previewMarkers: ['', 'BB_TEST:nudity=0.95', ''] });
    const dto = await f.get(c, id);
    expect(dto.jobs[0].variants.map((v) => v.index)).toEqual([0, 2]);
    expect(dto.jobs[0].withheldCount).toBe(1);

    const c2 = await f.customer();
    const id2 = await f.ready(c2);
    await f.convertReq(c2, id2).expect(202);
    job = await f.latestJob(id2);
    await f.convert(id2, job.id, { previewMarkers: ['BB_TEST:nudity=0.9,minor_present=0.9', '', ''] });
    await expectLegalHold(c2, id2, 'outline_rescan');
  });

  it('MOD-10 M1-F02 a frozen upload cannot be deleted or changed: by the customer, retention, account deletion or SQL', async () => {
    const c = await f.customer();
    const photo = JPEG('csam-delete');
    hashes.addTestHash(photo);
    const res = await f.upload(c, photo).expect(201);
    const id = res.body.id;
    // Customer: the service refuses quietly (the HTTP session is already dead).
    expect((await t.app.get(CustomService).deletePhoto(c.id, id)).status).toBe('refused');
    // Retention: even past its date it is never selected.
    await t.prisma.upload.update({ where: { id }, data: { deleteAfter: new Date(Date.now() - 1000) } });
    await t.app.get(CustomRetentionService).runRetention();
    expect((await t.prisma.upload.findUniqueOrThrow({ where: { id } })).status).toBe('frozen');
    expect(await f.storage.exists('uploads', keys.original(id))).toBe(true);
    // DB triggers: no delete, no status change, no un-freezing, no re-enabling the account.
    await expect(t.prisma.upload.delete({ where: { id } })).rejects.toThrow();
    await expect(t.prisma.upload.update({ where: { id }, data: { status: 'deleted' } })).rejects.toThrow();
    await expect(t.prisma.upload.update({ where: { id }, data: { frozenAt: null } })).rejects.toThrow();
    await expect(t.prisma.user.update({ where: { id: c.id }, data: { disabledAt: null } })).rejects.toThrow();
    await expect(t.prisma.user.delete({ where: { id: c.id } })).rejects.toThrow();
    expect(await t.prisma.upload.count({ where: { id, status: 'frozen' } })).toBe(1);
  });

  it('MOD-13 MOD-14 ADM-8 a review case: queue -> moderator opens the photo (logged, 60 s link) -> approve -> customer emailed and continues', async () => {
    const c = await f.customer();
    const res = await f.upload(c, JPEG('BB_TEST:violence=0.5')).expect(201);
    await f.scan(res.body.id);
    const mod = await f.staff('moderator');
    const queue = await t.http().get(`/api/admin/moderation/uploads?uploadId=${res.body.id}`).set('Cookie', mod.cookie).expect(200);
    const row = queue.body.cases.find((x: { uploadId: string }) => x.uploadId === res.body.id);
    expect(row).toMatchObject({ status: 'open', legalHold: false, overdue: false, replyBy: expect.any(String) });
    expect(JSON.stringify(row)).not.toMatch(/https?:/); // the queue never carries image links
    await t.http().get(`/api/admin/moderation/uploads/${row.id}`).set('Cookie', mod.cookie).expect(200);
    const img = await t.http().post(`/api/admin/moderation/uploads/${row.id}/image-url`).set('Cookie', mod.cookie).set('X-Forwarded-For', '203.0.113.9').expect(200);
    expect(new Date(img.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(61_000);
    const view = await t.prisma.auditLog.findFirstOrThrow({ where: { actorId: mod.id, subjectId: res.body.id, action: 'upload.view' } });
    expect(view.ip).toBe('203.0.113.9');
    expect(await t.prisma.auditLog.count({ where: { actorId: mod.id, subjectId: row.id, action: 'moderation.case_view' } })).toBe(1);

    await t.http().post(`/api/admin/moderation/uploads/${row.id}/decision`).set('Cookie', mod.cookie).send({ decision: 'approve' }).expect(200);
    expect((await f.get(c, res.body.id)).status).toBe('ready');
    expect(await f.storage.exists('uploads', keys.clearance(res.body.id))).toBe(true);
    expect(t.email.sent.some((m) => m.to === c.email && m.tag === 'custom.review_approved')).toBe(true);
    await t.http().post(`/api/admin/moderation/uploads/${row.id}/decision`).set('Cookie', mod.cookie).send({ decision: 'approve' }).expect(409);
    expect(await t.prisma.auditLog.count({ where: { actorId: mod.id, subjectId: row.id, action: 'moderation.decision' } })).toBe(1);
  });

  it('MOD-13 reject sends the chosen reason; escalate runs the CSAM path from the queue', async () => {
    const mod = await f.staff('moderator');
    const a = await f.customer();
    const ra = await f.upload(a, JPEG('BB_TEST:logo_or_trademark=0.6')).expect(201);
    await f.scan(ra.body.id);
    const ca = await t.prisma.moderationCase.findFirstOrThrow({ where: { subjectId: ra.body.id } });
    await t.http().post(`/api/admin/moderation/uploads/${ca.id}/decision`).set('Cookie', mod.cookie).send({ decision: 'reject' }).expect(400);
    await t.http().post(`/api/admin/moderation/uploads/${ca.id}/decision`).set('Cookie', mod.cookie).send({ decision: 'reject', refusalCode: 'logo_or_character' }).expect(200);
    expect(await f.get(a, ra.body.id)).toMatchObject({ status: 'refused', refusalCode: 'logo_or_character' });
    expect(t.email.sent.some((m) => m.to === a.email && m.tag === 'custom.review_refused')).toBe(true);

    const b = await f.customer();
    const rb = await f.upload(b, JPEG('BB_TEST:nudity=0.5')).expect(201);
    await f.scan(rb.body.id);
    const cb = await t.prisma.moderationCase.findFirstOrThrow({ where: { subjectId: rb.body.id } });
    await t.http().post(`/api/admin/moderation/uploads/${cb.id}/decision`).set('Cookie', mod.cookie).send({ decision: 'escalate' }).expect(200);
    const frozen = await t.prisma.upload.findUniqueOrThrow({ where: { id: rb.body.id } });
    expect(frozen.status).toBe('frozen');
    expect(reports.filed.some((r) => r.uploadId === rb.body.id && r.source === 'moderator')).toBe(true);
    // MOD-10 "nothing shown to staff": the legal-hold case has no image route, and it can't be decided here.
    const hold = await t.prisma.moderationCase.findFirstOrThrow({ where: { subjectId: rb.body.id, reason: 'legal_hold' } });
    expect((await t.http().post(`/api/admin/moderation/uploads/${hold.id}/image-url`).set('Cookie', mod.cookie).expect(403)).body.code).toBe('legal_hold');
    expect((await t.http().post(`/api/admin/moderation/uploads/${cb.id}/image-url`).set('Cookie', mod.cookie)).status).toBe(403);
    await t.http().post(`/api/admin/moderation/uploads/${hold.id}/decision`).set('Cookie', mod.cookie).send({ decision: 'approve' }).expect(403);
    const q = await t.http().get(`/api/admin/moderation/uploads?uploadId=${rb.body.id}`).set('Cookie', mod.cookie).expect(200);
    expect(q.body.cases.find((x: { id: string }) => x.id === hold.id)).toMatchObject({ legalHold: true, signals: null });
  });

  it('G-36 ADM-11 only TOTP-verified moderators reach the queue: owner, support, reviewer, customers and no-MFA sessions are refused', async () => {
    const owner = await f.staff('owner');
    const support = await f.staff('support');
    const reviewer = await f.staff('reviewer');
    const cust = await f.customer();
    const mod = await f.staff('moderator');
    for (const who of [owner, support, reviewer, cust]) {
      const r = await t.http().get('/api/admin/moderation/uploads').set('Cookie', who.cookie);
      expect([401, 403]).toContain(r.status);
    }
    const noMfa = f.sign(mod.id, 'moderator', false);
    expect([401, 403]).toContain((await t.http().get('/api/admin/moderation/uploads').set('Cookie', noMfa)).status);
  });

  it('EC-OPS-06 MOD-13 a case past its one-business-day promise shows as overdue, and customers see the longer wait', async () => {
    const c = await f.customer();
    const res = await f.upload(c, JPEG('BB_TEST:sexual=0.5')).expect(201);
    await f.scan(res.body.id);
    await t.prisma.upload.update({ where: { id: res.body.id }, data: { reviewReplyBy: new Date(Date.now() - 3600_000) } });
    const mod = await f.staff('moderator');
    const q = await t.http().get(`/api/admin/moderation/uploads?uploadId=${res.body.id}`).set('Cookie', mod.cookie).expect(200);
    expect(q.body.cases.find((x: { uploadId: string }) => x.uploadId === res.body.id)).toMatchObject({ overdue: true });
    expect(q.body.overdueCount).toBeGreaterThanOrEqual(1);
    expect((await f.get(c, res.body.id)).reviewSlow).toBe(true);
  });

  it('ADM-8 the queue pages through every undecided case and its counts cover the whole queue, not one page', async () => {
    const mod = await f.staff('moderator');
    for (let k = 0; k < 3; k++) {
      const c = await f.customer();
      const r = await f.upload(c, JPEG('BB_TEST:violence=0.5')).expect(201);
      await f.scan(r.body.id);
    }
    const first = await t.http().get('/api/admin/moderation/uploads?limit=1').set('Cookie', mod.cookie).expect(200);
    expect(first.body.cases).toHaveLength(1);
    expect(first.body.total).toBeGreaterThanOrEqual(3);
    expect(first.body.openCount).toBeGreaterThanOrEqual(3);
    expect(first.body.nextCursor).toEqual(first.body.cases[0].id);
    const second = await t.http().get(`/api/admin/moderation/uploads?limit=1&cursor=${first.body.nextCursor}`).set('Cookie', mod.cookie).expect(200);
    expect(second.body.cases).toHaveLength(1);
    expect(second.body.cases[0].id).not.toEqual(first.body.cases[0].id);
    await t.http().get('/api/admin/moderation/uploads?limit=500').set('Cookie', mod.cookie).expect(400);
  });
});
