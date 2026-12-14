import { MockLlmClient } from '../../apps/api/src/llm/mock-llm-client';
import { Blocklist } from '../src/blocklist';
import { parseArgs } from '../src/cli';
import { BlockedError, expandScenes, writeMetadata } from '../src/llm-steps';
import { combosFor, loadMatrix, planCategory, spread } from '../src/matrix';
import { requiredSizeCodes, RunRefusedError, statusFor } from '../src/runner';
import { renderTemplate, TemplateStore } from '../src/templates';

/** SEED-1, SEED-3, SEED-6, SEED-9: the pure parts of the seeding pipeline. */
describe('required print sizes (SIZE-1)', () => {
  const sizes = ['5x7', '8x10', '11x14', '16x20'].map((code) => ({ code, widthIn: 1, heightIn: 1, linePt: 1.5 }));
  const blocks = [
    { sizeCode: '5x7', detailLevel: 'intricate', audience: null },
    { sizeCode: '16x20', detailLevel: null, audience: 'kids' },
  ];
  it('SIZE-1 every active size is required unless a rule blocks it for the detail level or audience', () => {
    expect(requiredSizeCodes(sizes, blocks, 'simple', 'couples')).toEqual(['5x7', '8x10', '11x14', '16x20']);
    expect(requiredSizeCodes(sizes, blocks, 'intricate', 'couples')).toEqual(['8x10', '11x14', '16x20']);
    expect(requiredSizeCodes(sizes, blocks, 'medium', 'kids')).toEqual(['5x7', '8x10', '11x14']);
    expect(requiredSizeCodes(sizes, [], 'intricate', 'kids')).toHaveLength(4);
  });
});

describe('brief matrix and planning (SEED-1, SEED-3)', () => {
  const matrix = loadMatrix();

  it('SEED-1 matrix covers the launch target: Couples 11 x 150 (incl. paint-night-scenery), Kids 9 x 100 (2,550 designs)', () => {
    const couples = matrix.collections.find((c) => c.slug === 'couples')!;
    const kids = matrix.collections.find((c) => c.slug === 'kids')!;
    expect(couples.categories).toHaveLength(11);
    expect(kids.categories).toHaveLength(9);
    const total = matrix.collections.reduce((n, c) => n + c.categories.reduce((m, cat) => m + (cat.target ?? c.targetPerCategory), 0), 0);
    expect(total).toBe(2550);
    // Intimate is out of the MVP: no adult collection or rating in the brief.
    expect(matrix.collections.every((c) => ['general', 'kids'].includes(c.rating))).toBe(true);
    expect(kids.requiredTerms.kidsContent).toBe(true);
  });

  it('SEED-3 plans at least 50% over-generation, spread across every filter combination', () => {
    const kids = matrix.collections.find((c) => c.slug === 'kids')!;
    const { plan, rows } = planCategory('run-a', kids, 'animals', { target: 100, overGenerate: 0.5, existingByCombo: {} });
    expect(plan.gap).toBe(100);
    expect(rows.length).toBe(150);
    expect(plan.rows).toBe(150);
    const combos = combosFor(kids);
    // Every combo (detail x age band x orientation) gets rows, so every filter returns results.
    for (const c of combos) expect(rows.some((r) => r.combo.detailLevel === c.detailLevel && r.combo.ageBand === c.ageBand && r.combo.orientation === c.orientation)).toBe(true);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(() => loadMatrix().defaults.overGenerate >= 0.5).not.toThrow();
  });

  it('EC-SEED-03 a rerun plans only what is missing per combination', () => {
    const couples = matrix.collections.find((c) => c.slug === 'couples')!;
    const combos = combosFor(couples);
    const targets = spread(30, combos.length);
    const key = (i: number) => `${combos[i].pairing}/${combos[i].detailLevel}/${combos[i].orientation}/-`;
    const existingByCombo = { [key(0)]: targets[0], [key(1)]: targets[1] + 5 };
    const { plan, rows } = planCategory('run-b', couples, 'at-the-beach', { target: 30, overGenerate: 0.5, existingByCombo });
    expect(plan.gap).toBe(30 - targets[0] - targets[1]);
    expect(rows.some((r) => r.key.includes(key(0)) || r.key.includes(key(1)))).toBe(false);
    const full = Object.fromEntries(combos.map((_, i) => [key(i), targets[i]]));
    expect(planCategory('run-c', couples, 'at-the-beach', { target: 30, overGenerate: 0.5, existingByCombo: full }).rows).toHaveLength(0);
  });

  it('SEED-1 every template referenced by the matrix exists, with id + version (ADM-2)', () => {
    const t = new TemplateStore();
    for (const ref of [matrix.defaults.template, matrix.defaults.strictTemplate, matrix.defaults.colouredTemplate]) expect(t.get(ref.id, ref.version).version).toBe(ref.version);
    expect(t.get('scene-expansion', 1).job).toBe('text');
    expect(() => renderTemplate('Hello {{who}}', {})).toThrow(/who/);
    expect(t.get('lineart', 2).strictSuffix).toContain('STRICT:');
  });
});

describe('blocklist (SEED-9)', () => {
  const b = new Blocklist();
  it.each([
    ['a couple in the style of Van Gogh', 'pattern'],
    ["Van Gogh's starry night with two lovers", 'artist'],
    ['kids meeting Pokémon in a park', 'brand'],
    ['spider-man on a rooftop', 'character'],
    ['Spiderman on a rooftop', 'character'],
    ['TAYLOR SWIFT at a concert', 'person'],
  ])('SEED-9 blocks %s', (text, kind) => {
    expect(b.check(text)?.kind).toBe(kind);
  });
  it('SEED-9 does not block ordinary words that contain a blocked term', () => {
    expect(b.check('a hummingbird visiting a marionette theatre')).toBeNull();
    expect(b.check('building a sandcastle together')).toBeNull();
    expect(b.check('a mario-free day at the beach')).not.toBeNull();
  });

  it('SEED-9 drops blocklisted LLM scenes and records why', async () => {
    const llm = new MockLlmClient({ handlers: { scene_expansion: () => JSON.stringify({ scenes: ['a picnic like Disney princesses', 'a picnic by a lake', 'a picnic by a lake'] }) } });
    const { scenes, dropped } = await expandScenes(llm, new TemplateStore(), b, { category: 'love-stories', audience: 'couples', seeds: ['slow dancing in the kitchen', 'a date in the style of monet'], target: 5 });
    expect(scenes).toEqual(['slow dancing in the kitchen', 'a picnic by a lake']);
    expect(dropped.map((d) => d.reason)).toEqual(['blocklist:pattern:in the style of', 'blocklist:brand:disney']);
  });

  it('SEED-9 a blocked word in the LLM title or tags fails the metadata step', async () => {
    const llm = new MockLlmClient({
      handlers: {
        design_metadata: () => JSON.stringify({ title: 'Mickey at the beach', description: 'A happy beach day.', tags: ['beach'], detailLevel: 'simple', ageBand: 'age_3_5', colourGuide: { palette: [{ name: 'Sky', hex: '#9cc5e0' }, { name: 'Sand', hex: '#f6ead2' }] } }),
      },
    });
    await expect(writeMetadata(llm, new TemplateStore(), b, { scene: 'a beach day', category: 'animals', audience: 'kids', detailLevel: 'simple', ageBand: 'age_3_5' })).rejects.toBeInstanceOf(BlockedError);
  });

  it('SEED-1 metadata keeps the brief detail level and age band and notes an LLM disagreement', async () => {
    const llm = new MockLlmClient({
      handlers: {
        design_metadata: () => JSON.stringify({ title: 'Lion Cub Nap', description: 'A lion cub naps in the grass.', tags: ['Lion', 'lion', 'grass'], detailLevel: 'intricate', ageBand: 'age_9_12', colourGuide: { palette: [{ name: 'Gold', hex: '#f4d06f' }, { name: 'Green', hex: '#a8c3a0' }] } }),
      },
    });
    const r = await writeMetadata(llm, new TemplateStore(), b, { scene: 'a lion cub napping', category: 'animals', audience: 'kids', detailLevel: 'simple', ageBand: 'age_3_5' });
    expect(r.metadata).toMatchObject({ detailLevel: 'simple', ageBand: 'age_3_5', tags: ['lion', 'grass'] });
    expect(r.notes).toHaveLength(2);
  });
});

describe('publish modes (SEED-6, MOD-1)', () => {
  it('SEED-6 dev and staging publish seeded designs at once; review mode loads them in review', () => {
    expect(statusFor('auto', 'development')).toBe('published');
    expect(statusFor('publish', 'test')).toBe('published');
    expect(statusFor('review', 'development')).toBe('in_review');
  });
  it('SEED-6 MOD-1 production loads designs as in_review only and refuses --publish', () => {
    expect(statusFor('auto', 'production')).toBe('in_review');
    expect(statusFor('review', 'production')).toBe('in_review');
    expect(() => statusFor('publish', 'production')).toThrow(RunRefusedError);
  });
});

describe('cli', () => {
  it('SEED-1 parses commands, flags and positionals', () => {
    expect(parseArgs(['run', '--collection', 'couples,kids', '--target=10', '--dry'])).toEqual({ cmd: 'run', positional: [], flags: { collection: 'couples,kids', target: '10', dry: 'true' } });
    expect(parseArgs(['resume', 'abc'])).toMatchObject({ cmd: 'resume', positional: ['abc'] });
  });
});
