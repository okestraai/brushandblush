import * as RDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useRef, type ReactNode, type RefObject } from 'react';
import { cn } from '../utils/cn';
import { IconButton } from './IconButton';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  hideTitle?: boolean;
  description?: ReactNode;
  /** bottom: phones (filters, "Added to your cart", sign-in). left: menu. right: desktop filters/cart. */
  side?: 'bottom' | 'left' | 'right';
  children: ReactNode;
  /** Sticky footer for the primary action, e.g. "Show 42 designs". Sits in the thumb zone. */
  footer?: ReactNode;
  /** Element to focus on open. Default: the first focusable element in the body, else the close button. */
  initialFocusRef?: RefObject<HTMLElement>;
  closeLabel?: string;
  className?: string;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const panelBySide = {
  bottom:
    'inset-x-0 bottom-0 max-h-[92dvh] rounded-t-sheet shadow-sheet data-[state=open]:animate-sheet-up data-[state=closed]:animate-sheet-down',
  left: 'inset-y-0 left-0 w-[min(88vw,380px)] shadow-e4 data-[state=open]:animate-sheet-left data-[state=closed]:animate-sheet-left-out',
  right:
    'inset-y-0 right-0 w-[min(92vw,440px)] shadow-e4 data-[state=open]:animate-sheet-right data-[state=closed]:animate-sheet-right-out',
};

/**
 * Modal sheet / drawer on Radix Dialog: role="dialog" + aria-modal, focus trapped, Esc and backdrop close it,
 * focus returns to the opener, page scroll is locked. Enter/exit animate with CSS (data-state), so they honour
 * prefers-reduced-motion through theme.css.
 */
export function Sheet({
  open,
  onClose,
  title,
  hideTitle,
  description,
  side = 'bottom',
  children,
  footer,
  initialFocusRef,
  closeLabel = 'Close',
  className,
}: SheetProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Controlled dialogs have no Radix Trigger, so remember the opener and return focus to it on close.
  const openerRef = useRef<HTMLElement | null>(null);

  return (
    <RDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-sheet bg-overlay/55 backdrop-blur-[2px] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
        <RDialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            openerRef.current = document.activeElement as HTMLElement | null;
            const first =
              initialFocusRef?.current ?? bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? closeRef.current;
            first?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            openerRef.current?.focus?.();
          }}
          className={cn(
            'fixed z-sheet flex flex-col bg-surface text-ink outline-none motion-reduce:animate-none',
            panelBySide[side],
            className,
          )}
        >
          {side === 'bottom' && <span aria-hidden className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-ink/15" />}
          <div className={cn('flex items-start justify-between gap-3 px-6 pt-4', hideTitle ? 'pb-0' : 'pb-3')}>
            <div className="min-w-0">
              <RDialog.Title className={cn('font-display text-h3 font-normal text-ink', hideTitle && 'sr-only')}>{title}</RDialog.Title>
              {description && <RDialog.Description className="mt-1 text-small text-ink-muted">{description}</RDialog.Description>}
            </div>
            <RDialog.Close asChild>
              <IconButton ref={closeRef} label={closeLabel} icon={<X />} className="-mr-2 -mt-1" />
            </RDialog.Close>
          </div>
          <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-5">
            {children}
          </div>
          {footer && (
            <div className="border-t border-line bg-surface/95 px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur">
              {footer}
            </div>
          )}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
