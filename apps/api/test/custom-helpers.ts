import jwt from 'jsonwebtoken';
import { loadEnv } from '@bb/config';
import { AUTH_COOKIES, type CustomUploadDto } from '@bb/contracts';
import { STORAGE_SERVICE, type StorageService } from '../src/providers/storage/storage-service';
import { CustomPipelineService } from '../src/custom/custom-pipeline.service';
import { SettingsService } from '../src/settings/settings.service';
import { keys } from '../src/custom/custom.util';
import { cookieHeader, parseSetCookies, uniqueEmail, uniqueIp, type TestApp } from './helpers';

/** Shared fixtures for the custom-outline suites. The Python worker is simulated: tests write the blobs it would
 * write into local test storage and hand its result to CustomPipelineService, exactly as QueueEvents would. */

/** A JPEG-looking buffer (magic bytes) carrying an optional mock-classifier marker. */
export const JPEG = (marker = '', pad = 64): Buffer =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(` JFIF fake ${marker} ${Math.random()} `), Buffer.alloc(pad, 0x20)]);
export const PNG = (marker = ''): Buffer => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`IHDR fake png ${marker} ${Math.random()}`)]);

export class CustomFixture {
  readonly env = loadEnv();
  readonly storage: StorageService;
  readonly pipeline: CustomPipelineService;
  readonly settings: SettingsService;
  private enabledBefore: boolean | null = null;
  staffActor = '';

  constructor(readonly t: TestApp) {
    this.storage = t.app.get(STORAGE_SERVICE);
    this.pipeline = t.app.get(CustomPipelineService);
    this.settings = t.app.get(SettingsService);
  }

  sign(sub: string, role: string, mfa: boolean): string {
    const token = jwt.sign({ sub, role, mfa, typ: 'access' }, this.env.JWT_ACCESS_SECRET, { algorithm: 'HS256', expiresIn: 300 });
    return `${AUTH_COOKIES.access}=${token}`;
  }

  async staff(role: 'owner' | 'moderator' | 'support' | 'reviewer' | 'content_manager') {
    const user = await this.t.prisma.user.create({
      data: { email: uniqueEmail(`custom-${role}`), role, emailVerifiedAt: new Date(), totpSecretEnc: 'v1:placeholder', totpEnabledAt: new Date() },
    });
    return { id: user.id, cookie: this.sign(user.id, role, true) };
  }

  async enable(on = true): Promise<void> {
    if (!this.staffActor) this.staffActor = (await this.staff('owner')).id;
    if (this.enabledBefore === null) this.enabledBefore = await this.settings.get('CUSTOM_OUTLINES_ENABLED');
    await this.settings.set('CUSTOM_OUTLINES_ENABLED', on, this.staffActor);
  }

  async restore(): Promise<void> {
    if (this.enabledBefore !== null) await this.settings.set('CUSTOM_OUTLINES_ENABLED', this.enabledBefore, this.staffActor);
  }

  async customer() {
    const email = uniqueEmail('custom');
    const res = await this.t.http().post('/api/auth/signup').set('X-Forwarded-For', uniqueIp()).send({ email, password: 'custom password 1', name: 'Custom Customer' }).expect(201);
    const user = await this.t.prisma.user.findUniqueOrThrow({ where: { email } });
    return { id: user.id, email, cookie: cookieHeader(parseSetCookies(res.headers['set-cookie']), AUTH_COOKIES.access), ip: uniqueIp() };
  }

  upload(c: { cookie: string; ip: string }, photo: Buffer, opts: { consent?: string | null; version?: string | null; name?: string } = {}) {
    let req = this.t.http().post('/api/custom/uploads').set('Cookie', c.cookie).set('X-Forwarded-For', c.ip);
    if (opts.consent !== null) req = req.field('consent', opts.consent ?? 'true');
    if (opts.version !== null) req = req.field('consentVersion', opts.version ?? 'custom-consent-2026-12-13');
    return req.attach('photo', photo, opts.name ?? 'photo.jpg');
  }

  /** Simulates the worker's `scan` step: writes the normalised copy (same bytes, so classifier markers carry over). */
  async scan(uploadId: string, opts: { bytes?: Buffer; width?: number; height?: number; issues?: string[]; warnings?: string[]; faces?: number; status?: string } = {}): Promise<void> {
    const bytes = opts.bytes ?? (await this.storage.get('uploads', keys.original(uploadId)));
    await this.storage.put({ container: 'uploads', key: keys.normalised(uploadId), body: bytes, contentType: 'image/jpeg' });
    await this.pipeline.apply({
      step: 'scan',
      uploadId,
      status: opts.status ?? 'ok',
      normalizedKey: keys.normalised(uploadId),
      width: opts.width ?? 3000,
      height: opts.height ?? 4000,
      sourceFormat: 'jpeg',
      quality: { issues: opts.issues ?? [], warnings: opts.warnings ?? [], faces: opts.faces ?? 1 },
    });
  }

  /** Simulates the worker's `convert` step for a conversion job. `previewMarkers[i]` lands in variant i's preview. */
  async convert(uploadId: string, jobId: string, opts: { previewMarkers?: string[]; ok?: boolean[]; status?: string; sizes?: string[] } = {}): Promise<void> {
    const sizes = await this.pipeline.sizes();
    const variants = [];
    for (let i = 0; i < 3; i++) {
      const v = keys.variant(uploadId, jobId, i);
      await this.storage.put({ container: 'uploads', key: v.svgKey, body: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L${i} 1"/></svg>`), contentType: 'image/svg+xml' });
      await this.storage.put({ container: 'uploads', key: v.cleanKey, body: PNG('clean'), contentType: 'image/png' });
      await this.storage.put({ container: 'uploads', key: v.previewKey, body: PNG(opts.previewMarkers?.[i] ?? ''), contentType: 'image/png' });
      variants.push({ index: i, ...v, regions: 40 + i, ok: opts.ok?.[i] ?? true, sizes: sizes.map((s) => ({ code: s.code, smallestRegionMm2: 30, ok: opts.sizes ? opts.sizes.includes(s.code) : true })) });
    }
    await this.pipeline.apply({ step: 'convert', uploadId, conversionJobId: jobId, status: opts.status ?? 'ok', variants });
  }

  async get(c: { cookie: string }, id: string): Promise<CustomUploadDto> {
    return (await this.t.http().get(`/api/custom/uploads/${id}`).set('Cookie', c.cookie).expect(200)).body;
  }

  /** Upload + clean scan -> a `ready` upload. */
  async ready(c: { cookie: string; ip: string }, scan: Parameters<CustomFixture['scan']>[1] = {}): Promise<string> {
    const res = await this.upload(c, JPEG()).expect(201);
    await this.scan(res.body.id, scan);
    return res.body.id;
  }

  convertReq(c: { cookie: string }, id: string, body: Record<string, unknown> = {}) {
    return this.t
      .http()
      .post(`/api/custom/uploads/${id}/conversions`)
      .set('Cookie', c.cookie)
      .send({ rect: { x: 0, y: 0, w: 1, h: 1 }, orientation: 'portrait', detailLevel: 'medium', ...body });
  }

  async latestJob(uploadId: string) {
    return this.t.prisma.conversionJob.findFirstOrThrow({ where: { uploadId }, orderBy: { createdAt: 'desc' } });
  }

  /** Ready upload -> converted -> picked design. */
  async design(c: { cookie: string; ip: string }): Promise<{ uploadId: string; designId: string; jobId: string }> {
    const uploadId = await this.ready(c);
    await this.convertReq(c, uploadId).expect(202);
    const job = await this.latestJob(uploadId);
    await this.convert(uploadId, job.id);
    const res = await this.t.http().post(`/api/custom/uploads/${uploadId}/pick`).set('Cookie', c.cookie).send({ jobId: job.id, variant: 1 }).expect(201);
    return { uploadId, designId: res.body.designId, jobId: job.id };
  }
}
