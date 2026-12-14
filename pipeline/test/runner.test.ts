import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { loadEnv } from '@bb/config';
import { MockLlmClient } from '../../apps/api/src/llm/mock-llm-client';
import { LocalStorageService } from '../../apps/api/src/providers/storage/local-storage.service';
import { runSeed } from '../../prisma/seed';
import { Blocklist } from '../src/blocklist';
import { FallbackImageGenerator, PlaceholderImageGenerator, type PipelineImageGenerator } from '../src/generators';
import { BriefMatrix, type MatrixCollection } from '../src/matrix';
import { buildCoverage } from '../src/reports';
import { resumeRun, RunRefusedError, startRun, type RunnerDeps } from '../src/runner';
import { PipelineSettings } from '../src/settings';
import { StateStore, type RunOptions } from '../src/state';
import { TemplateStore } from '../src/templates';
import { fakeImaging, ScriptedGenerator } from './fakes';

/**
 * SEED-1..9 end to end against the test database, with the mock LLM, a scripted image provider and a fake
 * imaging worker (the Python checks have their own tests). One filter combination per collection keeps it small.
 */
const prisma = new PrismaClient();
const env = loadEnv();
const stateDir = mkdtempSync(join(tmpdir(), 'bb-pipeline-'));
const runIds: string[] = [];
let n = 0;
const runId = (label: string) => {
  const id = `t${Date.now().toString(36)}${++n}-${label}`;
  runIds.push(id);
  return id;
};

const couples = (scenes: string[]): MatrixCollection => ({
  slug: 'couples',
  audience: 'couples',
  rating: 'general',
  targetPerCategory: 150,
  pairings: ['two_women'],
  detailLevels: ['simple'],
  orientations: ['portrait'],
  requiredTerms: { commercialUse: true },
  categories: [{ slug: 'at-the-beach', scenes }],
});
const kids = (scenes: string[]): MatrixCollection => ({
  slug: 'kids',
  audience: 'kids',
  rating: 'kids',
  targetPerCategory: 100,
  pairings: ['not_applicable'],
  detailLevels: ['simple'],
  ageBands: ['age_6_8'],
  orientations: ['landscape'],
  requiredTerms: { commercialUse: true, kidsContent: true },
  categories: [{ slug: 'animals', scenes }],
});
const matrixOf = (collections: MatrixCollection[], sceneTarget = 4): BriefMatrix =>
  BriefMatrix.parse({
    version: 1,
    defaults: { overGenerate: 0.5, candidatesPerRow: 2, sceneTarget, template: { id: 'lineart', version: 1 }, strictTemplate: { id: 'lineart', version: 2 }, colouredTemplate: { id: 'coloured', version: 1 } },
    collections,
  });

/** Target = what the combo already has + `extra`, so the plan always has rows whatever other suites left behind. */
async function targetFor(col: MatrixCollection, extra: number): Promise<number> {
  const collection = await prisma.collection.findFirstOrThrow({ where: { slug: col.slug } });
  const category = await prisma.category.findFirstOrThrow({ where: { collectionId: collection.id, slug: col.categories[0].slug } });
  const have = await prisma.design.count({
    where: { categoryId: category.id, isCustom: false, status: { in: ['in_review', 'approved', 'published'] }, pairing: col.pairings[0], detailLevel: col.detailLevels[0], orientation: col.orientations[0], ageBand: col.ageBands?.[0] ?? null },
  });
  return have + extra;
}

function deps(over: Partial<RunnerDeps> & { matrix: BriefMatrix; providers?: PipelineImageGenerator[] }): RunnerDeps & { imaging: ReturnType<typeof fakeImaging> } {
  const { providers, ...rest } = over;
  return {
    prisma,
    storage: new LocalStorageService(join(stateDir, 'storage'), 'test-signing-secret-test-signing-secret', 'http://127.0.0.1:4999'),
    imaging: fakeImaging(),
    llm: new MockLlmClient(),
    images: new FallbackImageGenerator(providers ?? [new ScriptedGenerator()], { retryBudget: 2, sleep: async () => undefined }),
    settings: PipelineSettings.fromObject({}),
    templates: new TemplateStore(),
    blocklist: new Blocklist(),
    states: new StateStore(stateDir),
    nodeEnv: 'test',
    ...rest,
  } as RunnerDeps & { imaging: ReturnType<typeof fakeImaging> };
}

const opts = (o: Partial<RunOptions>): RunOptions => ({ collections: ['couples'], categories: null, target: null, publish: 'review', generator: 'mock', costCapCents: 0, candidatesPerRow: 2, maxRows: null, ...o });

beforeAll(async () => {
  await runSeed(prisma, env, { writeAssets: false });
});
afterAll(async () => {
  const gens = await prisma.designGeneration.findMany({ where: { runId: { in: runIds } }, select: { designId: true } });
  await prisma.design.deleteMany({ where: { id: { in: gens.map((g) => g.designId) } } });
  await prisma.seedRun.deleteMany({ where: { id: { in: runIds } } });
  await prisma.$disconnect();
  rmSync(stateDir, { recursive: true, force: true });
});

describe('seeding run (SEED-1, SEED-4, SEED-7, MOD-5)', () => {
  it('SEED-1 MOD-5 loads designs as in_review with assets and the full generation record', async () => {
    const col = couples(['building a sandcastle together', 'sharing ice cream on the sand', 'flying a kite on the shore', 'collecting shells at low tide']);
    const d = deps({ matrix: matrixOf([col]) });
    const id = runId('load');
    const state = await startRun(d, opts({ target: await targetFor(col, 2), maxRows: 3 }), id);
    expect(state.status).toBe('completed');
    expect(state.rows).toHaveLength(3);
    expect(state.rows.every((r) => r.status === 'done')).toBe(true);

    const gens = await prisma.designGeneration.findMany({ where: { runId: id }, include: { design: { include: { assets: true, sizes: true, mediums: true } } } });
    expect(gens).toHaveLength(3);
    for (const g of gens) {
      expect(g.design.status).toBe('in_review');
      expect(g.design.publishedAt).toBeNull();
      expect(g.design.rating).toBe('general');
      expect(g.design.pairing).toBe('two_women');
      expect(g).toMatchObject({ generator: 'scripted', modelVersion: 'scripted-v1', templateId: 'lineart', templateVersion: 1, llmModel: 'mock-llm', checksPassed: true, proposedRating: 'general' });
      expect(g.prompt).toContain(g.scene);
      expect(g.perceptualHash).toMatch(/^[0-9a-f]{16}$/);
      // Vector masters per offered size, preview and coloured example are all rendered from the SVG.
      const kinds = g.design.assets.map((a) => a.kind).sort();
      expect(kinds.filter((k) => k === 'master').length).toBeGreaterThan(1);
      expect(kinds).toContain('preview');
      expect(kinds).toContain('coloured_example');
      expect(g.design.sizes.length).toBeGreaterThan(0);
      expect(g.design.mediums.length).toBeGreaterThan(0);
      expect((g.checks as { candidates: unknown[] }).candidates.length).toBeGreaterThan(0);
    }
    expect(readFileSync(join(stateDir, 'storage', 'masters', ...`designs/${gens[0].design.slug}/master.svg`.split('/')), 'utf8')).toContain('<svg');

    // SEED-4: run report with per-category counts and cost, stored for the admin console too.
    const run = await prisma.seedRun.findUniqueOrThrow({ where: { id } });
    expect(run.status).toBe('completed');
    expect(run.finishedAt).not.toBeNull();
    const report = run.report as { totals: { loaded: number; candidatesGenerated: number }; categories: unknown[] };
    expect(report.totals.loaded).toBe(3);
    expect(report.totals.candidatesGenerated).toBe(6);
    expect(readFileSync(join(stateDir, id, 'report.md'), 'utf8')).toContain('Per category (SEED-4)');
  });

  it('SEED-6 dev/test runs in auto mode publish at once; production refuses --publish before doing anything', async () => {
    const col = couples(['walking barefoot along the waterline', 'reading in a hammock between palms', 'a bonfire on the beach at night', 'paddleboarding on calm water']);
    const id = runId('auto');
    const state = await startRun(deps({ matrix: matrixOf([col]) }), opts({ publish: 'auto', target: await targetFor(col, 1), maxRows: 1 }), id);
    const g = await prisma.designGeneration.findFirstOrThrow({ where: { runId: id }, include: { design: true } });
    expect(state.rows[0].status).toBe('done');
    expect(g.design.status).toBe('published');
    expect(g.design.publishedAt).not.toBeNull();

    const prodId = runId('prod');
    await expect(startRun(deps({ matrix: matrixOf([col]), nodeEnv: 'production' }), opts({ publish: 'publish', target: 10 }), prodId)).rejects.toBeInstanceOf(RunRefusedError);
    expect(await prisma.seedRun.findUnique({ where: { id: prodId } })).toBeNull();
  });

  it('EC-SEED-01 a refused prompt is logged and skipped; the run continues', async () => {
    const col = couples(['REFUSE a beach scene', 'watching waves from beach chairs', 'relaxing under a striped umbrella', 'snorkelling in a clear lagoon']);
    const id = runId('refuse');
    const d = deps({ matrix: matrixOf([col]) });
    const state = await startRun(d, opts({ target: await targetFor(col, 4), maxRows: 4 }), id);
    const refused = state.rows.filter((r) => r.status === 'skipped');
    expect(refused.length).toBeGreaterThan(0);
    expect(refused.every((r) => r.reason?.startsWith('refused:scripted:refused'))).toBe(true);
    expect(state.rows.some((r) => r.status === 'done')).toBe(true);
    expect(state.status).toBe('completed');
  });

  it('EC-SEED-02 shaded output retries the row once with the stricter template', async () => {
    const col = couples(['SHADE a sunset swim', 'SHADE a sunset picnic', 'SHADE dunes at dusk', 'SHADE a beach hut']);
    const id = runId('strict');
    const gen = new ScriptedGenerator();
    const state = await startRun(deps({ matrix: matrixOf([col]), providers: [gen] }), opts({ target: await targetFor(col, 1), maxRows: 1 }), id);
    expect(state.rows[0].status).toBe('done');
    expect(gen.prompts.some((p) => !p.includes('STRICT:'))).toBe(true);
    expect(gen.prompts.at(-1)).toContain('STRICT:');
    const g = await prisma.designGeneration.findFirstOrThrow({ where: { runId: id } });
    expect(g.templateVersion).toBe(2);
  });

  it('SIZE-1 a design that is not colourable at every sellable size is rejected', async () => {
    const col = couples(['sharing a towel on the dunes', 'a beach picnic at noon', 'watching boats from the pier', 'a sandcastle with flags']);
    const d = deps({ matrix: matrixOf([col]), imaging: fakeImaging({ offered: (s) => s.code !== '5x7' }) });
    const state = await startRun(d, opts({ target: await targetFor(col, 1), maxRows: 1 }), runId('size1'));
    expect(state.rows[0].status).toBe('rejected');
    expect(state.rows[0].reason).toContain('size_not_colourable:5x7');
    // simple designs are sold at every active size, so every size is required
    const active = (await prisma.sizeOption.findMany({ where: { active: true } })).map((s) => s.code).sort();
    expect([...d.imaging.requiredSeen[0]].sort()).toEqual(active);
  });

  it('SIZE-1 sizes a compatibility rule never sells for the detail level are not required (intricate starts at 8x10)', async () => {
    const col = { ...couples(['reading in a hammock between palms', 'a sunset swim', 'beach chairs at dusk', 'a striped umbrella']), detailLevels: ['intricate' as const] };
    const d = deps({ matrix: matrixOf([col]), imaging: fakeImaging({ offered: (s) => s.code !== '5x7' }) });
    const state = await startRun(d, opts({ target: await targetFor(col, 1), maxRows: 1 }), runId('size1i'));
    expect(state.rows[0].status).toBe('done');
    expect(d.imaging.requiredSeen[0]).not.toContain('5x7');
    expect(d.imaging.requiredSeen[0]).toContain('8x10');
  });

  it('SEED-4 EC-SEED-04 the cost cap stops the run with progress saved, and resume continues after the cap is raised', async () => {
    const col = couples(['a beach volleyball game', 'a seaside lighthouse walk', 'a sunrise beach jog', 'feeding gulls on the pier']);
    const id = runId('cap');
    // 1 cent per image, 2 candidates per row => 2 cents per row; a 3-cent cap stops after the second row.
    const d = deps({ matrix: matrixOf([col]), providers: [new ScriptedGenerator('scripted', { costMicrosPerImage: 10_000 })] });
    const state = await startRun(d, opts({ target: await targetFor(col, 4), maxRows: 4, costCapCents: 3 }), id);
    expect(state.status).toBe('stopped');
    expect(state.stopReason).toBe('cost_cap');
    expect(state.rows.filter((r) => r.status === 'done')).toHaveLength(2);
    expect(state.rows.filter((r) => r.status === 'pending')).toHaveLength(2);
    expect(state.cost.imageMicrosByProvider).toEqual({ scripted: 40_000 });
    expect((await prisma.seedRun.findUniqueOrThrow({ where: { id } })).status).toBe('stopped');

    const saved = d.states.load(id);
    saved.options.costCapCents = 0;
    d.states.save(saved);
    const resumed = await resumeRun(d, id);
    expect(resumed.status).toBe('completed');
    expect(resumed.rows.every((r) => r.status === 'done')).toBe(true);
    expect(await prisma.designGeneration.count({ where: { runId: id } })).toBe(4);
  });

  it('SEED-1 resume after an interrupt or a crash never loads a row twice', async () => {
    const col = couples(['skipping stones at the shore', 'a beach cafe breakfast', 'watching surfers from the dunes', 'a tide pool discovery']);
    const id = runId('resume');
    let rows = 0;
    const d = deps({ matrix: matrixOf([col]), shouldStop: () => rows++ >= 2 });
    const first = await startRun(d, opts({ target: await targetFor(col, 3), maxRows: 4 }), id);
    expect(first.status).toBe('stopped');
    expect(first.stopReason).toBe('interrupted');
    expect(first.rows.filter((r) => r.status === 'done')).toHaveLength(2);

    // Simulate a crash between the database load and the state save: the row still says pending.
    const saved = d.states.load(id);
    const crashed = saved.rows.find((r) => r.status === 'done')!;
    crashed.status = 'pending';
    d.states.save(saved);
    const llmCalls = (d.llm as MockLlmClient).calls.length;
    const resumed = await resumeRun({ ...d, shouldStop: () => false }, id);
    expect(resumed.status).toBe('completed');
    expect(await prisma.designGeneration.count({ where: { runId: id } })).toBe(4);
    // Scenes were cached in state; resume does not pay for them again.
    expect((d.llm as MockLlmClient).calls.slice(llmCalls).some((c) => c.label === 'scene_expansion')).toBe(false);
  });

  it('SEED-9 blocklisted seed scenes never reach the image provider and are reported', async () => {
    const col = couples(['a beach day in the style of Hokusai', 'kids from Peppa Pig at the beach', 'a beach umbrella picnic', 'building a driftwood shelter']);
    const id = runId('block');
    const gen = new ScriptedGenerator();
    const state = await startRun(deps({ matrix: matrixOf([col], 2), providers: [gen] }), opts({ target: await targetFor(col, 2), maxRows: 3 }), id);
    expect(state.droppedScenes.map((s) => s.reason)).toEqual(expect.arrayContaining(['blocklist:pattern:in the style of', 'blocklist:brand:peppa pig']));
    expect(gen.prompts.some((p) => /hokusai|peppa/i.test(p))).toBe(false);
  });

  it('EC-SEED-06 a provider whose terms forbid kids content is never used for Kids; with no allowed provider the run is refused', async () => {
    const col = kids(['a lion cub napping in tall grass', 'a family of ducks crossing a pond', 'a giraffe eating leaves', 'puppies playing with a ball']);
    const noKids = new ScriptedGenerator('adults-only', { terms: { commercialUse: true, kidsContent: false } });
    await expect(startRun(deps({ matrix: matrixOf([col]), providers: [noKids] }), opts({ collections: ['kids'], target: 5 }), runId('terms-refused'))).rejects.toThrow(/no image provider/);

    const ok = new ScriptedGenerator('kids-ok');
    const id = runId('terms');
    const state = await startRun(deps({ matrix: matrixOf([col]), providers: [noKids, ok] }), opts({ collections: ['kids'], target: await targetFor(col, 1), maxRows: 1 }), id);
    expect(state.excludedProviders).toEqual([{ collection: 'kids', provider: 'adults-only', reason: 'terms do not allow this collection' }]);
    expect(noKids.prompts).toHaveLength(0);
    const g = await prisma.designGeneration.findFirstOrThrow({ where: { runId: id }, include: { design: true } });
    expect(g.generator).toBe('kids-ok');
    expect(g.design).toMatchObject({ rating: 'kids', ageBand: 'age_6_8', audience: 'kids', status: 'in_review' });
  });

  it('SEED-2 the placeholder generator (default for dev and the proof run) loads designs end to end', async () => {
    const col = couples(['a sunset stroll on the pier', 'a beach towel nap', 'a sea glass hunt', 'a windy beach walk']);
    const id = runId('placeholder');
    const state = await startRun(deps({ matrix: matrixOf([col]), providers: [new PlaceholderImageGenerator()] }), opts({ target: await targetFor(col, 1), maxRows: 1 }), id);
    expect(state.rows[0].status).toBe('done');
    expect((await prisma.designGeneration.findFirstOrThrow({ where: { runId: id } })).generator).toBe('placeholder');
  });
});

describe('coverage report (SEED-5)', () => {
  it('SEED-5 counts designs per filter cell against the targets and lists gaps', async () => {
    const col = couples(['a beach scene']);
    const cov = await buildCoverage(prisma, matrixOf([col]), { target: 1_000_000 });
    expect(cov.categories).toHaveLength(1);
    const c = cov.categories[0];
    expect(c).toMatchObject({ collection: 'couples', category: 'at-the-beach', target: 1_000_000 });
    expect(c.gaps.find((g) => g.key === 'two_women/simple/portrait/-')).toMatchObject({ target: 1_000_000 });
    expect(c.have).toBeGreaterThan(0);
    expect(cov.categoriesShort).toBe(1);
    const met = await buildCoverage(prisma, matrixOf([col]), { target: 0 });
    expect(met.categories[0].gaps.filter((g) => !g.key.startsWith('size:'))).toEqual([]);
  });
});
