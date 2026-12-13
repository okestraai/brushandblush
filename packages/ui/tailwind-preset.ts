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
 * `<html data-theme="bright">` re-skins everything with no rebuild.
 */
import type { Config } from 'tailwindcss';
import { breakpoints, colorRoles, motion, shadows, tapTarget, typeScale, zIndex } from './src/tokens.ts';

const colors = Object.fromEntries(
  colorRoles.map((role) => [role, `rgb(var(--bb-color-${role}) / <alpha-value>)`]),
);

const preset = {
  content: [],
  theme: {
    screens: breakpoints,
    extend: {
      colors,
      ringColor: { DEFAULT: 'rgb(var(--bb-color-focus) / <alpha-value>)' },
      fontFamily: {
        display: ['var(--bb-font-display)'],
        body: ['var(--bb-font-body)'],
        sans: ['var(--bb-font-body)'],
      },
      fontSize: Object.fromEntries(
        Object.entries(typeScale).map(([k, v]) => [k, [v.size, { lineHeight: v.lineHeight }]]),
      ) as Record<string, [string, { lineHeight: string }]>,
      borderRadius: {
        card: 'var(--bb-radius-card)',
        control: 'var(--bb-radius-control)',
        chip: 'var(--bb-radius-chip)',
        sheet: 'var(--bb-radius-sheet)',
      },
      boxShadow: shadows,
      minHeight: { tap: tapTarget },
      minWidth: { tap: tapTarget },
      height: { tap: tapTarget },
      width: { tap: tapTarget },
      zIndex,
      transitionDuration: motion.duration,
      transitionTimingFunction: motion.easing,
      keyframes: {
        'sheet-up': { from: { transform: 'translateY(100%)' }, to: { transform: 'translateY(0)' } },
        'sheet-left': { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(0)' } },
        'sheet-right': { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'toast-in': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'sheet-up': `sheet-up ${motion.duration.slow} ${motion.easing.out}`,
        'sheet-left': `sheet-left ${motion.duration.slow} ${motion.easing.out}`,
        'sheet-right': `sheet-right ${motion.duration.slow} ${motion.easing.out}`,
        'fade-in': `fade-in ${motion.duration.base} ${motion.easing.out}`,
        'toast-in': `toast-in ${motion.duration.base} ${motion.easing.out}`,
      },
    },
  },
} satisfies Config;

export default preset;
