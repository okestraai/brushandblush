import type { PrismaClient } from '@prisma/client';
import { combosFor, comboKey, spread, type BriefMatrix } from './matrix';
import { costMicros, type RunState } from './state';

const cents = (micros: number) => Math.ceil(micros / 10_000);
const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

export interface CategoryReport {
  collection: string;
  category: string;
  rowsPlanned: number;
  candidatesGenerated: number;
  candidatesPassed: number;
  loaded: number;
  rejectedByReason: Record<string, number>;
  skipped: number;
  failed: number;
  pending: number;
}

export interface RunReport {
  runId: string;
  status: RunState['status'];
  stopReason?: string;
  scope: string;
  categories: CategoryReport[];
  totals: Omit<CategoryReport, 'collection' | 'category'>;
  cost: { llmCents: number; imageCentsByProvider: Record<string, number>; totalCents: number; capCents: number };
  remainingRows: number;
  droppedScenes: number;
  excludedProviders: RunState['excludedProviders'];
}

/** SEED-4: counts generated, passed, rejected by reason, and cost, per category. */
export function buildRunReport(state: RunState): RunReport {
  const byCat = new Map<string, CategoryReport>();
  for (const p of state.plans) {
    byCat.set(`${p.collection}/${p.category}`, { collection: p.collection, category: p.category, rowsPlanned: p.rows, candidatesGenerated: 0, candidatesPassed: 0, loaded: 0, rejectedByReason: {}, skipped: 0, failed: 0, pending: 0 });
  }
  for (const r of state.rows) {
    const c = byCat.get(`${r.collection}/${r.category}`)!;
    for (const cand of r.candidates ?? []) {
      c.candidatesGenerated++;
      if (cand.passed) c.candidatesPassed++;
      for (const reason of cand.reasons) c.rejectedByReason[reason] = (c.rejectedByReason[reason] ?? 0) + 1;
    }
    if (r.status === 'done') c.loaded++;
    else if (r.status === 'skipped') {
      c.skipped++;
      const k = (r.reason ?? 'skipped').split(':')[0];
      c.rejectedByReason[k] = (c.rejectedByReason[k] ?? 0) + 1;
    } else if (r.status === 'failed') c.failed++;
    else if (r.status === 'pending') c.pending++;
  }
  const categories = [...byCat.values()];
  const totals = categories.reduce(
    (t, c) => {
      t.rowsPlanned += c.rowsPlanned;
      t.candidatesGenerated += c.candidatesGenerated;
      t.candidatesPassed += c.candidatesPassed;
      t.loaded += c.loaded;
      t.skipped += c.skipped;
      t.failed += c.failed;
      t.pending += c.pending;
      for (const [k, v] of Object.entries(c.rejectedByReason)) t.rejectedByReason[k] = (t.rejectedByReason[k] ?? 0) + v;
      return t;
    },
    { rowsPlanned: 0, candidatesGenerated: 0, candidatesPassed: 0, loaded: 0, rejectedByReason: {} as Record<string, number>, skipped: 0, failed: 0, pending: 0 },
  );
  const imageCentsByProvider = Object.fromEntries(Object.entries(state.cost.imageMicrosByProvider).map(([k, v]) => [k, cents(v)]));
  return {
    runId: state.runId,
    status: state.status,
    stopReason: state.stopReason,
    scope: state.scope,
    categories,
    totals,
    cost: { llmCents: cents(state.cost.llmMicros), imageCentsByProvider, totalCents: cents(costMicros(state)), capCents: state.options.costCapCents },
    remainingRows: state.rows.filter((r) => r.status === 'pending' || r.status === 'failed').length,
    droppedScenes: state.droppedScenes.length,
    excludedProviders: state.excludedProviders,
  };
}

export interface CoverageCell {
  key: string;
  target: number;
  have: number;
}
export interface CoverageCategory {
  collection: string;
  category: string;
  target: number;
  have: number;
  byPairing: Record<string, number>;
  byDetail: Record<string, number>;
  byOrientation: Record<string, number>;
  byAgeBand: Record<string, number>;
  bySize: Record<string, number>;
  gaps: CoverageCell[];
}
export interface CoverageReport {
  generatedAt: string;
  storefront: 'main';
  categories: CoverageCategory[];
  totalTarget: number;
  totalHave: number;
  categoriesShort: number;
}

/**
 * SEED-5: designs per category, pairing, detail level, orientation (and age band for kids) and size, against the
 * matrix targets; every filter cell below its share is listed as a gap (EC-SEED-03, EC-GEN-08). Counts designs
 * that are in review, approved or published (retired ones do not count).
 */
export async function buildCoverage(prisma: PrismaClient, matrix: BriefMatrix, opts: { target?: number | null; collections?: string[]; categories?: string[] | null } = {}): Promise<CoverageReport> {
  const out: CoverageCategory[] = [];
  const sizes = await prisma.sizeOption.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
  for (const col of matrix.collections) {
    if (opts.collections?.length && !opts.collections.includes(col.slug)) continue;
    const collection = await prisma.collection.findUnique({ where: { storefront_slug: { storefront: 'main', slug: col.slug } } });
    if (!collection) continue;
    const combos = combosFor(col);
    for (const cat of col.categories) {
      if (opts.categories?.length && !opts.categories.includes(cat.slug)) continue;
      const category = await prisma.category.findFirst({ where: { collectionId: collection.id, slug: cat.slug } });
      if (!category) continue;
      const target = opts.target ?? cat.target ?? col.targetPerCategory;
      const designs = await prisma.design.findMany({
        where: { categoryId: category.id, isCustom: false, status: { in: ['in_review', 'approved', 'published'] } },
        select: { pairing: true, detailLevel: true, orientation: true, ageBand: true, sizes: { select: { size: { select: { code: true } } } } },
      });
      const inc = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);
      const c: CoverageCategory = { collection: col.slug, category: cat.slug, target, have: designs.length, byPairing: {}, byDetail: {}, byOrientation: {}, byAgeBand: {}, bySize: Object.fromEntries(sizes.map((s) => [s.code, 0])), gaps: [] };
      const byCombo: Record<string, number> = {};
      for (const d of designs) {
        inc(c.byPairing, d.pairing);
        inc(c.byDetail, d.detailLevel);
        inc(c.byOrientation, d.orientation);
        if (d.ageBand) inc(c.byAgeBand, d.ageBand);
        for (const s of d.sizes) inc(c.bySize, s.size.code);
        inc(byCombo, comboKey({ pairing: d.pairing, detailLevel: d.detailLevel, orientation: d.orientation, ageBand: d.ageBand }));
      }
      const targets = spread(target, combos.length);
      combos.forEach((combo, i) => {
        const key = comboKey(combo);
        if ((byCombo[key] ?? 0) < targets[i]) c.gaps.push({ key, target: targets[i], have: byCombo[key] ?? 0 });
      });
      // A size every design should offer but few do is a gap too (EC-GEN-03: sizes that fail are not offered).
      for (const s of sizes) if (designs.length && c.bySize[s.code] < Math.ceil(designs.length * 0.5)) c.gaps.push({ key: `size:${s.code}`, target: designs.length, have: c.bySize[s.code] });
      out.push(c);
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    storefront: 'main',
    categories: out,
    totalTarget: out.reduce((n, c) => n + c.target, 0),
    totalHave: out.reduce((n, c) => n + Math.min(c.have, c.target), 0),
    categoriesShort: out.filter((c) => c.gaps.some((g) => !g.key.startsWith('size:'))).length,
  };
}

export function reportMarkdown(r: RunReport, cov: CoverageReport | null): string {
  const lines = [
    `# Seeding run ${r.runId}`,
    '',
    `Status: **${r.status}**${r.stopReason ? ` (${r.stopReason})` : ''} · scope ${r.scope}`,
    `Cost: ${usd(r.cost.totalCents * 10_000)} of cap ${usd(r.cost.capCents * 10_000)} (LLM ${usd(r.cost.llmCents * 10_000)}; ${Object.entries(r.cost.imageCentsByProvider).map(([p, c]) => `${p} ${usd(c * 10_000)}`).join(', ') || 'no image cost'})`,
    `Remaining rows: ${r.remainingRows}`,
    '',
    '## Per category (SEED-4)',
    '',
    '| Category | Rows | Generated | Passed | Loaded | Skipped | Failed | Pending | Rejected by reason |',
    '|---|---|---|---|---|---|---|---|---|',
    ...r.categories.map((c) => `| ${c.collection}/${c.category} | ${c.rowsPlanned} | ${c.candidatesGenerated} | ${c.candidatesPassed} | ${c.loaded} | ${c.skipped} | ${c.failed} | ${c.pending} | ${Object.entries(c.rejectedByReason).map(([k, v]) => `${k} ${v}`).join(', ') || '-'} |`),
    `| **Total** | ${r.totals.rowsPlanned} | ${r.totals.candidatesGenerated} | ${r.totals.candidatesPassed} | ${r.totals.loaded} | ${r.totals.skipped} | ${r.totals.failed} | ${r.totals.pending} | ${Object.entries(r.totals.rejectedByReason).map(([k, v]) => `${k} ${v}`).join(', ') || '-'} |`,
  ];
  if (r.excludedProviders.length) lines.push('', '## Providers not used (terms check, EC-SEED-06)', '', ...r.excludedProviders.map((e) => `- ${e.collection}: ${e.provider} (${e.reason})`));
  if (cov) lines.push('', coverageMarkdown(cov));
  return lines.join('\n') + '\n';
}

export function coverageMarkdown(cov: CoverageReport): string {
  const lines: string[] = ['## Coverage (SEED-5)', '', '| Category | Have / target | Pairing | Detail | Orientation | Size | Gaps |', '|---|---|---|---|---|---|---|'];
  const fmt = (m: Record<string, number>) => Object.entries(m).map(([k, v]) => `${k} ${v}`).join(', ') || '-';
  for (const c of cov.categories) {
    const gaps = c.gaps.length ? `**${c.gaps.length}**: ${c.gaps.slice(0, 6).map((g) => `${g.key} ${g.have}/${g.target}`).join('; ')}${c.gaps.length > 6 ? '…' : ''}` : 'none';
    lines.push(`| ${c.collection}/${c.category} | ${c.have} / ${c.target} | ${fmt(c.byPairing)} | ${fmt(c.byDetail)} | ${fmt(c.byOrientation)} | ${fmt(c.bySize)} | ${gaps} |`);
  }
  lines.push('', `Total: ${cov.totalHave} of ${cov.totalTarget} designs; ${cov.categoriesShort} categories have gaps.`);
  return lines.join('\n');
}
