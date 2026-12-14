import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import preset from '../tailwind-preset';
import { describe, expect, it } from 'vitest';
import { colorRoles, contrastRatio, scaleNames, scaleSteps, themeCssVars, themes, type ColorRole, type ScaleName, type ScaleStep } from './tokens';

// WCAG 2.1 AA: 4.5:1 for text, 3:1 for UI component boundaries, focus indicators and large text.
const TEXT_PAIRS: Array<[ColorRole, ColorRole]> = [
  ['ink', 'bg'],
  ['ink', 'surface'],
  ['ink', 'surface-2'],
  ['ink', 'surface-3'],
  ['ink', 'primary-soft'],
  ['ink', 'accent-soft'], // gold notices, highlight cards, Badge tone="gold"
  ['ink-muted', 'bg'],
  ['ink-muted', 'surface'],
  ['ink-muted', 'surface-2'],
  ['ink-muted', 'surface-3'],
  ['ink-muted', 'primary-soft'],
  ['primary', 'bg'],
  ['primary', 'surface'],
  ['primary', 'surface-2'],
  ['primary', 'primary-soft'], // links inside selected cards
  ['primary-ink', 'primary'],
  ['primary-ink', 'primary-hover'],
  ['primary-ink', 'danger'],
  ['accent-ink', 'accent'],
  ['success', 'surface-2'],
  ['success', 'surface'],
  ['warning', 'surface-2'],
  ['warning', 'surface'],
  ['danger', 'surface-2'],
  ['danger', 'surface'],
  ['info', 'surface-2'],
  ['bg', 'ink'], // toasts, selected chips, outline button hover
  ['surface', 'ink'],
  // Dusk bands (FeatureBand, footer, AnnouncementBar)
  ['on-dusk', 'dusk'],
  ['on-dusk', 'dusk-raised'],
  ['on-dusk-muted', 'dusk'],
  ['on-dusk-muted', 'dusk-raised'],
  ['gold-on-dusk', 'dusk'],
  ['gold-on-dusk', 'dusk-raised'],
  ['dusk', 'on-dusk'], // Button variant="inverse" (the CTA on dusk; rosewood on dusk is only 2.4:1)
];
const UI_PAIRS: Array<[ColorRole, ColorRole]> = [
  ['line-strong', 'surface'],
  ['line-strong', 'bg'], // StarRating empty star outline, QuantityStepper border
  ['line-strong', 'surface-2'],
  ['focus', 'bg'],
  ['focus', 'surface'],
  ['primary', 'surface'],
  ['warning', 'surface'], // StarRating filled star (graphic)
  ['warning', 'bg'],
  ['on-dusk-muted', 'dusk'], // outline-inverse button border
  ['accent', 'dusk'], // gold ornament on dusk
];

// Text taken from a tonal scale: only these pairs are allowed (brand-v2.md §2).
type S = [ScaleName, ScaleStep];
const SCALE_TEXT_PAIRS: Array<[S, S]> = [
  [['rose', '700'], ['rose', '50']],
  [['rose', '700'], ['rose', '100']],
  [['rose', '800'], ['rose', '200']],
  [['plum', '600'], ['plum', '50']],
  [['plum', '700'], ['plum', '100']],
  [['plum', '900'], ['plum', '200']],
  [['plum', '100'], ['plum', '800']],
  [['gold', '800'], ['gold', '50']],
  [['gold', '800'], ['gold', '100']],
  [['gold', '700'], ['sand', '50']],
  [['sage', '700'], ['sage', '50']],
  [['sage', '700'], ['sage', '100']],
  [['sage', '800'], ['sage', '200']],
  [['sand', '700'], ['sand', '50']],
  [['sand', '700'], ['sand', '200']],
  [['sand', '900'], ['sand', '300']],
];

describe.each(Object.values(themes))('theme $name', (theme) => {
  it.each(TEXT_PAIRS)('%s on %s meets 4.5:1', (fg, bg) => {
    expect(contrastRatio(theme.colors[fg], theme.colors[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(UI_PAIRS)('%s on %s meets 3:1', (fg, bg) => {
    expect(contrastRatio(theme.colors[fg], theme.colors[bg])).toBeGreaterThanOrEqual(3);
  });
  it.each(SCALE_TEXT_PAIRS)('scale %j on %j meets 4.5:1', ([fs, fstep], [bs, bstep]) => {
    expect(contrastRatio(theme.palette[fs][fstep], theme.palette[bs][bstep])).toBeGreaterThanOrEqual(4.5);
  });
  it('defines every colour role and scale step', () => {
    for (const role of colorRoles) expect(theme.colors[role]).toMatch(/^#[0-9A-F]{6}$/i);
    for (const s of scaleNames) for (const step of scaleSteps) expect(theme.palette[s][step]).toMatch(/^#[0-9A-F]{6}$/i);
  });
});

describe('theme.css', () => {
  const css = readFileSync(join(__dirname, 'theme.css'), 'utf8');
  it.each(Object.values(themes))('matches tokens.ts for $name (run `npm run build:tokens` if this fails)', (theme) => {
    const start = css.indexOf(`[data-theme="${theme.name}"]`);
    expect(start).toBeGreaterThanOrEqual(0);
    const block = css.slice(start, css.indexOf('}', start));
    for (const [k, v] of Object.entries(themeCssVars(theme))) expect(block).toContain(`${k}: ${v};`);
  });
});

describe('tailwind-preset.cjs', () => {
  it('matches tailwind-preset.ts (run `npm run build:tokens` if this fails)', () => {
    const cjs = createRequire(join(__dirname, 'x.js'))('../tailwind-preset.cjs');
    expect(cjs).toEqual(JSON.parse(JSON.stringify(preset)));
  });
});
