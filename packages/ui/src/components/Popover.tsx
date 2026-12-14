import * as RPopover from '@radix-ui/react-popover';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { IconButton } from './IconButton';

export interface PopoverProps {
  /** A single focusable element (Button, IconButton, Chip). */
  trigger: ReactNode;
  children: ReactNode;
  /** Accessible title (also shown as a heading). */
  title?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  /** Show a close button (default true when `title` is set). */
  closable?: boolean;
  className?: string;
}

/**
 * Non-modal floating panel: "What's a paint-by-number?" explainers, the size guide, admin quick filters.
 * On phones prefer <Sheet side="bottom"> for anything with more than a few lines.
 */
export function Popover({ trigger, children, title, open, onOpenChange, side = 'bottom', align = 'start', closable, className }: PopoverProps) {
  const showClose = closable ?? Boolean(title);
  return (
    <RPopover.Root open={open} onOpenChange={onOpenChange}>
      <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content
          side={side}
          align={align}
          sideOffset={8}
          collisionPadding={16}
          aria-label={title}
          className={cn(
            'z-popover w-[min(22rem,calc(100vw-2rem))] rounded-card border border-line/80 bg-surface p-5 text-ink shadow-e3 outline-none',
            'data-[state=open]:animate-scale-in data-[state=closed]:animate-scale-out origin-[var(--radix-popover-content-transform-origin)]',
            className,
          )}
        >
          {(title || showClose) && (
            <div className="mb-2 flex items-start justify-between gap-2">
              {title && <p className="font-display text-h3 font-normal">{title}</p>}
              {showClose && (
                <RPopover.Close asChild>
                  <IconButton label="Close" icon={<X />} size="sm" className="-mr-2 -mt-1" />
                </RPopover.Close>
              )}
            </div>
          )}
          <div className="text-small text-ink-muted">{children}</div>
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}
