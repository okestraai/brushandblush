import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import preset from '../tailwind-preset';
import { describe, expect, it } from 'vitest';
import { colorRoles, contrastRatio, themeCssVars, themes, type ColorRole } from './tokens';

// WCAG 2.1 AA: 4.5:1 for text, 3:1 for UI component boundaries and focus indicators.
const TEXT_PAIRS: Array<[ColorRole, ColorRole]> = [
  ['ink', 'bg'],
  ['ink', 'surface'],
  ['ink', 'surface-2'],
  ['ink', 'primary-soft'],
  ['ink-muted', 'bg'],
  ['ink-muted', 'surface'],
  ['ink-muted', 'surface-2'],
  ['primary', 'bg'],
  ['primary', 'surface'],
  ['primary', 'surface-2'],
  ['primary-ink', 'primary'],
  ['primary-ink', 'primary-hover'],
  ['primary-ink', 'danger'],
  ['accent-ink', 'accent'],
  ['success', 'surface-2'],
  ['warning', 'surface-2'],
  ['danger', 'surface-2'],
  ['danger', 'surface'],
  ['info', 'surface-2'],
  ['bg', 'ink'], // toasts
];
const UI_PAIRS: Array<[ColorRole, ColorRole]> = [
  ['line-strong', 'surface'],
  ['focus', 'bg'],
  ['focus', 'surface'],
  ['primary', 'surface'],
  ['warning', 'surface'], // StarRating filled star (graphic)
  ['warning', 'bg'],
  ['line-strong', 'bg'], // StarRating empty star outline, QuantityStepper border
];

describe.each(Object.values(themes))('theme $name', (theme) => {
  it.each(TEXT_PAIRS)('%s on %s meets 4.5:1', (fg, bg) => {
    expect(contrastRatio(theme.colors[fg], theme.colors[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(UI_PAIRS)('%s on %s meets 3:1', (fg, bg) => {
    expect(contrastRatio(theme.colors[fg], theme.colors[bg])).toBeGreaterThanOrEqual(3);
  });
  it('defines every colour role', () => {
    for (const role of colorRoles) expect(theme.colors[role]).toMatch(/^#[0-9A-F]{6}$/i);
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
