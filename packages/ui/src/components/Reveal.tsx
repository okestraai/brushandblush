import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { durations, easings, motionPresets } from '../motion';

/** Wrap each app once (inside the router). Honours prefers-reduced-motion for every motion/react animation. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

type RevealTag = 'div' | 'section' | 'li' | 'ul' | 'ol' | 'header' | 'figure' | 'article';

export interface RevealProps {
  children: ReactNode;
  as?: RevealTag;
  /** Seconds. Use 0.1–0.2 to sequence a headline then its image; never more than 0.3. */
  delay?: number;
  /** Distance in px the content rises. Default 16. */
  y?: number;
  /** Reveal once when scrolled into view (default) or immediately on mount (heroes above the fold). */
  trigger?: 'inView' | 'mount';
  className?: string;
}

/**
 * Fade-up reveal for a section block (heading group, image, card row). Content is in the DOM from the first render
 * (SEO, screen readers); only opacity/transform animate. With reduced motion it simply appears.
 */
export function Reveal({ children, as = 'div', delay = 0, y = 16, trigger = 'inView', className }: RevealProps) {
  const reduce = useReducedMotion();
  const Comp = motion[as];
  const visible = { opacity: 1, y: 0 };
  return (
    <Comp
      className={className}
      initial={reduce ? false : { opacity: 0, y }}
      {...(trigger === 'mount' ? { animate: visible } : { whileInView: visible, viewport: { once: true, amount: 0.2 } })}
      transition={{ duration: durations.slower, ease: easings.emphasized, delay }}
    >
      {children}
    </Comp>
  );
}

export interface RevealGroupProps {
  children: ReactNode;
  as?: 'div' | 'ul' | 'ol' | 'section';
  className?: string;
}

/** Staggered reveal: children must be <RevealItem>. For product grids, cards rows and feature lists. */
export function RevealGroup({ children, as = 'div', className }: RevealGroupProps) {
  const reduce = useReducedMotion();
  const Comp = motion[as];
  return (
    <Comp
      className={className}
      initial={reduce ? false : 'hidden'}
      whileInView="visible"
      viewport={{ once: true, amount: 0.1 }}
      variants={motionPresets.stagger.variants}
    >
      {children}
    </Comp>
  );
}

export function RevealItem({ children, as = 'div', className }: { children: ReactNode; as?: 'div' | 'li' | 'article'; className?: string }) {
  const Comp = motion[as];
  return (
    <Comp className={className} variants={motionPresets.staggerItem.variants}>
      {children}
    </Comp>
  );
}

export interface StepTransitionProps {
  /** Changes when the step changes, e.g. the step index or id. */
  stepKey: string | number;
  /** 1 = forward (slides in from the right), -1 = back. */
  direction?: 1 | -1;
  children: ReactNode;
  className?: string;
}

/** Cross-slide between steps of the order builder, custom-outline flow and group-pack builder. */
export function StepTransition({ stepKey, direction = 1, children, className }: StepTransitionProps) {
  const p = motionPresets.step;
  return (
    <AnimatePresence mode="wait" initial={false} custom={direction}>
      <motion.div
        key={stepKey}
        custom={direction}
        className={className}
        variants={{ initial: p.initial, animate: p.animate, exit: p.exit }}
        initial="initial"
        animate="animate"
        exit="exit"
        transition={p.transition}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
