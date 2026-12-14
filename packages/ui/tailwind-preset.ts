/**
 * Tailwind 3 preset for @bb/ui. Usage in an app's tailwind.config.ts:
 *
 *   import bbPreset from '@bb/ui/tailwind-preset';
 *   export default {
 *     presets: [bbPreset],
 *     content: ['./index.html', './src/**\/*.{ts,tsx}', '../../packages/ui/src/**\/*.{ts,tsx}'],
 *   } satisfies Config;
 *
 * and import '@bb/ui/theme.css' once (sets the CSS variables). Colours read CSS variables, so
 * `<html data-theme="kids">` re-skins everything with no rebuild.
 *
 * Must stay JSON-serialisable (no plugin functions): build-tokens.mjs writes a CJS copy with JSON.stringify.
 */
import type { Config } from 'tailwindcss';
import {
  backgrounds,
  breakpoints,
  colorRoles,
  maxWidths,
  motion,
  scaleNames,
  scaleSteps,
  shadows,
  spacing,
  tapTarget,
  typeScale,
  zIndex,
  type TypeStep,
} from './src/tokens.ts';

const roleColors = Object.fromEntries(colorRoles.map((role) => [role, `rgb(var(--bb-color-${role}) / <alpha-value>)`]));
const scaleColors = Object.fromEntries(
  scaleNames.map((scale) => [
    scale,
    Object.fromEntries(scaleSteps.map((step) => [step, `rgb(var(--bb-${scale}-${step}) / <alpha-value>)`])),
  ]),
);

type FontSizeValue = [string, { lineHeight: string; letterSpacing?: string; fontWeight?: string }];
const fontSize = Object.fromEntries(
  Object.entries(typeScale as Record<string, TypeStep>).map(([k, v]) => {
    const opts: FontSizeValue[1] = { lineHeight: v.lineHeight };
    if (v.letterSpacing) opts.letterSpacing = v.letterSpacing;
    if (v.fontWeight) opts.fontWeight = v.fontWeight;
    return [k, [v.size, opts] as FontSizeValue];
  }),
) as Record<string, FontSizeValue>;


const preset = {
  content: [],
  theme: {
    screens: breakpoints,
    extend: {
      colors: { ...roleColors, ...scaleColors },
      ringColor: { DEFAULT: 'rgb(var(--bb-color-focus) / <alpha-value>)' },
      fontFamily: {
        display: ['var(--bb-font-display)'],
        body: ['var(--bb-font-body)'],
        sans: ['var(--bb-font-body)'],
      },
      fontSize,
      spacing,
      maxWidth: maxWidths,
      borderRadius: {
        card: 'var(--bb-radius-card)',
        control: 'var(--bb-radius-control)',
        chip: 'var(--bb-radius-chip)',
        sheet: 'var(--bb-radius-sheet)',
        image: 'var(--bb-radius-image)',
        field: 'var(--bb-radius-field)',
        tag: 'var(--bb-radius-tag)',
      },
      boxShadow: shadows,
      backgroundImage: backgrounds,
      minHeight: { tap: tapTarget },
      minWidth: { tap: tapTarget },
      height: { tap: tapTarget },
      width: { tap: tapTarget },
      zIndex,
      transitionDuration: motion.duration,
      transitionTimingFunction: motion.easing,
      aspectRatio: { portrait: '4 / 5', landscape: '5 / 4', print: '3 / 4', wide: '16 / 9', hero: '4 / 5', cinema: '21 / 9' },
      keyframes: {
        'sheet-up': { from: { transform: 'translateY(100%)' }, to: { transform: 'translateY(0)' } },
        'sheet-down': { from: { transform: 'translateY(0)' }, to: { transform: 'translateY(100%)' } },
        'sheet-left': { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(0)' } },
        'sheet-left-out': { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(-100%)' } },
        'sheet-right': { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
        'sheet-right-out': { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(100%)' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'fade-out': { from: { opacity: '1' }, to: { opacity: '0' } },
        'fade-up': { from: { opacity: '0', transform: 'translateY(12px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        'scale-in': { from: { opacity: '0', transform: 'scale(0.97)' }, to: { opacity: '1', transform: 'scale(1)' } },
        'scale-out': { from: { opacity: '1', transform: 'scale(1)' }, to: { opacity: '0', transform: 'scale(0.97)' } },
        'toast-in': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: { from: { backgroundPosition: '200% 0' }, to: { backgroundPosition: '-200% 0' } },
        'accordion-down': { from: { height: '0' }, to: { height: 'var(--radix-accordion-content-height)' } },
        'accordion-up': { from: { height: 'var(--radix-accordion-content-height)' }, to: { height: '0' } },
      },
      animation: {
        'sheet-up': `sheet-up ${motion.duration.slow} ${motion.easing.emphasized}`,
        'sheet-down': `sheet-down ${motion.duration.base} ${motion.easing.in}`,
        'sheet-left': `sheet-left ${motion.duration.slow} ${motion.easing.emphasized}`,
        'sheet-left-out': `sheet-left-out ${motion.duration.base} ${motion.easing.in}`,
        'sheet-right': `sheet-right ${motion.duration.slow} ${motion.easing.emphasized}`,
        'sheet-right-out': `sheet-right-out ${motion.duration.base} ${motion.easing.in}`,
        'fade-in': `fade-in ${motion.duration.base} ${motion.easing.out}`,
        'fade-out': `fade-out ${motion.duration.fast} ${motion.easing.in}`,
        'fade-up': `fade-up ${motion.duration.slower} ${motion.easing.emphasized} both`,
        'scale-in': `scale-in ${motion.duration.base} ${motion.easing.emphasized}`,
        'scale-out': `scale-out ${motion.duration.fast} ${motion.easing.in}`,
        'toast-in': `toast-in ${motion.duration.base} ${motion.easing.out}`,
        shimmer: 'shimmer 1.8s linear infinite',
        'accordion-down': `accordion-down ${motion.duration.slow} ${motion.easing.emphasized}`,
        'accordion-up': `accordion-up ${motion.duration.base} ${motion.easing.inOut}`,
      },
    },
  },
} satisfies Config;

export default preset;
