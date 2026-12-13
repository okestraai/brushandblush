/**
 * CUS-9: customer photos are never sent to an outside model. Higgsfield's terms allow training on inputs and
 * outputs, and Together AI is our text LLM; neither may see a customer photo or anything derived from it.
 * Custom conversion runs only in our own imaging worker (OpenCV + vector tracing). Two guards:
 *  1. static: the custom and moderation-upload code imports no image-generation / LLM provider and names no vendor;
 *  2. runtime: with IMAGE_GENERATOR and LLM_CLIENT replaced by throwing spies, the whole flow (upload -> scan ->
 *     convert -> pick) still works and neither spy is touched.
 * The Python side has the same static guard (apps/imaging/bb_imaging/custom/test_custom.py PrivacyGuardTest).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { loadEnv, resetEnvCache } from '@bb/config';
import { runSeed } from '../../../prisma/seed';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { EMAIL_SENDER, type MockEmailSender } from '../src/providers/email/email-sender';
import { IMAGE_GENERATOR } from '../src/providers/image/image-generator';
import { LLM_CLIENT } from '../src/llm/llm-client';
import type { TestApp } from './helpers';
import { CustomFixture, JPEG } from './custom-helpers';

const SRC = join(__dirname, '..', 'src');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));

describe('CUS-9 customer photos never reach an outside model', () => {
  it('CUS-9 custom and upload-moderation code imports no image generator or LLM client and names no vendor', () => {
    const list = [...files(join(SRC, 'custom')), ...files(join(SRC, 'moderation'))];
    expect(list.length).toBeGreaterThan(8);
    for (const file of list) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/IMAGE_GENERATOR|ImageGenerator|LLM_CLIENT|LlmClient/);
      expect(text, file).not.toMatch(/from ['"][^'"]*(providers\/image|\/llm\/|together|openai|higgsfield)[^'"]*['"]/i);
      expect(text, file).not.toMatch(/higgsfield|together\.ai|api\.together|openai\.com/i);
      expect(text, file).not.toMatch(/\bfetch\(|axios|node:https?['"]/);
    }
  });

  describe('runtime', () => {
    let t: TestApp;
    let f: CustomFixture;
    const generate = vi.fn(async () => {
      throw new Error('CUS-9: the image generator must never be called from the custom path');
    });
    const chat = vi.fn(async () => {
      throw new Error('CUS-9: the LLM must never be called from the custom path');
    });

    beforeAll(async () => {
      resetEnvCache();
      const env = loadEnv();
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(IMAGE_GENERATOR)
        .useValue({ name: 'guard', generate })
        .overrideProvider(LLM_CLIENT)
        .useValue({ chat, totals: () => ({}) })
        .compile();
      const app = moduleRef.createNestApplication({ rawBody: true, logger: ['error'] });
      configureApp(app, env);
      await app.init();
      t = { app, http: () => request(app.getHttpServer()), prisma: app.get(PrismaService), email: app.get<MockEmailSender>(EMAIL_SENDER), close: () => app.close() };
      await runSeed(t.prisma, env, { writeAssets: false });
      f = new CustomFixture(t);
      await f.enable(true);
    });
    afterAll(async () => {
      await f.restore();
      await t.close();
    });

    it('CUS-9 upload -> scan -> convert -> regenerate -> pick never calls IMAGE_GENERATOR or LLM_CLIENT', async () => {
      const c = await f.customer();
      const { uploadId, designId } = await f.design(c);
      await f.convertReq(c, uploadId, { detailLevel: 'simple' }).expect(202);
      await f.convert(uploadId, (await f.latestJob(uploadId)).id);
      await t.http().get(`/api/custom/designs/${designId}/detail`).set('Cookie', c.cookie).expect(200);
      const review = await f.upload(c, JPEG('BB_TEST:celebrity=0.6')).expect(201);
      await f.scan(review.body.id);
      expect(generate).not.toHaveBeenCalled();
      expect(chat).not.toHaveBeenCalled();
    });
  });
});
