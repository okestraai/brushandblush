import { Check, MapPin } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

/**
 * AddressCard: a saved or entered address. Two modes:
 * - selectable (pass `name` + `onSelect`): a radio card for picking a saved address at checkout or as the
 *   second address (CFG-8). Group several with the same `name` inside a <fieldset>.
 * - static: a summary with an optional Edit action (collapsed checkout step, shipment heading "To Alex · Denver").
 * Status (e.g. "Needs a new address", EC-FUL-06) goes in `badge`, in words.
 *
 * Spec: docs/design/flows/gifting-and-two-addresses.md §3.
 */
export interface AddressCardProps {
  /** Heading, e.g. "To Alex · Denver" or the recipient's name. */
  heading: ReactNode;
  lines: string[];
  badge?: ReactNode;
  /** Selectable mode. */
  name?: string;
  value?: string;
  selected?: boolean;
  onSelect?: (value: string) => void;
  /** Static mode action. */
  onEdit?: () => void;
  editLabel?: string;
  className?: string;
}

export function AddressCard({ heading, lines, badge, name, value, selected, onSelect, onEdit, editLabel = 'Edit', className }: AddressCardProps) {
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="flex items-center gap-1.5 text-body font-semibold text-ink">
          <MapPin aria-hidden className="h-4 w-4 shrink-0 text-ink-muted" />
          {heading}
        </span>
        {selected && <Check aria-hidden className="h-5 w-5 shrink-0 text-primary" />}
      </span>
      <span className="mt-1 block text-small text-ink-muted">
        {lines.map((l) => (
          <span key={l} className="block">
            {l}
          </span>
        ))}
      </span>
      {badge && <span className="mt-2 block">{badge}</span>}
    </>
  );

  if (name && onSelect && value !== undefined) {
    return (
      <label
        className={cn(
          'relative block cursor-pointer rounded-card border bg-surface p-5 transition-[border-color,background-color,box-shadow] duration-base ease-out',
          'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus has-[:focus-visible]:ring-offset-2',
          selected ? 'border-primary bg-surface shadow-e2 ring-1 ring-inset ring-primary' : 'border-line-strong hover:border-ink-muted hover:shadow-e1',
          className,
        )}
      >
        <input type="radio" className="sr-only" name={name} value={value} checked={!!selected} onChange={() => onSelect(value)} />
        {body}
      </label>
    );
  }

  return (
    <div className={cn('rounded-card border border-line/80 bg-surface p-5 shadow-e1', className)}>
      {body}
      {onEdit && (
        <button type="button" onClick={onEdit} className={cn('mt-1 min-h-tap text-small font-medium text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary', focusRing)}>
          {editLabel}
          <span className="sr-only"> {typeof heading === 'string' ? heading : 'address'}</span>
        </button>
      )}
    </div>
  );
}
