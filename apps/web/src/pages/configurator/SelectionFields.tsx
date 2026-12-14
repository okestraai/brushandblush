import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Layers, Palette, ScrollText } from 'lucide-react';
import type { ConfigField, KitType, QuoteOption, QuoteRequest, QuoteResponse } from '@bb/contracts';
import { OptionCard, OptionGroup, PriceTag, QuantityStepper, formatCents } from '@bb/ui';
import { SizeGlyph, mediumIcon, parseSize, prettySize, signedCents } from './builderUi';

export interface FieldsProps {
  designId: string;
  quote: QuoteResponse;
  ask: (patch: QuoteRequest, touched?: ConfigField) => void;
  /** Prefix for ids when several scenes are configured on one page. */
  idPrefix?: string;
  /** Art orientation: size glyphs turn for landscape designs (visual only). */
  orientation?: 'portrait' | 'landscape' | 'square';
}

const KIT_ICON: Record<string, JSX.Element> = { outline_only: <ScrollText />, full_kit: <Palette />, download: <Download /> };

/** CFG-2: tapping a disabled option says why, under its group. */
function useBlockedNote() {
  const [note, setNote] = useState<string | null>(null);
  const show = (value: string, options: QuoteOption[]) => {
    const o = options.find((x) => x.value === value);
    if (o?.reason) setNote(o.reason);
  };
  return { note, show, clear: () => setNote(null) };
}

/** Step 1: delivery (DIG-1 side-by-side kit cards), size and copies. */
export function DeliverySizeFields({ designId, quote, ask, idPrefix = 'builder', orientation }: FieldsProps) {
  const navigate = useNavigate();
  const blocked = useBlockedNote();
  const sel = quote.selection;
  const isDownload = sel.kitType === 'download';
  const maxInches = Math.max(
    0,
    ...quote.options.size.map((o) => {
      const d = parseSize(o.label);
      return d ? Math.max(d.w, d.h) : 0;
    }),
  );
  return (
    <div className="space-y-9">
      <OptionGroup
        legend="Delivery"
        value={sel.kitType}
        onChange={(v) => {
          blocked.clear();
          ask({ kitType: v as KitType }, 'kitType');
        }}
        layout="row"
        note={
          blocked.note ?? (
            <span className="mt-2 block text-small text-ink-muted sm:hidden">{quote.options.kitType.find((o) => o.value === sel.kitType)?.meta}</span>
          )
        }
      >
        {quote.options.kitType.map((o) => (
          <OptionCard
            key={o.value}
            value={o.value}
            title={
              <span className="flex flex-col gap-2">
                <span aria-hidden className="text-primary [&>svg]:h-5 [&>svg]:w-5">
                  {KIT_ICON[o.value]}
                </span>
                <span className="-mr-7 leading-snug">{o.label}</span>
              </span>
            }
            description={o.meta ? <span className="hidden sm:inline">{o.meta}</span> : undefined}
            className="min-w-0"
            price={o.priceCents !== null ? <PriceTag cents={o.priceCents} size="md" /> : undefined}
            disabled={!o.allowed}
            disabledReason={o.reason ?? undefined}
            onDisabledClick={(v) => blocked.show(v, quote.options.kitType)}
          />
        ))}
      </OptionGroup>

      <OptionGroup
        legend="Size"
        legendAddon={<span className="font-body text-micro normal-case tracking-normal text-ink-muted">drawn to scale</span>}
        value={sel.sizeId}
        onChange={(v) => ask({ sizeId: v }, 'size')}
        layout="grid"
        columns={2}
        note={quote.sizeHint ?? undefined}
      >
        {quote.options.size.map((o) => (
          <OptionCard
            key={o.value}
            value={o.value}
            className="group"
            title={
              <span className="flex flex-col gap-2.5">
                <SizeGlyph label={o.label} maxInches={maxInches} landscape={orientation === 'landscape'} />
                <span className="font-display text-[1.0625rem] font-normal leading-tight">{prettySize(o.label)}</span>
              </span>
            }
            description={o.meta ?? undefined}
            disabled={!o.allowed}
            disabledReason={o.reason ?? undefined}
            onDisabledClick={(v) => blocked.show(v, quote.options.size)}
          />
        ))}
      </OptionGroup>

      {!isDownload && (
        <div className="rounded-card bg-surface-2 p-4 sm:p-5">
          <QuantityStepper
            id={`${idPrefix}-copies`}
            label="Copies"
            value={sel.copies}
            min={1}
            max={quote.maxCopies}
            decrementLabel="Fewer copies"
            incrementLabel="More copies"
            onChange={(copies) => ask({ copies }, 'copies')}
            maxReason={
              <>
                More than {quote.maxCopies}? <Link to={`/groups/events?design=${encodeURIComponent(designId)}`}>Tell us about your event</Link>.
              </>
            }
            onExceedMax={(n) => navigate(`/groups/events?design=${encodeURIComponent(designId)}&people=${n}`)}
            hint={
              <>
                First copy {formatCents(quote.firstCopyCents)}, each extra {formatCents(quote.additionalCopyCents)}.
                {quote.volumeTier ? ` ${quote.volumeTier.pct}% off prints applied.` : quote.nextTier ? ` ${quote.nextTier.pct}% off prints from ${quote.nextTier.from} copies.` : ''}
              </>
            }
          />
        </div>
      )}
    </div>
  );
}

/** Step 2: what they colour with (CFG-1 surface line; for downloads, paper advice). */
export function MediumFields({ quote, ask }: FieldsProps) {
  const blocked = useBlockedNote();
  const sel = quote.selection;
  const isDownload = sel.kitType === 'download';
  return (
    <OptionGroup
      legend={isDownload ? 'What will you colour with?' : 'Medium'}
      description={isDownload ? 'We add matching paper advice to the print guide.' : undefined}
      value={sel.mediumId}
      onChange={(v) => {
        blocked.clear();
        ask({ mediumId: v }, 'medium');
      }}
      layout="stack"
      variant="row"
      note={
        blocked.note ??
        (quote.surface.line ? (
          <span className="mt-3 flex items-start gap-3 rounded-field bg-surface-2 px-4 py-3 text-small text-ink">
            <Layers aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>{quote.surface.line}</span>
          </span>
        ) : undefined)
      }
    >
      {quote.options.medium.map((o) => (
        <OptionCard
          key={o.value}
          value={o.value}
          title={o.label}
          icon={mediumIcon(o.label, 'text-primary')}
          price={!isDownload && o.priceCents !== null ? <PriceTag cents={o.priceCents} size="sm" /> : undefined}
          meta={isDownload ? undefined : (o.meta ?? undefined)}
          disabled={!o.allowed}
          disabledReason={o.reason ?? undefined}
          onDisabledClick={(v) => blocked.show(v, quote.options.medium)}
        />
      ))}
    </OptionGroup>
  );
}

/** Auto-adjust messages from the server (§3.3), announced politely. */
export function Adjustments({ quote }: { quote: QuoteResponse }) {
  if (quote.adjustments.length === 0) return null;
  return (
    <div aria-live="polite" className="space-y-1 rounded-field border-l-2 border-accent bg-accent-soft px-4 py-3 text-small text-ink">
      {quote.adjustments.map((a) => (
        <p key={`${a.field}-${a.from}-${a.to}`}>{a.message}</p>
      ))}
    </div>
  );
}

/** Server price breakdown as a definition list (review step, cart lines). */
export function Breakdown({ lines, label }: { lines: Array<{ label: string; cents: number }>; label: string }) {
  if (lines.length === 0) return null;
  return (
    <dl aria-label={label} className="space-y-1.5 text-small">
      {lines.map((l, i) => (
        <div key={`${l.label}-${i}`} className="flex justify-between gap-4">
          <dt className="text-ink-muted">{l.label}</dt>
          <dd className="tabular-nums text-ink">{signedCents(l.cents)}</dd>
        </div>
      ))}
    </dl>
  );
}
