import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CircleCheck, Download, Layers, Palette, PiggyBank, ScrollText } from 'lucide-react';
import type { BundleKitType, CartDto, KitOption, KitQuote, KitQuoteRequest, KitSummary } from '@bb/contracts';
import { Badge, Button, OptionCard, OptionGroup, PriceTag, QuantityStepper, Sheet, Skeleton, cn, focusRing, formatCents } from '@bb/ui';
import { useCart } from '../../lib/commerce';
import { PREVIEW_PLACEHOLDER } from '../catalog/components';
import { Breakdown } from '../configurator/SelectionFields';
import { LineThumb, SizeGlyph, mediumIcon, parseSize, prettySize } from '../configurator/builderUi';
import { KIT_FORMAT_LABEL, KIT_FORMAT_NOTE, isArtOnly, kitCardSubtitle, kitEyebrow, savingBadge } from './kitLogic';

/* ── Kit card (listing, home, design page) ───────────────────────────────────────────────────── */

/**
 * A kit card (BUN-1): a 2×2 mosaic of the kit's designs, eyebrow, name, sizes or head-count range, "from" price and
 * the "Save up to N%" badge. The mosaic is decorative (the name names the kit); every image is a public preview.
 */
export function KitCard({ kit, headingLevel = 'h3', className }: { kit: KitSummary; headingLevel?: 'h2' | 'h3'; className?: string }) {
  const H = headingLevel;
  const tiles = Array.from({ length: 4 }, (_, i) => kit.designs[i] ?? null);
  const badge = savingBadge(kit.maxSavingPct);
  return (
    <Link to={`/kits/${encodeURIComponent(kit.slug)}`} className={cn('group block h-full rounded-card', focusRing, className)}>
      <article className="flex h-full flex-col overflow-hidden rounded-card border border-line/80 bg-surface shadow-e1 transition-shadow duration-base group-hover:shadow-e3">
        <div aria-hidden className="relative grid grid-cols-2 gap-2 bg-surface-3 p-3 sm:p-4">
          {tiles.map((d, i) => (
            <span key={d?.id ?? `empty-${i}`} className="block overflow-hidden rounded-image bg-surface shadow-hairline">
              <PreviewImg
                src={d?.previewUrl}
                alt=""
                className={cn('aspect-portrait w-full object-contain p-[6%] transition-transform duration-slow ease-out group-hover:scale-[1.03]', !d && 'opacity-40')}
              />
            </span>
          ))}
          {badge && (
            <Badge tone="accent" casing="text" className="absolute left-5 top-5 shadow-e2 sm:left-6 sm:top-6">
              {badge}
            </Badge>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-4 sm:p-5">
          <p className="text-eyebrow uppercase text-ink-muted">{kitEyebrow(kit)}</p>
          <H className="font-display text-h3 font-normal leading-snug text-ink decoration-ink/30 underline-offset-4 group-hover:underline">{kit.name}</H>
          <p className="text-small text-ink-muted">{kitCardSubtitle(kit)}</p>
          <div className="mt-auto flex items-center justify-between gap-3 pt-3">
            <PriceTag cents={kit.fromPriceCents} prefix="from " size="sm" />
            <ArrowRight aria-hidden strokeWidth={1.5} className="h-4 w-4 text-ink-muted transition-transform duration-base group-hover:translate-x-0.5" />
          </div>
          {badge && <span className="sr-only">{badge}</span>}
        </div>
      </article>
    </Link>
  );
}

export function KitCardSkeleton() {
  return (
    <div aria-hidden className="overflow-hidden rounded-card border border-line/80 bg-surface">
      <div className="grid grid-cols-2 gap-2 bg-surface-3 p-3 sm:p-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="aspect-portrait w-full" />
        ))}
      </div>
      <div className="space-y-2 p-4 sm:p-5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    </div>
  );
}

export const KIT_GRID = 'grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-8';

/* ── Builder pieces (kit page and build-your-own) ────────────────────────────────────────────── */

export type Ask = (patch: Partial<KitQuoteRequest>) => void;

/** CFG-2: tapping a disabled option says why, under its group. */
function useBlockedNote() {
  const [note, setNote] = useState<string | null>(null);
  return {
    note,
    show: (value: string, options: KitOption[]) => {
      const o = options.find((x) => x.value === value);
      if (o?.reason) setNote(o.reason);
    },
    clear: () => setNote(null),
  };
}

/** Numbered step heading (italic Fraunces numeral, as the group pack builder). */
export function StepTitle({ n, children, id }: { n: number; children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="flex items-baseline gap-3 font-display text-h3 font-normal text-ink">
      <span aria-hidden className="font-display text-h2 font-light italic leading-none text-primary">
        {n}
      </span>
      <span>
        <span className="sr-only">Step {n}: </span>
        {children}
      </span>
    </h2>
  );
}

const FORMAT_ICON: Record<string, JSX.Element> = { full_kit: <Palette />, outline_only: <ScrollText />, download: <Download /> };

/** Format cards side by side (DIG-1): Full kit, Prints only, Download. Art-only formats say "Art only, no supplies" (BUN-4). */
export function FormatField({ quote, ask, only, legend = 'Format' }: { quote: KitQuote; ask: Ask; only?: BundleKitType[]; legend?: string }) {
  const blocked = useBlockedNote();
  const options = quote.options.kitType.filter((o) => !only || only.includes(o.value as BundleKitType));
  return (
    <OptionGroup
      legend={legend}
      hideLegend
      value={quote.selection.kitType}
      onChange={(v) => {
        blocked.clear();
        ask({ kitType: v as BundleKitType });
      }}
      layout={options.length > 2 ? 'stack' : 'row'}
      variant={options.length > 2 ? 'row' : 'card'}
      note={blocked.note ?? undefined}
    >
      {options.map((o) => (
        <OptionCard
          key={o.value}
          value={o.value}
          icon={<span className="text-primary [&>svg]:h-5 [&>svg]:w-5">{FORMAT_ICON[o.value]}</span>}
          title={
            <span className="flex flex-wrap items-center gap-2">
              {KIT_FORMAT_LABEL[o.value as BundleKitType] ?? o.label}
              {isArtOnly(o.value) && (
                <Badge tone="neutral" casing="text">
                  Art only
                </Badge>
              )}
            </span>
          }
          description={KIT_FORMAT_NOTE[o.value as BundleKitType]}
          price={o.priceCents !== null ? <PriceTag cents={o.priceCents} size="sm" /> : undefined}
          disabled={!o.allowed}
          disabledReason={o.reason ?? undefined}
          onDisabledClick={(v) => blocked.show(v, quote.options.kitType)}
        />
      ))}
    </OptionGroup>
  );
}

/** BUN-2: couples kit sizes (even design counts). */
export function KitSizeField({ quote, ask }: { quote: KitQuote; ask: Ask }) {
  if (quote.options.kitSize.length === 0) return null;
  return (
    <OptionGroup
      legend="Kit size"
      hideLegend
      value={quote.selection.kitSize !== null ? String(quote.selection.kitSize) : null}
      onChange={(v) => ask({ kitSize: Number(v) })}
      layout="row"
    >
      {quote.options.kitSize.map((o) => (
        <OptionCard
          key={o.value}
          value={o.value}
          title={
            <span className="flex flex-col">
              <span className="font-display text-h2 font-light leading-none">{o.value}</span>
              <span className="mt-1 text-small text-ink-muted">designs</span>
            </span>
          }
          disabled={!o.allowed}
          disabledReason={o.reason ?? undefined}
        />
      ))}
    </OptionGroup>
  );
}

/** BUN-3: number of people for a group kit; past the maximum goes to the events form. */
export function HeadCountField({ quote, value, onChange }: { quote: KitQuote | null; value: number; onChange: (n: number) => void }) {
  const navigate = useNavigate();
  const max = quote?.maxHeadCount ?? 30;
  return (
    <div className="space-y-4">
      <QuantityStepper
        id="kit-people"
        label="People painting"
        value={value}
        min={2}
        max={max}
        decrementLabel="Fewer people"
        incrementLabel="More people"
        onChange={onChange}
        hint="Include yourself. Everyone gets their own print."
        onExceedMax={(n) => navigate(`/groups/events?people=${n}`)}
        maxReason={
          <>
            More than {max}?{' '}
            <Link className="underline underline-offset-4" to={`/groups/events?people=${value}`}>
              Tell us about your event
            </Link>
            .
          </>
        }
      />
    </div>
  );
}

/** Canvas size, drawn to scale (the same for every design in the kit). */
export function CanvasSizeField({ quote, ask }: { quote: KitQuote; ask: Ask }) {
  const blocked = useBlockedNote();
  const maxInches = Math.max(
    0,
    ...quote.options.size.map((o) => {
      const d = parseSize(o.label);
      return d ? Math.max(d.w, d.h) : 0;
    }),
  );
  return (
    <OptionGroup
      legend="Canvas size"
      hideLegend
      value={quote.selection.sizeId}
      onChange={(v) => {
        blocked.clear();
        ask({ sizeId: v });
      }}
      layout="grid"
      columns={2}
      note={blocked.note ?? undefined}
    >
      {quote.options.size.map((o) => (
        <OptionCard
          key={o.value}
          value={o.value}
          className="group"
          title={
            <span className="flex flex-col gap-2.5">
              <SizeGlyph label={o.label} maxInches={maxInches} />
              <span className="font-display text-[1.0625rem] font-normal leading-tight">{prettySize(o.label)}</span>
            </span>
          }
          price={o.priceCents !== null ? <PriceTag cents={o.priceCents} size="sm" /> : undefined}
          disabled={!o.allowed}
          disabledReason={o.reason ?? undefined}
          onDisabledClick={(v) => blocked.show(v, quote.options.size)}
        />
      ))}
    </OptionGroup>
  );
}

/** Medium (CFG-1: the paper you get follows it). Hidden for downloads. */
export function MediumField({ quote, ask }: { quote: KitQuote; ask: Ask }) {
  const blocked = useBlockedNote();
  if (quote.options.medium.length === 0) return null;
  const printsOnly = quote.selection.kitType === 'outline_only';
  return (
    <OptionGroup
      legend="Medium"
      hideLegend
      description={printsOnly ? 'We print on paper that suits what you colour with.' : undefined}
      value={quote.selection.mediumId}
      onChange={(v) => {
        blocked.clear();
        ask({ mediumId: v });
      }}
      layout="stack"
      variant="row"
      note={
        blocked.note ??
        (quote.surface ? (
          <span className="mt-3 flex items-start gap-3 rounded-field bg-surface-2 px-4 py-3 text-small text-ink">
            <Layers aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>Printed on {quote.surface.charAt(0).toLowerCase() + quote.surface.slice(1)}.</span>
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
          price={o.priceCents !== null ? <PriceTag cents={o.priceCents} size="sm" /> : undefined}
          disabled={!o.allowed}
          disabledReason={o.reason ?? undefined}
          onDisabledClick={(v) => blocked.show(v, quote.options.medium)}
        />
      ))}
    </OptionGroup>
  );
}

/** Full kit: the shared supply set (12 or 24 colours). */
export function SupplySetField({ quote, ask }: { quote: KitQuote; ask: Ask }) {
  const blocked = useBlockedNote();
  if (quote.options.supplySet.length === 0) return null;
  return (
    <OptionGroup
      legend="Supply set"
      hideLegend
      description={quote.kind === 'group' && quote.supplies ? `${quote.supplies.count} shared ${quote.supplies.count === 1 ? 'set' : 'sets'} for your table.` : 'One set, shared between you.'}
      value={quote.selection.supplySet !== null ? String(quote.selection.supplySet) : null}
      onChange={(v) => {
        blocked.clear();
        ask({ supplySet: Number(v) as 12 | 24 });
      }}
      layout="row"
      note={blocked.note ?? undefined}
    >
      {quote.options.supplySet.map((o) => (
        <OptionCard
          key={o.value}
          value={o.value}
          title={o.label}
          price={o.priceCents !== null ? <PriceTag cents={o.priceCents} size="sm" /> : undefined}
          disabled={!o.allowed}
          disabledReason={o.reason ?? undefined}
          onDisabledClick={(v) => blocked.show(v, quote.options.supplySet)}
        />
      ))}
    </OptionGroup>
  );
}

/** Couples, printed: one print of each design, or two to paint side by side. */
export function CopiesEachField({ quote, ask }: { quote: KitQuote; ask: Ask }) {
  return (
    <OptionGroup legend="Copies of each" hideLegend value={String(quote.selection.copiesEach)} onChange={(v) => ask({ copiesEach: Number(v) })} layout="row">
      <OptionCard value="1" title="One of each" description="Paint them together." />
      <OptionCard value="2" title="Two of each" description="A print each, side by side." />
    </OptionGroup>
  );
}

/** What the server changed and why, announced politely. */
export function KitAdjustments({ quote }: { quote: KitQuote }) {
  if (quote.adjustments.length === 0) return null;
  return (
    <div aria-live="polite" className="space-y-1 rounded-field border-l-2 border-accent bg-accent-soft px-4 py-3 text-small text-ink">
      {quote.adjustments.map((a, i) => (
        <p key={`${a.field}-${i}`}>{a.message}</p>
      ))}
    </div>
  );
}

/** "You save $X vs buying separately" (BUN-6). */
export function SavingLine({ quote, className, short = false }: { quote: Pick<KitQuote, 'savingCents' | 'separateCents'>; className?: string; short?: boolean }) {
  if (quote.savingCents <= 0) return null;
  return (
    <p className={cn('flex items-center gap-2 whitespace-nowrap text-small font-medium text-success', className)}>
      <PiggyBank aria-hidden className="h-4 w-4 shrink-0" />
      {short ? `You save ${formatCents(quote.savingCents)}` : `You save ${formatCents(quote.savingCents)} vs buying separately`}
    </p>
  );
}

/** A design preview with the catalog's pencil-sketch placeholder when there is none or it fails to load. */
export function PreviewImg({ src, alt, className }: { src: string | null | undefined; alt: string; className?: string }) {
  return (
    <img
      src={src ?? PREVIEW_PLACEHOLDER}
      alt={src ? alt : alt && `Preview coming soon: ${alt.replace(/^Line drawing: /, '')}`}
      loading="lazy"
      className={className}
      onError={(e) => {
        const img = e.currentTarget;
        if (img.src !== PREVIEW_PLACEHOLDER) {
          img.src = PREVIEW_PLACEHOLDER;
          if (alt) img.alt = `Preview coming soon: ${alt.replace(/^Line drawing: /, '')}`;
        }
      }}
    />
  );
}

/** Breakdown, separate price and saving, from the quote. */
export function KitPriceSummary({ quote, pending }: { quote: KitQuote; pending?: boolean }) {
  return (
    <div aria-busy={pending || undefined} className={cn('space-y-3 transition-opacity duration-base', pending && 'opacity-60')}>
      <Breakdown lines={quote.breakdown} label="Kit price breakdown" />
      <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3">
        <span className="text-body font-medium text-ink">Kit total</span>
        <PriceTag cents={quote.totalCents} compareAtCents={quote.savingCents > 0 ? quote.separateCents : undefined} size="md" />
      </div>
      <SavingLine quote={quote} />
    </div>
  );
}

/** After "Add to cart": checkout or keep browsing (as the order builder). */
export function AddedSheet({ cart, thumb, onClose }: { cart: CartDto | null; thumb?: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <Sheet
      open={!!cart}
      onClose={onClose}
      title="Added to your cart"
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" fullWidth onClick={onClose}>
            Keep browsing
          </Button>
          <Button fullWidth onClick={() => navigate(useCart.getState().cart?.supplyPrompts.some((p) => p.choice === null) ? '/cart' : '/checkout')}>
            Checkout
          </Button>
        </div>
      }
    >
      <div className="flex items-center gap-4">
        {thumb !== undefined && <LineThumb src={thumb} size="sm" />}
        <p className="flex-1 text-body">
          <CircleCheck aria-hidden className="mr-1.5 inline h-4 w-4 -translate-y-px text-success" />
          {cart ? `${cart.itemCount} ${cart.itemCount === 1 ? 'item' : 'items'} in your cart, ${formatCents(cart.totals.totalBeforeShippingCents)} before shipping.` : ''}
        </p>
      </div>
      <Link to="/cart" className="mt-4 inline-block text-small text-ink underline underline-offset-4">
        View cart
      </Link>
    </Sheet>
  );
}
