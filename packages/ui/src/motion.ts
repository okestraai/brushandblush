/**
 * Shared motion presets for `motion/react` (Framer Motion), derived from the motion tokens.
 *
 *   import { motion } from 'motion/react';
 *   import { motionPresets } from '@bb/ui';
 *   <motion.div {...motionPresets.fadeUp} />
 *
 * Prefer the <Reveal> / <RevealGroup> components for scroll reveals. Wrap each app once in <MotionProvider>
 * (MotionConfig reducedMotion="user"), so every animation becomes an instant opacity change when the OS asks
 * for reduced motion. CSS transitions are covered by theme.css.
 *
 * Rules (brand-v2.md §7): animate opacity and transform only; never animate layout of the price or the primary CTA;
 * one reveal per section, not per word; nothing loops except loading indicators.
 */
import { motion as tokens } from './tokens';

const sec = (ms: string) => Number.parseFloat(ms) / 1000;
const bezier = (css: string) =>
  css
    .replace(/cubic-bezier\(|\)/g, '')
    .split(',')
    .map((n) => Number.parseFloat(n)) as [number, number, number, number];

export const durations = {
  instant: sec(tokens.duration.instant),
  fast: sec(tokens.duration.fast),
  base: sec(tokens.duration.base),
  slow: sec(tokens.duration.slow),
  slower: sec(tokens.duration.slower),
  reveal: sec(tokens.duration.reveal),
} as const;

export const easings = {
  out: bezier(tokens.easing.out),
  inOut: bezier(tokens.easing.inOut),
  emphasized: bezier(tokens.easing.emphasized),
  in: bezier(tokens.easing.in),
} as const;

/** Spring for tactile UI (toggles, segmented control thumb, quantity bump). */
export const springs = {
  soft: { type: 'spring', stiffness: 260, damping: 30, mass: 0.9 },
  snappy: { type: 'spring', stiffness: 420, damping: 34 },
} as const;

export const motionPresets = {
  /** Section/heading reveal on scroll or mount. */
  fadeUp: {
    initial: { opacity: 0, y: 16 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 8 },
    transition: { duration: durations.slower, ease: easings.emphasized },
  },
  fade: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: durations.base, ease: easings.out },
  },
  /** Hero image settle: a slow, slight zoom-out. */
  imageSettle: {
    initial: { opacity: 0, scale: 1.04 },
    animate: { opacity: 1, scale: 1 },
    transition: { duration: durations.reveal * 1.5, ease: easings.emphasized },
  },
  /** Order-builder steps: forward slides left, back slides right. Use with `custom={direction}` (1 | -1). */
  step: {
    initial: (dir: number) => ({ opacity: 0, x: dir * 24 }),
    animate: { opacity: 1, x: 0 },
    exit: (dir: number) => ({ opacity: 0, x: dir * -24 }),
    transition: { duration: durations.slow, ease: easings.emphasized },
  },
  toast: {
    initial: { opacity: 0, y: 12, scale: 0.98 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: 6, scale: 0.98, transition: { duration: durations.fast, ease: easings.in } },
    transition: { duration: durations.base, ease: easings.emphasized },
  },
  /** Parent of staggered children (product grid rows, feature lists). */
  stagger: {
    initial: 'hidden',
    animate: 'visible',
    variants: { hidden: {}, visible: { transition: { staggerChildren: 0.07, delayChildren: 0.05 } } },
  },
  staggerItem: {
    variants: {
      hidden: { opacity: 0, y: 16 },
      visible: { opacity: 1, y: 0, transition: { duration: durations.slower, ease: easings.emphasized } },
    },
  },
} as const;
