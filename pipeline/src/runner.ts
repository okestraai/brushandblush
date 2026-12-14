import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { LINE_WEIGHT_SETTING_BY_SIZE, type SettingKey } from '@bb/contracts';
import { LlmError, type LlmClient } from '../../apps/api/src/llm/llm-client';
import type { StorageService } from '../../apps/api/src/providers/storage/storage-service';
import type { Blocklist } from './blocklist';
import { ChainExhaustedError, GENERATION_PX, type FallbackImageGenerator, type PipelineImage } from './generators';
import type { CheckResult, CleanResult, ImagingClient, SizeSpec, TraceResult } from './imaging';
import { BlockedError, expandScenes, writeMetadata } from './llm-steps';
import { designSlug, existingHashes, loadDesign, mediumsFor } from './loader';
import { comboKey, planCategory, type BriefMatrix, type MatrixCollection } from './matrix';
import { buildCoverage, buildRunReport, reportMarkdown, type RunReport } from './reports';
import type { PipelineSettings } from './settings';
import { costMicros, type RowState, type RunOptions, type RunState, type StateStore } from './state';
import { renderTemplate, type TemplateStore } from './templates';

export interface RunnerDeps {
  prisma: PrismaClient;
  storage: StorageService;
  imaging: ImagingClient;
  llm: LlmClient;
  images: FallbackImageGenerator;
  settings: PipelineSettings;
  matrix: BriefMatrix;
  templates: TemplateStore;
  blocklist: Blocklist;
  states: StateStore;
  nodeEnv: 'development' | 'test' | 'production';
  log?: (msg: string) => void;
  /** Ctrl-C: finish the current row, save, report what remains. */
  shouldStop?: () => boolean;
}

export class RunRefusedError extends Error {}

const PAIRING_PHRASE: Record<string, string> = {
  woman_man: 'a woman and a man, both adults',
  two_women: 'two women, both adults',
  two_men: 'two men, both adults',
  not_applicable: 'a cheerful scene',
};
const DETAIL_PHRASE: Record<string, string> = {
  simple: 'Simple composition with large open areas.',
  medium: 'Moderate detail with medium-sized areas.',
  intricate: 'Intricate detail with many small areas.',
};
const AGE_PHRASE: Record<string, string> = {
  age_3_5: 'For children aged 3 to 5: very large shapes, few details.',
  age_6_8: 'For children aged 6 to 8: clear shapes with some detail.',
  age_9_12: 'For children aged 9 to 12: more detail, still clear shapes.',
};

/** SEED-6 + MOD-1: dev/staging publish seeded designs at once; production loads them as in_review only. */
export function statusFor(mode: RunOptions['publish'], nodeEnv: RunnerDeps['nodeEnv']): 'in_review' | 'published' {
  if (nodeEnv === 'production') {
    if (mode === 'publish') throw new RunRefusedError('On the live site only reviewed designs publish (SEED-6, MOD-1); --publish is refused in production');
    return 'in_review';
  }
  return mode === 'review' ? 'in_review' : 'published';
}

export function scopeOf(o: RunOptions): string {
  return `${o.collections.join('+')}${o.categories?.length ? `:${o.categories.join('+')}` : ''}`;
}

export async function startRun(deps: RunnerDeps, options: RunOptions, runId?: string): Promise<RunState> {
  statusFor(options.publish, deps.nodeEnv); // refuse before doing anything
  const id = runId ?? `${new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')}-${scopeOf(options).replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`;
  if (deps.states.exists(id)) throw new RunRefusedError(`run ${id} already exists; use resume`);
  const state: RunState = {
    runId: id,
    scope: scopeOf(options),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'running',
    options,
    plans: [],
    scenes: {},
    droppedScenes: [],
    rows: [],
    cost: { llmMicros: 0, imageMicrosByProvider: {} },
    excludedProviders: [],
  };
  const cols = deps.matrix.collections.filter((c) => options.collections.includes(c.slug));
  if (!cols.length) throw new RunRefusedError(`no collection in the matrix matches ${options.collections.join(', ')}`);
  for (const col of cols) {
    // EC-SEED-06 / EC-GEN-07: a provider whose terms forbid this collection is never used for it; checked before any run.
    for (const p of deps.images.providers) {
      if (!p.configured('outline')) continue;
      if ((col.requiredTerms.commercialUse && !p.terms.commercialUse) || (col.requiredTerms.kidsContent && !p.terms.kidsContent)) {
        state.excludedProviders.push({ collection: col.slug, provider: p.provider, reason: 'terms do not allow this collection' });
      }
    }
    if (!deps.images.configured('outline', col.requiredTerms).length) {
      throw new RunRefusedError(`no image provider is configured and allowed for ${col.slug} (check settings, keys and provider terms)`);
    }
    const collection = await deps.prisma.collection.findUnique({ where: { storefront_slug: { storefront: 'main', slug: col.slug } } });
    if (!collection) throw new RunRefusedError(`collection ${col.slug} is not in the database (run the seed first)`);
    for (const cat of col.categories) {
      if (options.categories?.length && !options.categories.includes(cat.slug)) continue;
      const category = await deps.prisma.category.findFirst({ where: { collectionId: collection.id, slug: cat.slug } });
      if (!category) throw new RunRefusedError(`category ${col.slug}/${cat.slug} is not in the database`);
      const existing = await deps.prisma.design.groupBy({
        by: ['pairing', 'detailLevel', 'orientation', 'ageBand'],
        where: { categoryId: category.id, isCustom: false, status: { in: ['in_review', 'approved', 'published'] } },
        _count: { _all: true },
      });
      const existingByCombo: Record<string, number> = {};
      for (const e of existing) existingByCombo[comboKey(e)] = e._count._all;
      const { plan, rows } = planCategory(id, col, cat.slug, { target: options.target ?? cat.target ?? col.targetPerCategory, overGenerate: deps.matrix.defaults.overGenerate, existingByCombo });
      state.plans.push(plan);
      state.rows.push(...rows.map((r) => ({ ...r, status: 'pending' as const, attempts: 0 })));
    }
  }
  if (options.maxRows !== null) state.rows = state.rows.slice(0, options.maxRows);
  deps.states.save(state);
  await deps.prisma.seedRun.create({ data: { id, scope: state.scope, status: 'running', options: JSON.parse(JSON.stringify(options)), costCapCents: options.costCapCents } });
  deps.log?.(`run ${id}: ${state.rows.length} rows planned across ${state.plans.length} categories`);
  return execute(deps, state);
}

export async function resumeRun(deps: RunnerDeps, runId: string): Promise<RunState> {
  if (!deps.states.exists(runId)) throw new RunRefusedError(`no saved state for run ${runId}`);
  const state = deps.states.load(runId);
  statusFor(state.options.publish, deps.nodeEnv);
  state.status = 'running';
  delete state.stopReason;
  deps.log?.(`resume ${runId}: ${state.rows.filter((r) => r.status === 'pending' || r.status === 'failed').length} rows left`);
  return execute(deps, state);
}

interface Evaluation {
  image: PipelineImage;
  clean: CleanResult;
  check?: CheckResult;
  trace?: TraceResult;
  passed: boolean;
  reasons: string[];
}

/** A compatibility rule that blocks a size outright for a detail level and/or audience (no medium, format or kit type). */
export interface SizeBlock {
  sizeCode: string;
  detailLevel: string | null;
  audience: string | null;
}

/**
 * SIZE-1 (DECISIONS 2026-12-13): a catalog design must be colourable at every size it can be sold at, i.e. every
 * active size except those a compatibility rule always blocks for its detail level and audience (intricate starts
 * at 8x10). A candidate that misses one is rejected like any other quality failure and the row retries.
 */
export function requiredSizeCodes(sizes: SizeSpec[], blocks: SizeBlock[], detailLevel: string, audience: string): string[] {
  const blocked = new Set(blocks.filter((b) => (b.detailLevel === null || b.detailLevel === detailLevel) && (b.audience === null || b.audience === audience)).map((b) => b.sizeCode));
  return sizes.map((s) => s.code).filter((c) => !blocked.has(c));
}

async function execute(deps: RunnerDeps, state: RunState): Promise<RunState> {
  const log = deps.log ?? (() => undefined);
  const llmStart = deps.llm.totals().costMicros;
  const llmBase = state.cost.llmMicros;
  const syncLlmCost = () => (state.cost.llmMicros = llmBase + (deps.llm.totals().costMicros - llmStart));
  const capMicros = state.options.costCapCents * 10_000;
  const sizes = (await deps.prisma.sizeOption.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } })).map<SizeSpec>((s) => ({
    code: s.code,
    widthIn: Number(s.widthIn),
    heightIn: Number(s.heightIn),
    linePt: (LINE_WEIGHT_SETTING_BY_SIZE[s.code] ? Number(deps.settings.get(LINE_WEIGHT_SETTING_BY_SIZE[s.code] as SettingKey)) : 150) / 100,
  }));
  const sizeBlocks: SizeBlock[] = (
    await deps.prisma.compatibilityRule.findMany({ where: { allowed: false, sizeId: { not: null }, mediumId: null, format: null, kitType: null }, include: { size: true } })
  ).map((r) => ({ sizeCode: r.size!.code, detailLevel: r.detailLevel, audience: r.audience }));
  const ctxCache = new Map<string, { col: MatrixCollection; collectionId: string; categoryId: string; hashes: Array<{ id: string; hash: string }> }>();
  const ctx = async (row: RowState) => {
    const k = `${row.collection}/${row.category}`;
    let c = ctxCache.get(k);
    if (!c) {
      const col = deps.matrix.collections.find((x) => x.slug === row.collection)!;
      const collection = await deps.prisma.collection.findUniqueOrThrow({ where: { storefront_slug: { storefront: 'main', slug: row.collection } } });
      const category = await deps.prisma.category.findFirstOrThrow({ where: { collectionId: collection.id, slug: row.category } });
      c = { col, collectionId: collection.id, categoryId: category.id, hashes: await existingHashes(deps.prisma, collection.id) };
      ctxCache.set(k, c);
    }
    return c;
  };

  const stop = (reason: string) => {
    state.status = 'stopped';
    state.stopReason = reason;
  };
  let consecutiveFailures = 0;

  try {
    for (const row of state.rows) {
      if (row.status !== 'pending' && row.status !== 'failed') continue;
      if (deps.shouldStop?.()) {
        stop('interrupted');
        break;
      }
      syncLlmCost();
      if (capMicros > 0 && costMicros(state) >= capMicros) {
        stop('cost_cap');
        break;
      }
      // Crash between DB load and state save: the generation row tells us it is already done.
      const loaded = await deps.prisma.designGeneration.findFirst({ where: { runId: state.runId, rowKey: row.key }, select: { designId: true, design: { select: { slug: true } } } });
      if (loaded) {
        Object.assign(row, { status: 'done', designId: loaded.designId, slug: loaded.design.slug });
        continue;
      }
      const c = await ctx(row);
      const catKey = `${row.collection}/${row.category}`;
      if (!state.scenes[catKey]) {
        const cat = c.col.categories.find((x) => x.slug === row.category)!;
        const { scenes, dropped } = await expandScenes(deps.llm, deps.templates, deps.blocklist, { category: row.category, audience: c.col.audience, seeds: cat.scenes, target: deps.matrix.defaults.sceneTarget });
        state.scenes[catKey] = scenes;
        state.droppedScenes.push(...dropped.map((d) => ({ category: catKey, ...d })));
        syncLlmCost();
        deps.states.save(state);
      }
      row.attempts++;
      try {
        await processRow(deps, state, row, c, sizes, sizeBlocks);
        consecutiveFailures = 0;
      } catch (e) {
        if (e instanceof LlmError && e.code === 'cost_cap') {
          row.status = 'pending';
          row.attempts--;
          stop('cost_cap');
          break;
        }
        row.status = 'failed';
        row.reason = (e instanceof Error ? e.message : String(e)).slice(0, 300);
        log(`row ${row.key} failed: ${row.reason}`);
        if (++consecutiveFailures >= 5) {
          state.status = 'failed';
          state.stopReason = `5 rows failed in a row; last: ${row.reason}`;
          break;
        }
      } finally {
        syncLlmCost();
        deps.states.save(state);
        await deps.prisma.seedRun.update({ where: { id: state.runId }, data: { costCents: Math.ceil(costMicros(state) / 10_000) } }).catch(() => undefined);
      }
    }
    if (state.status === 'running') state.status = state.rows.some((r) => r.status === 'failed') ? 'failed' : 'completed';
  } catch (e) {
    // Infrastructure failure (database, storage): stop cleanly with progress saved.
    state.status = 'failed';
    state.stopReason = (e instanceof Error ? e.message : String(e)).slice(0, 300);
  }
  syncLlmCost();
  deps.states.save(state);
  await finish(deps, state);
  return state;
}

async function evaluate(deps: RunnerDeps, img: PipelineImage, hashes: Array<{ id: string; hash: string }>, sizes: SizeSpec[], requiredSizes: string[], minRegionMm: number, title: string): Promise<Evaluation> {
  const clean = await deps.imaging.clean(img.bytes.toString('base64'));
  if (!clean.passed) return { image: img, clean, passed: false, reasons: clean.reasons };
  const check = await deps.imaging.check(clean.cleanedB64, { phash: clean.phash, existingHashes: hashes });
  if (!check.passed) return { image: img, clean, check, passed: false, reasons: check.reasons };
  const trace = await deps.imaging.trace(clean.cleanedB64, { sizes, requiredSizes, minRegionMm, title });
  return { image: img, clean, check, trace, passed: trace.passed, reasons: trace.reasons };
}

async function processRow(
  deps: RunnerDeps,
  state: RunState,
  row: RowState,
  c: { col: MatrixCollection; collectionId: string; categoryId: string; hashes: Array<{ id: string; hash: string }> },
  sizes: SizeSpec[],
  sizeBlocks: SizeBlock[] = [],
): Promise<void> {
  const scenes = state.scenes[`${row.collection}/${row.category}`];
  const scene = scenes[row.sceneIndex % scenes.length];
  const kids = c.col.audience === 'kids';
  const minRegionMm = (kids ? deps.settings.get('MIN_REGION_KIDS_TENTHS_MM') : deps.settings.get('MIN_REGION_TENTHS_MM')) / 10;
  const dims = GENERATION_PX[row.combo.orientation];
  const requiredSizes = requiredSizeCodes(sizes, sizeBlocks, row.combo.detailLevel, c.col.audience);
  const seed = parseInt(createHash('sha256').update(`${state.runId}|${row.key}`).digest('hex').slice(0, 6), 16);
  row.candidates = [];
  const vars = {
    subject: kids ? 'a children\'s colouring scene' : PAIRING_PHRASE[row.combo.pairing],
    scene,
    audiencePhrase: kids ? AGE_PHRASE[row.combo.ageBand ?? 'age_6_8'] : 'Warm, wholesome, fully clothed adults.',
    detailPhrase: DETAIL_PHRASE[row.combo.detailLevel],
    orientationPhrase: `${row.combo.orientation === 'portrait' ? 'Portrait' : 'Landscape'} composition.`,
  };
  // EC-SEED-02: shaded or coloured output retries the row once with the stricter template.
  const attempts = [
    { ref: deps.matrix.defaults.template, strict: false },
    { ref: deps.matrix.defaults.strictTemplate, strict: true },
  ];
  let chosen: Evaluation | null = null;
  let used: { prompt: string; negative: string; ref: { id: string; version: number }; provider: string; model: string } | null = null;
  for (const a of attempts) {
    const t = deps.templates.get(a.ref.id, a.ref.version);
    const prompt = renderTemplate(t.template, vars) + (a.strict ? t.strictSuffix : '');
    // SEED-9: the final prompt is checked, not just its parts.
    const hit = deps.blocklist.check(prompt);
    if (hit) {
      row.status = 'skipped';
      row.reason = `blocklist:${hit.kind}:${hit.term}`;
      return;
    }
    const evals: Evaluation[] = [];
    try {
      const result = await deps.images.generate(
        { prompt, negativePrompt: t.negative, templateId: `${t.id}@${t.version}`, job: 'outline', count: state.options.candidatesPerRow, orientation: row.combo.orientation, ...dims, seed, idempotencyKey: `${state.runId}:${row.key}:${a.strict ? 's' : 'n'}` },
        {
          terms: c.col.requiredTerms,
          gate: async (img) => {
            const ev = await evaluate(deps, img, c.hashes, sizes, requiredSizes, minRegionMm, scene);
            evals.push(ev);
            row.candidates!.push({ provider: img.provider, model: img.model, passed: ev.passed, reasons: ev.reasons });
            return ev.passed ? null : ev.reasons.join(',');
          },
        },
      );
      addImageCost(state, result.costMicrosByProvider);
      const kept = evals.filter((e) => e.passed && result.images.includes(e.image));
      // Keep the best candidate of the row: highest render-back overlap (EC-SEED-05 keeps the best per scene).
      chosen = kept.sort((x, y) => score(y) - score(x))[0] ?? null;
      used = { prompt, negative: t.negative, ref: a.ref, provider: result.provider, model: result.model };
      break;
    } catch (e) {
      if (!(e instanceof ChainExhaustedError)) throw e;
      addImageCost(state, e.costMicrosByProvider);
      if (e.refused) {
        // EC-SEED-01: logged with the refusal and skipped; the run continues.
        row.status = 'skipped';
        row.reason = `refused:${e.attempts.map((x) => `${x.provider}:${x.outcome}`).join(',')}`;
        return;
      }
      const qualityOnly = e.attempts.length > 0 && e.attempts.every((x) => x.outcome === 'quality_reject');
      const shaded = evals.some((ev) => ev.reasons.includes('shaded') || ev.reasons.includes('coloured'));
      if (qualityOnly && shaded && !a.strict) continue;
      if (qualityOnly) {
        row.status = 'rejected';
        row.reason = `checks:${[...new Set(evals.flatMap((ev) => ev.reasons))].join(',')}`;
        return;
      }
      throw new Error(e.message);
    }
  }
  if (!chosen || !used || !chosen.trace || !chosen.check) {
    row.status = 'rejected';
    row.reason = 'checks:no_candidate_passed';
    return;
  }

  let meta;
  try {
    meta = await writeMetadata(deps.llm, deps.templates, deps.blocklist, { scene, category: row.category, audience: c.col.audience, detailLevel: row.combo.detailLevel, ageBand: row.combo.ageBand });
  } catch (e) {
    if (e instanceof BlockedError) {
      row.status = 'skipped';
      row.reason = `blocklist:metadata:${e.message}`;
      return;
    }
    throw e;
  }

  const offered = chosen.trace.sizes.filter((s) => s.offered).map((s) => s.code);
  const offeredSpecs = sizes.filter((s) => offered.includes(s.code));
  const masters = await deps.imaging.masters(chosen.trace.svg, offeredSpecs);
  const preview = await deps.imaging.preview(chosen.trace.svg);
  const palette = meta.metadata.colourGuide.palette.map((p) => p.hex);
  const coloured = await colouredExample(deps, state, row, c, chosen, palette, seed);

  const slug = designSlug(meta.metadata.title, state.runId, row.key);
  const design = await loadDesign(deps.prisma, deps.storage, {
    runId: state.runId,
    rowKey: row.key,
    slug,
    collectionId: c.collectionId,
    categoryId: c.categoryId,
    rating: c.col.rating,
    detailLevel: row.combo.detailLevel,
    ageBand: row.combo.ageBand,
    orientation: row.combo.orientation,
    pairing: row.combo.pairing,
    metadata: meta.metadata,
    scene,
    template: used.ref,
    prompt: used.prompt,
    negativePrompt: used.negative,
    provider: used.provider,
    modelVersion: used.model,
    seed: chosen.image.seed,
    llmModel: meta.model,
    llmOutput: { metadata: meta.raw, notes: meta.notes, coloured: coloured.source },
    checks: { clean: omit(chosen.clean, 'cleanedB64'), quality: chosen.check, vector: omit(chosen.trace, 'svg'), candidates: row.candidates },
    checksPassed: true,
    phash: chosen.clean.phash,
    svg: chosen.trace.svg,
    masters: masters.masters.map((m) => ({ code: m.code, svg: m.svg })),
    offeredSizeCodes: offered,
    previewPng: Buffer.from(preview.pngB64, 'base64'),
    colouredPng: Buffer.from(coloured.pngB64, 'base64'),
    sourceImage: { bytes: chosen.image.bytes, contentType: chosen.image.contentType },
    cleanedPng: Buffer.from(chosen.clean.cleanedB64, 'base64'),
    status: statusFor(state.options.publish, deps.nodeEnv),
    mediumCodes: mediumsFor(c.col.audience, row.combo.detailLevel),
  });
  c.hashes.push({ id: design.id, hash: chosen.clean.phash });
  Object.assign(row, { status: 'done', designId: design.id, slug: design.slug, reason: undefined });
}

/** PRD §18 step 7: model-coloured when a coloured-example provider is configured, else the worker's palette fill. Always watermarked. */
async function colouredExample(
  deps: RunnerDeps,
  state: RunState,
  row: RowState,
  c: { col: MatrixCollection },
  chosen: Evaluation,
  palette: string[],
  seed: number,
): Promise<{ pngB64: string; source: string }> {
  if (deps.images.configured('coloured', c.col.requiredTerms).length) {
    const t = deps.templates.get(deps.matrix.defaults.colouredTemplate.id, deps.matrix.defaults.colouredTemplate.version);
    try {
      const res = await deps.images.generate({
        prompt: renderTemplate(t.template, { palette: palette.join(', ') }),
        negativePrompt: t.negative,
        templateId: `${t.id}@${t.version}`,
        job: 'coloured',
        count: 1,
        orientation: row.combo.orientation,
        ...GENERATION_PX[row.combo.orientation],
        seed,
        idempotencyKey: `${state.runId}:${row.key}:coloured`,
        referenceImage: Buffer.from(chosen.clean.cleanedB64, 'base64'),
      }, { terms: c.col.requiredTerms });
      addImageCost(state, res.costMicrosByProvider);
      const out = await deps.imaging.coloured(chosen.trace!.svg, { palette, imageB64: res.images[0].bytes.toString('base64') });
      return { pngB64: out.pngB64, source: `${res.provider}:${res.model}` };
    } catch (e) {
      if (e instanceof ChainExhaustedError) addImageCost(state, e.costMicrosByProvider);
      else throw e;
    }
  }
  const out = await deps.imaging.coloured(chosen.trace!.svg, { palette });
  return { pngB64: out.pngB64, source: 'palette_fill' };
}

function score(e: Evaluation): number {
  return e.trace ? Math.min(e.trace.overlap.precision, e.trace.overlap.recall) : 0;
}

function addImageCost(state: RunState, byProvider: Record<string, number>): void {
  for (const [p, v] of Object.entries(byProvider)) state.cost.imageMicrosByProvider[p] = (state.cost.imageMicrosByProvider[p] ?? 0) + v;
}

function omit<T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> {
  const { [k]: _drop, ...rest } = o;
  return rest;
}

/** SEED-4 / SEED-5: run report and coverage report, to files and to seed_runs for the admin console. */
export async function finish(deps: RunnerDeps, state: RunState): Promise<{ report: RunReport; files: string[] }> {
  const report = buildRunReport(state);
  const coverage = await buildCoverage(deps.prisma, deps.matrix, { target: state.options.target, collections: state.options.collections, categories: state.options.categories }).catch(() => null);
  const files = [
    deps.states.writeFile(state.runId, 'report.json', JSON.stringify(report, null, 2)),
    deps.states.writeFile(state.runId, 'report.md', reportMarkdown(report, coverage)),
  ];
  if (coverage) files.push(deps.states.writeFile(state.runId, 'coverage.json', JSON.stringify(coverage, null, 2)));
  await deps.prisma.seedRun
    .update({
      where: { id: state.runId },
      data: {
        status: state.status,
        report: JSON.parse(JSON.stringify(report)),
        coverage: coverage ? JSON.parse(JSON.stringify(coverage)) : undefined,
        costCents: report.cost.totalCents,
        finishedAt: state.status === 'running' ? null : new Date(),
      },
    })
    .catch(() => undefined);
  return { report, files };
}
