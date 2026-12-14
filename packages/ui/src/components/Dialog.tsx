import * as RDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { IconButton } from './IconButton';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Actions, right-aligned on desktop, stacked full-width on phones. Primary action last (thumb side). */
  footer?: ReactNode;
  /** sm confirmations · md forms · lg admin detail. */
  size?: 'sm' | 'md' | 'lg';
  /** alertdialog: destructive confirmations; backdrop click does not close. */
  role?: 'dialog' | 'alertdialog';
  closeLabel?: string;
  className?: string;
}

const widths = { sm: 'max-w-[26rem]', md: 'max-w-[34rem]', lg: 'max-w-[48rem]' };

/**
 * Centred modal on Radix Dialog. On phones prefer <Sheet side="bottom">; use Dialog for confirmations
 * ("Remove this design?"), admin detail and desktop-only forms.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md', role = 'dialog', closeLabel = 'Close', className }: DialogProps) {
  const openerRef = useRef<HTMLElement | null>(null);
  return (
    <RDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-sheet grid place-items-center overflow-y-auto bg-overlay/55 p-4 backdrop-blur-[2px] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out">
        <RDialog.Content
          role={role}
          {...(description ? {} : { 'aria-describedby': undefined })}
          onPointerDownOutside={role === 'alertdialog' ? (e) => e.preventDefault() : undefined}
          onOpenAutoFocus={() => {
            openerRef.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            openerRef.current?.focus?.();
          }}
          className={cn(
            'relative flex max-h-[88dvh] w-full flex-col',
            'rounded-sheet bg-surface text-ink shadow-e4 outline-none',
            'data-[state=open]:animate-scale-in data-[state=closed]:animate-scale-out motion-reduce:animate-none',
            widths[size],
            className,
          )}
        >
          <div className="flex items-start justify-between gap-3 px-6 pb-2 pt-6 sm:px-7">
            <div className="min-w-0">
              <RDialog.Title className="font-display text-h3 font-normal text-ink">{title}</RDialog.Title>
              {description && <RDialog.Description className="mt-1.5 text-small text-ink-muted">{description}</RDialog.Description>}
            </div>
            {role === 'dialog' && (
              <RDialog.Close asChild>
                <IconButton label={closeLabel} icon={<X />} className="-mr-2 -mt-2" />
              </RDialog.Close>
            )}
          </div>
          {children && <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-2 pt-2 sm:px-7">{children}</div>}
          {footer && (
            <div className="flex flex-col-reverse gap-2 px-6 pb-6 pt-4 sm:flex-row sm:justify-end sm:px-7">{footer}</div>
          )}
        </RDialog.Content>
        </RDialog.Overlay>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
