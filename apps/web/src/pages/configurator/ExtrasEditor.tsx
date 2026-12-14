import type { ReactNode } from 'react';
import { Check, Info, Package } from 'lucide-react';
import type { AddOnPick, AddOnQuoteOption, QuoteResponse } from '@bb/contracts';
import { OptionCard, OptionGroup, PriceTag, QuantityStepper, cn, formatCents } from '@bb/ui';
import { setAddOnQty } from './builderLogic';
import { IconDisc, addOnIcon } from './builderUi';

export interface ExtrasValue {
  addOns: AddOnPick[];
  extraSupplySets: number;
}

export interface ExtrasEditorProps {
  quote: QuoteResponse;
  disabled?: boolean;
  /** Extras changed (the caller re-quotes or saves; the server checks limits and stock again). */
  onChange: (next: ExtrasValue, touched: 'addOns' | 'extraSupplySets') => void;
  /** Supply set upgrade (12 -> 24 colours). Omit to hide the set choice. */
  onSupplySet?: (setSize: 12 | 24) => void;
  /** Prefix for element ids when several editors share a page (cart lines, extra scenes). */
  idPrefix?: string;
}

/** Short, factual-by-design notes for the add-on tiles (presentation only; name and price come from the server). */
function noteFor(a: AddOnQuoteOption): string | undefined {
  const n = a.name.toLowerCase();
  if (a.group === 'frame') return 'Sized to your print. One per printed copy.';
  if (n.includes('brush')) return 'A spare set, so you each have your own.';
  if (n.includes('apron')) return 'For the messier mediums.';
  if (n.includes('table') || n.includes('cover')) return 'Protects the table while you paint.';
  return undefined;
}

function GroupHeading({ id, title, description }: { id: string; title: string; description?: ReactNode }) {
  return (
    <div className="space-y-1">
      <h4 id={id} className="font-display text-h3 font-normal text-ink">
        {title}
      </h4>
      {description && <p className="text-small text-ink-muted">{description}</p>}
    </div>
  );
}

/**
 * Supplies & extras (order builder step 3 and the cart's "Edit extras"). Everything shown comes from the quote:
 * only the frame that fits the chosen size, kids-safe extras for kids designs, sold-out extras disabled with the
 * reason, quantities capped by the server's `maxQty`, prices in server cents.
 */
export function ExtrasEditor({ quote, disabled, onChange, onSupplySet, idPrefix = 'extras' }: ExtrasEditorProps) {
  const sel = quote.selection;
  const value: ExtrasValue = { addOns: sel.addOns ?? [], extraSupplySets: sel.extraSupplySets ?? 0 };

  if (sel.kitType === 'download') {
    return (
      <p className="flex items-start gap-3 rounded-card bg-surface-2 p-5 text-body text-ink-muted">
        <Info aria-hidden className="mt-1 h-4 w-4 shrink-0" />
        Downloads come as files, so there are no supplies or extras to add.
      </p>
    );
  }

  const frames = quote.extras.addOns.filter((a) => a.group === 'frame');
  const others = quote.extras.addOns.filter((a) => a.group === 'extra');
  const set = quote.extras.extraSupplySet;
  const setQty = (a: AddOnQuoteOption, qty: number) => onChange({ ...value, addOns: setAddOnQty(value.addOns, a.id, qty) }, 'addOns');

  return (
    <div className="space-y-10">
      {sel.kitType === 'full_kit' && (
        <section aria-labelledby={`${idPrefix}-supplies`} className="space-y-5">
          <GroupHeading id={`${idPrefix}-supplies`} title="Supplies" />
          {onSupplySet && quote.options.supplySet.length > 1 && (
            <OptionGroup legend="Colours in each set" value={sel.supplySet === null ? null : String(sel.supplySet)} onChange={(v) => onSupplySet(Number(v) as 12 | 24)} layout="row">
              {quote.options.supplySet.map((o) => (
                <OptionCard
                  key={o.value}
                  value={o.value}
                  title={<span className="font-display text-[1.125rem] font-normal">{o.label}</span>}
                  description={o.meta?.startsWith('+') ? `+${formatCents(Number(o.meta.slice(1)))} a set` : 'Included'}
                  disabled={!o.allowed || disabled}
                  disabledReason={o.reason ?? undefined}
                />
              ))}
            </OptionGroup>
          )}
          {quote.supplySetCount > 0 && (
            <p className="flex items-center gap-2 text-small text-ink">
              <Check aria-hidden className="h-4 w-4 shrink-0 text-success" />
              {quote.supplySetCount} {quote.supplySetCount === 1 ? 'set is' : 'sets are'} included (one for every two copies).
            </p>
          )}
          {set && (
            <AddOnTile
              icon={<Package />}
              name={`Extra sets: ${set.supplyName}`}
              title={`Extra ${set.supplyName.toLowerCase()}`}
              note="A spare set to share or keep."
              unitPriceCents={set.unitPriceCents}
              selected={set.count > 0}
              unavailable={!set.allowed ? set.reason : null}
              reasonId={`${idPrefix}-extra-sets-reason`}
            >
              <QuantityStepper
                id={`${idPrefix}-extra-sets`}
                label={`Extra sets: ${set.supplyName}`}
                hideLabel
                size="sm"
                value={set.count}
                min={0}
                max={Math.max(set.count, set.maxCount)}
                disabled={disabled || !set.allowed}
                decrementLabel="One fewer extra set"
                incrementLabel="One more extra set"
                onChange={(n) => onChange({ ...value, extraSupplySets: n }, 'extraSupplySets')}
                maxReason={set.maxCount < 10 ? 'That is all we have in stock right now.' : undefined}
              />
            </AddOnTile>
          )}
        </section>
      )}
      {sel.kitType === 'outline_only' && (
        <p className="flex items-start gap-3 rounded-card bg-surface-2 p-4 text-small text-ink-muted">
          <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          Outline only comes without supplies. Choose Full kit in step 1 to add a supply set.
        </p>
      )}

      <section aria-labelledby={`${idPrefix}-frames`} className="space-y-5">
        <GroupHeading id={`${idPrefix}-frames`} title="Frame your finished piece" description={frames.length === 0 ? 'No frame fits this size yet.' : undefined} />
        {frames.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {frames.map((a) => (
              <li key={a.id}>
                <AddOnRow option={a} idPrefix={idPrefix} disabled={disabled} onQty={(n) => setQty(a, n)} hint="One per printed copy." />
              </li>
            ))}
          </ul>
        )}
      </section>

      {others.length > 0 && (
        <section aria-labelledby={`${idPrefix}-others`} className="space-y-5">
          <GroupHeading id={`${idPrefix}-others`} title="Extras for the evening" />
          <ul className="grid gap-3 sm:grid-cols-2">
            {others.map((a) => (
              <li key={a.id}>
                <AddOnRow option={a} idPrefix={idPrefix} disabled={disabled} onQty={(n) => setQty(a, n)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** One add-on as a tile: icon, name, short note, price, quantity; sold out or not allowed shows the reason. */
function AddOnTile({
  icon,
  title,
  note,
  unitPriceCents,
  lineCents,
  qty,
  selected,
  unavailable,
  reasonId,
  children,
}: {
  icon: ReactNode;
  name: string;
  title: string;
  note?: string;
  unitPriceCents: number;
  lineCents?: number;
  qty?: number;
  selected: boolean;
  unavailable: string | null;
  reasonId: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex h-full flex-col gap-4 rounded-card border p-4 transition-[border-color,box-shadow] duration-base ease-out',
        unavailable ? 'border-dashed border-line-strong bg-surface-2' : selected ? 'border-primary bg-surface shadow-e2' : 'border-line bg-surface hover:border-line-strong',
      )}
      aria-describedby={unavailable ? reasonId : undefined}
    >
      <div className="flex items-start gap-3">
        <IconDisc className={unavailable ? 'bg-surface-3 text-ink-muted' : undefined}>{icon}</IconDisc>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[1.0625rem] leading-snug text-ink">{title}</p>
          {note && !unavailable && <p className="mt-0.5 text-small text-ink-muted">{note}</p>}
          {unavailable && (
            <p id={reasonId} className="mt-0.5 flex items-start gap-1.5 text-small font-medium text-ink-muted">
              <Info aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0" />
              {unavailable}
            </p>
          )}
        </div>
        {selected && !unavailable && (
          <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-ink">
            <Check className="h-3 w-3" strokeWidth={3} />
          </span>
        )}
      </div>
      <div className="mt-auto flex flex-wrap items-end justify-between gap-3">
        <div className="leading-tight">
          <PriceTag cents={unitPriceCents} size="sm" />
          <span className="ml-1 text-micro text-ink-muted">each</span>
          {qty !== undefined && qty > 0 && lineCents !== undefined && (
            <p className="text-micro text-ink-muted">
              {formatCents(lineCents)} for {qty}
            </p>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

function AddOnRow({ option: a, idPrefix, disabled, onQty, hint }: { option: AddOnQuoteOption; idPrefix: string; disabled?: boolean; onQty: (n: number) => void; hint?: string }) {
  const reasonId = `${idPrefix}-${a.id}-reason`;
  return (
    <AddOnTile
      icon={addOnIcon(a.name, a.group)}
      name={a.name}
      title={a.name}
      note={noteFor(a)}
      unitPriceCents={a.unitPriceCents}
      lineCents={a.lineCents}
      qty={a.qty}
      selected={a.qty > 0}
      unavailable={!a.allowed ? (a.reason ?? 'Not available right now') : null}
      reasonId={reasonId}
    >
      <QuantityStepper
        id={`${idPrefix}-${a.id}`}
        label={a.name}
        hideLabel
        size="sm"
        value={a.qty}
        min={0}
        max={Math.max(a.qty, a.maxQty)}
        disabled={disabled || (!a.allowed && a.qty === 0)}
        decrementLabel={`One fewer: ${a.name}`}
        incrementLabel={`One more: ${a.name}`}
        onChange={onQty}
        maxReason={a.allowed && a.maxQty > 0 && a.qty >= a.maxQty ? (hint ?? 'That is the most for one kit.') : undefined}
      />
    </AddOnTile>
  );
}
