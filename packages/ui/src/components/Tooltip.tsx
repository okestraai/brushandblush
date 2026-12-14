import * as RTooltip from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

/** Mount once near the root (inside MotionProvider). */
export const TooltipProvider = ({ children, delayDuration = 300 }: { children: ReactNode; delayDuration?: number }) => (
  <RTooltip.Provider delayDuration={delayDuration}>{children}</RTooltip.Provider>
);

export interface TooltipProps {
  /** Short supplementary text. Never the only place information lives (tooltips do not exist on touch). */
  content: ReactNode;
  /** A single focusable element, e.g. an IconButton. */
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  className?: string;
}

/** Desktop helper text on hover/focus (admin icon buttons, truncated labels). Requires <TooltipProvider>. */
export function Tooltip({ content, children, side = 'top', className }: TooltipProps) {
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side={side}
          sideOffset={6}
          className={cn(
            'z-popover max-w-xs rounded-[8px] bg-ink px-2.5 py-1.5 text-micro text-bg shadow-e3',
            'data-[state=delayed-open]:animate-scale-in data-[state=closed]:animate-fade-out origin-[var(--radix-tooltip-content-transform-origin)]',
            className,
          )}
        >
          {content}
          <RTooltip.Arrow className="fill-ink" width={10} height={5} />
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
