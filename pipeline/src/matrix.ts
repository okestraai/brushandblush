import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { AgeBand, DetailLevel, Orientation, Pairing } from '@bb/contracts';

/** SEED-1 / PRD §18 step 1: the brief matrix data file. */
const TemplateRef = z.object({ id: z.string(), version: z.number().int().min(1) });
const Category = z.object({ slug: z.string(), scenes: z.array(z.string().min(3)).min(1), target: z.number().int().min(0).optional() });
const Collection = z.object({
  slug: z.string(),
  audience: z.enum(['couples', 'kids']),
  rating: z.enum(['general', 'kids']),
  targetPerCategory: z.number().int().min(0),
  pairings: z.array(Pairing).min(1),
  detailLevels: z.array(DetailLevel).min(1),
  ageBands: z.array(AgeBand).optional(),
  orientations: z.array(Orientation).min(1),
  requiredTerms: z.object({ commercialUse: z.boolean().optional(), kidsContent: z.boolean().optional() }).default({}),
  categories: z.array(Category).min(1),
});
export const BriefMatrix = z.object({
  version: z.number(),
  description: z.string().optional(),
  defaults: z.object({
    // SEED-3: never less than 50% over-generation.
    overGenerate: z.number().min(0.5).max(3),
    candidatesPerRow: z.number().int().min(1).max(4),
    sceneTarget: z.number().int().min(1).max(60),
    template: TemplateRef,
    strictTemplate: TemplateRef,
    colouredTemplate: TemplateRef,
  }),
  collections: z.array(Collection).min(1),
});
export type BriefMatrix = z.infer<typeof BriefMatrix>;
export type MatrixCollection = z.infer<typeof Collection>;

export const MATRIX_FILE = join(__dirname, '..', 'briefs', 'matrix.json');

export function loadMatrix(file = MATRIX_FILE): BriefMatrix {
  const m = BriefMatrix.parse(JSON.parse(readFileSync(file, 'utf8')));
  for (const c of m.collections) {
    if (c.audience === 'kids' && !c.ageBands?.length) throw new Error(`matrix: kids collection ${c.slug} needs ageBands`);
    if (c.audience === 'couples' && c.pairings.includes('not_applicable')) throw new Error(`matrix: couples collection ${c.slug} must list real pairings`);
    if (c.orientations.includes('square')) throw new Error('matrix: no square designs until the owner picks a square size (DECISIONS)');
  }
  return m;
}

/** One filter cell: every combination must reach its share of the target so every filter returns results. */
export interface Combo {
  pairing: Pairing;
  detailLevel: DetailLevel;
  orientation: Orientation;
  ageBand: AgeBand | null;
}
export const comboKey = (c: Combo): string => `${c.pairing}/${c.detailLevel}/${c.orientation}/${c.ageBand ?? '-'}`;

export function combosFor(col: MatrixCollection): Combo[] {
  const out: Combo[] = [];
  for (const pairing of col.pairings)
    for (const detailLevel of col.detailLevels)
      for (const orientation of col.orientations)
        for (const ageBand of col.audience === 'kids' ? (col.ageBands ?? []) : [null]) out.push({ pairing, detailLevel, orientation, ageBand });
  return out;
}

/** Spread `total` evenly over `n` cells; earlier cells take the remainder. */
export function spread(total: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));
}

export interface PlannedRow {
  key: string;
  collection: string;
  category: string;
  combo: Combo;
  /** Index into the category's (expanded) scene list. */
  sceneIndex: number;
}

export interface CategoryPlan {
  collection: string;
  category: string;
  target: number;
  existing: number;
  gap: number;
  rows: number;
  comboTargets: Record<string, number>;
}

/**
 * Gap-based plan (EC-SEED-03: reruns fill only what is missing). Per category: each combo's target share minus
 * the designs it already has (not retired) is its gap; the category gets ceil(gap x (1 + overGenerate)) rows,
 * spread over the combos in proportion to their gaps. Row keys are stable within a run (resume).
 */
export function planCategory(
  runId: string,
  col: MatrixCollection,
  categorySlug: string,
  opts: { target: number; overGenerate: number; existingByCombo: Record<string, number> },
): { plan: CategoryPlan; rows: PlannedRow[] } {
  const combos = combosFor(col);
  const targets = spread(opts.target, combos.length);
  const comboTargets: Record<string, number> = {};
  const gaps = combos.map((c, i) => {
    comboTargets[comboKey(c)] = targets[i];
    return Math.max(0, targets[i] - (opts.existingByCombo[comboKey(c)] ?? 0));
  });
  const gap = gaps.reduce((a, b) => a + b, 0);
  const existing = combos.reduce((n, c) => n + Math.min(opts.existingByCombo[comboKey(c)] ?? 0, comboTargets[comboKey(c)]), 0);
  const totalRows = gap === 0 ? 0 : Math.ceil(gap * (1 + opts.overGenerate));
  // Largest-remainder apportionment of rows to combos by gap.
  const exact = gaps.map((g) => (gap ? (g * totalRows) / gap : 0));
  const rowsPer = exact.map(Math.floor);
  let left = totalRows - rowsPer.reduce((a, b) => a + b, 0);
  exact
    .map((e, i) => ({ i, frac: e - Math.floor(e) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i)
    .forEach(({ i }) => {
      if (left > 0 && gaps[i] > 0) {
        rowsPer[i]++;
        left--;
      }
    });
  const rows: PlannedRow[] = [];
  let sceneCursor = parseInt(createHash('sha256').update(`${runId}:${categorySlug}`).digest('hex').slice(0, 6), 16);
  combos.forEach((combo, i) => {
    for (let k = 0; k < rowsPer[i]; k++) {
      rows.push({ key: `${col.slug}/${categorySlug}/${comboKey(combo)}/${k}`, collection: col.slug, category: categorySlug, combo, sceneIndex: sceneCursor++ });
    }
  });
  return { plan: { collection: col.slug, category: categorySlug, target: opts.target, existing, gap, rows: totalRows, comboTargets }, rows };
}
