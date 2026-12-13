import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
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
  bottom: 'inset-x-0 bottom-0 max-h-[90dvh] rounded-t-sheet animate-sheet-up shadow-sheet',
  left: 'inset-y-0 left-0 w-[min(88vw,360px)] animate-sheet-left shadow-raised',
  right: 'inset-y-0 right-0 w-[min(92vw,420px)] animate-sheet-right shadow-raised',
};

/**
 * Modal sheet / drawer. role="dialog" + aria-modal, focus trapped while open, Esc and backdrop
 * close it, focus returns to the opener on close, page scroll is locked.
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
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const first =
      initialFocusRef?.current ?? bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? closeRef.current;
    first?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const firstEl = items[0]!;
      const lastEl = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      opener?.focus?.();
    };
  }, [open, initialFocusRef]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-sheet">
      <div aria-hidden className="absolute inset-0 animate-fade-in bg-overlay/60" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={cn('absolute flex flex-col bg-surface text-ink motion-reduce:animate-none', panelBySide[side], className)}
      >
        {side === 'bottom' && <span aria-hidden className="mx-auto mt-2 h-1 w-10 rounded-full bg-line-strong/60" />}
        <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-3">
          <div className="min-w-0">
            <h2 id={titleId} className={cn('font-display text-h3 text-ink', hideTitle && 'sr-only')}>
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-small text-ink-muted">
                {description}
              </p>
            )}
          </div>
          <IconButton ref={closeRef} label={closeLabel} icon={<X />} onClick={onClose} className="-mr-2 -mt-1" />
        </div>
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">
          {children}
        </div>
        {footer && (
          <div className="border-t border-line bg-surface px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
