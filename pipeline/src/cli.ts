/**
 * Seeding pipeline CLI (SEED-1). One command per collection, category or brief, resumable after a failure.
 *
 *   npm run pipeline -- run --collection couples --category at-the-beach --target 10
 *   npm run pipeline -- resume <runId>
 *   npm run pipeline -- coverage [--collection couples,kids] [--target N]
 *   npm run pipeline -- trial [--prompts 6] [--candidates-file trial.json] [--out trial.html]
 *   npm run pipeline -- templates
 *
 * Needs Postgres + Redis + the imaging worker (`docker compose up -d imaging`). Images from IMAGE_GENERATOR_DRIVER (mock = placeholder line art),
 * mock LLM (LLM_DRIVER), cost cap from the SEED_RUN_COST_CAP_CENTS setting, publish mode `auto` (SEED-6).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { findRepoRoot, loadEnv, type Env } from '@bb/config';
import { createLlmClient } from '../../apps/api/src/llm/create-llm-client';
import { LocalStorageService } from '../../apps/api/src/providers/storage/local-storage.service';
import { AzureStorageService } from '../../apps/api/src/providers/storage/azure-storage.service';
import type { StorageService } from '../../apps/api/src/providers/storage/storage-service';
import { Blocklist } from './blocklist';
import { buildImageChain, GENERATOR_MODES, type GeneratorMode } from './generators';
import { QueueImagingClient } from './imaging';
import { loadMatrix } from './matrix';
import { buildCoverage, buildRunReport, coverageMarkdown } from './reports';
import { resumeRun, startRun, type RunnerDeps } from './runner';
import { PipelineSettings } from './settings';
import { StateStore, type RunOptions } from './state';
import { TemplateStore } from './templates';
import { candidatesFromSettings, contactSheetHtml, generatorFor, loadCandidates, runTrial } from './trial';

export function parseArgs(argv: string[]): { cmd: string; positional: string[]; flags: Record<string, string> } {
  const [cmd = 'help', ...rest] = argv;
  const flags: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=', 2);
      if (v !== undefined) flags[k] = v;
      else if (rest[i + 1] && !rest[i + 1].startsWith('--')) flags[k] = rest[++i];
      else flags[k] = 'true';
    } else positional.push(a);
  }
  return { cmd, positional, flags };
}

const list = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
const int = (v: string | undefined, name: string): number | null => {
  if (v === undefined) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} must be a whole number`);
  return n;
};

function storageFor(env: Env): StorageService {
  return env.STORAGE_DRIVER === 'azure' ? new AzureStorageService(env.AZURE_STORAGE_CONNECTION_STRING) : new LocalStorageService(env.STORAGE_LOCAL_DIR, env.STORAGE_SIGNING_SECRET, env.API_PUBLIC_URL);
}

async function main(): Promise<void> {
  const { cmd, positional, flags } = parseArgs(process.argv.slice(2));
  if (cmd === 'help' || flags.help) {
    console.log(readFileSync(__filename, 'utf8').split('*/')[0]);
    return;
  }
  const env = loadEnv();
  const templates = new TemplateStore();
  if (cmd === 'templates') {
    for (const t of templates.list()) console.log(`${t.id} v${t.version} (${t.job}): ${t.description}`);
    return;
  }
  const prisma = new PrismaClient();
  const log = (m: string) => console.log(`[pipeline] ${m}`);
  let imaging: QueueImagingClient | null = null;
  try {
    const settings = await PipelineSettings.load(prisma);
    const matrix = loadMatrix();
    if (cmd === 'coverage') {
      const cov = await buildCoverage(prisma, matrix, { target: int(flags.target, 'target'), collections: list(flags.collection), categories: list(flags.category) });
      console.log(coverageMarkdown(cov));
      return;
    }
    imaging = new QueueImagingClient(env.REDIS_URL);
    const sizes = (await prisma.sizeOption.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } })).map((s) => ({ code: s.code, widthIn: Number(s.widthIn), heightIn: Number(s.heightIn), linePt: 1.5 }));
    if (cmd === 'trial') {
      const candidates = flags['candidates-file'] ? loadCandidates(flags['candidates-file']) : candidatesFromSettings(settings);
      const n = int(flags.prompts, 'prompts') ?? 6;
      // --category may name a category in any collection (couples or kids); default is the first couples category.
      const catCollection = matrix.collections.find((col) => col.categories.some((c) => c.slug === (flags.category ?? ''))) ?? matrix.collections[0];
      const cat = catCollection.categories.find((c) => c.slug === (flags.category ?? '')) ?? catCollection.categories[0];
      // Kids categories are measured against the kids minimum region, as the runner does.
      const minRegionTenths = catCollection.audience === 'kids' ? settings.get('MIN_REGION_KIDS_TENTHS_MM') : settings.get('MIN_REGION_TENTHS_MM');
      const scenes = cat.scenes.slice(0, n);
      const cells = await runTrial({ candidates, generators: candidates.map((c) => generatorFor(c, env, settings)), scenes, imaging, templates, sizes, minRegionMm: minRegionTenths / 10, log });
      const out = flags.out ?? join(findRepoRoot(), '.data', 'pipeline', `trial-${Date.now()}.html`);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, contactSheetHtml(candidates, scenes, cells));
      log(`contact sheet: ${out}`);
      return;
    }
    const states = new StateStore(join(findRepoRoot(), '.data', 'pipeline', 'runs'));
    const costCapCents = int(flags['cost-cap-cents'], 'cost-cap-cents') ?? settings.get('SEED_RUN_COST_CAP_CENTS');
    const llm = createLlmClient(env, () => settings.get('LLM_MODEL'), { costCapMicros: costCapCents > 0 ? costCapCents * 10_000 : null, log });
    // IMAGE_GENERATOR_DRIVER picks the provider(s); --generator overrides it for one run (never to mock in production).
    const generator = (flags.generator ?? env.IMAGE_GENERATOR_DRIVER) as GeneratorMode;
    if (!GENERATOR_MODES.includes(generator)) throw new Error(`--generator must be one of ${GENERATOR_MODES.join(', ')}`);
    if (generator === 'mock' && env.NODE_ENV === 'production') throw new Error('mock image generation is not allowed in production (M1-F01)');
    let interrupted = false;
    process.on('SIGINT', () => {
      if (interrupted) process.exit(130);
      interrupted = true;
      log('stopping after the current row (Ctrl-C again to abort)…');
    });
    const deps: RunnerDeps = {
      prisma,
      storage: storageFor(env),
      imaging,
      llm,
      images: buildImageChain(generator, env, settings),
      settings,
      matrix,
      templates,
      blocklist: new Blocklist(),
      states,
      nodeEnv: env.NODE_ENV,
      log,
      shouldStop: () => interrupted,
    };
    await deps.storage.ensureContainers();
    log(`LLM: ${llm.name} · images: ${generator} · storage: ${deps.storage.name} · cost cap ${costCapCents} cents`);
    let state;
    if (cmd === 'run') {
      const collections = list(flags.collection);
      if (!collections.length) throw new Error('--collection is required (couples, kids or both)');
      const options: RunOptions = {
        collections,
        categories: list(flags.category).length ? list(flags.category) : null,
        target: int(flags.target, 'target'),
        publish: (flags.publish ?? 'auto') as RunOptions['publish'],
        generator,
        costCapCents,
        candidatesPerRow: int(flags.candidates, 'candidates') ?? matrix.defaults.candidatesPerRow,
        maxRows: int(flags['max-rows'], 'max-rows'),
      };
      if (!['auto', 'review', 'publish'].includes(options.publish)) throw new Error('--publish must be auto, review or publish');
      state = await startRun(deps, options, flags['run-id']);
    } else if (cmd === 'resume') {
      if (!positional[0]) throw new Error('resume needs a run id');
      state = await resumeRun(deps, positional[0]);
    } else throw new Error(`unknown command ${cmd}; try help`);
    const report = buildRunReport(state);
    log(`run ${state.runId} ${state.status}${state.stopReason ? ` (${state.stopReason})` : ''}: loaded ${report.totals.loaded}, skipped ${report.totals.skipped}, failed ${report.totals.failed}, remaining ${report.remainingRows}, cost ${report.cost.totalCents} cents`);
    log(`report: ${join(states.dir(state.runId), 'report.md')}`);
    if (state.status !== 'completed') process.exitCode = 2;
  } finally {
    await imaging?.close();
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(`[pipeline] ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
}
