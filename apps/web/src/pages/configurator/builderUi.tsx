import type { ReactNode } from 'react';
import { Check, ChevronDown, Droplet, Frame, Highlighter, Package, Paintbrush, Palette, Pencil, PencilLine, Shirt, Sparkles, SquareDashed } from 'lucide-react';
import type { CartLine } from '@bb/contracts';
import { ImageFrame, cn, formatCents } from '@bb/ui';

/*
 * Local presentation pieces for the order builder, cart and checkout (visual only; no data or pricing logic).
 * Candidates for @bb/ui are listed in tasks/todo.md ("frontend: commerce v2").
 */

/* ── Step navigation ─────────────────────────────────────────────────────────────────────────── */

export interface StepNavProps {
  steps: ReadonlyArray<{ id: string; label: string }>;
  current: number;
  onSelect: (id: string) => void;
}

/**
 * Interactive progress for the order builder: numbered Fraunces discs joined by a gold rule, the current step
 * emphasised. Every step is a real button (steps are deep-linkable and optional). Labels sit under the discs
 * from `sm` up; on phones the step heading below names the current step, and each button keeps its label for
 * screen readers.
 */
export function StepNav({ steps, current, onSelect }: StepNavProps) {
  return (
    <nav aria-label="Order steps">
      <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((s, i) => {
          const done = i < current;
          const isCurrent = i === current;
          return (
            <li key={s.id} className="relative flex justify-center">
              {i > 0 && (
                <span
                  aria-hidden
                  className={cn('absolute right-1/2 top-[22px] h-px w-full -translate-y-1/2', i <= current ? 'bg-accent' : 'bg-line')}
                />
              )}
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                aria-current={isCurrent ? 'step' : undefined}
                className="group relative z-[1] flex min-h-tap flex-col items-center gap-2 rounded-field px-1 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex h-11 w-11 items-center justify-center rounded-full font-display text-[1.0625rem] transition-[background-color,box-shadow,color,border-color] duration-base ease-out',
                    isCurrent && 'bg-primary text-primary-ink shadow-e2 ring-4 ring-primary/15',
                    done && 'border border-accent bg-surface text-ink group-hover:bg-accent-soft',
                    !done && !isCurrent && 'border border-line-strong bg-surface text-ink-muted group-hover:border-ink group-hover:text-ink',
                  )}
                >
                  {done ? <Check className="h-4 w-4" strokeWidth={2.25} /> : i + 1}
                </span>
                <span
                  className={cn(
                    'sr-only text-balance text-center text-micro leading-tight sm:not-sr-only sm:max-w-[7.5rem]',
                    isCurrent ? 'font-semibold text-ink' : done ? 'text-ink' : 'text-ink-muted',
                  )}
                >
                  {s.label}
                  {done && <span className="sr-only"> (done)</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ── Size glyph ───────────────────────────────────────────────────────────────────────────────── */

const DIMS = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i;

export function parseSize(label: string): { w: number; h: number } | null {
  const m = DIMS.exec(label);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

/** "8 x 10 in" -> "8 × 10 in" (typographic times sign; the value is unchanged). */
export const prettySize = (label: string) => label.replace(/(\d)\s*x\s*(\d)/gi, '$1 × $2');

/**
 * A sheet drawn to scale against the largest size on offer, so 5 × 7 reads small and 16 × 20 large.
 * `landscape` turns the sheet (prints follow the art's orientation).
 */
export function SizeGlyph({ label, maxInches, landscape = false }: { label: string; maxInches: number; landscape?: boolean }) {
  const d = parseSize(label);
  const box = 48;
  if (!d) return <span aria-hidden className="block h-12" />;
  const long = Math.max(d.w, d.h);
  const short = Math.min(d.w, d.h);
  const scale = box / Math.max(maxInches, long);
  const L = Math.max(10, Math.round(long * scale));
  const S = Math.max(8, Math.round(short * scale));
  const [w, h] = landscape ? [L, S] : [S, L];
  return (
    <span aria-hidden className="flex h-12 w-14 items-end justify-start">
      <span
        className="block rounded-[2px] border border-ink/50 bg-surface-2 shadow-e1 transition-colors duration-base group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary-soft"
        style={{ width: w, height: h }}
      />
    </span>
  );
}

/* ── Icons for mediums and extras (decorative) ───────────────────────────────────────────────── */

export function mediumIcon(name: string, className?: string): ReactNode {
  const n = name.toLowerCase();
  if (n.includes('watercolour') || n.includes('watercolor')) return <Droplet className={className} />;
  if (n.includes('acrylic')) return <Paintbrush className={className} />;
  if (n.includes('marker')) return <Highlighter className={className} />;
  if (n.includes('crayon')) return <PencilLine className={className} />;
  if (n.includes('pencil')) return <Pencil className={className} />;
  return <Palette className={className} />;
}

export function addOnIcon(name: string, group?: 'frame' | 'extra'): ReactNode {
  const n = name.toLowerCase();
  if (group === 'frame' || n.includes('frame')) return <Frame />;
  if (n.includes('brush')) return <Paintbrush />;
  if (n.includes('apron')) return <Shirt />;
  if (n.includes('table') || n.includes('cover')) return <SquareDashed />;
  if (n.includes('supply') || n.includes('set')) return <Package />;
  return <Sparkles />;
}

/** Icon disc: blush ground, rosewood glyph. */
export function IconDisc({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span aria-hidden className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary [&>svg]:h-[18px] [&>svg]:w-[18px]', className)}>
      {children}
    </span>
  );
}

/* ── Thumbnails, extras, breakdown ───────────────────────────────────────────────────────────── */

/** Small matted thumbnail for a cart or order line (decorative: the title names the design). */
export function LineThumb({ src, size = 'md', className }: { src: string | null | undefined; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const w = size === 'sm' ? 'w-14' : size === 'lg' ? 'w-24 sm:w-28' : 'w-[4.5rem]';
  return <ImageFrame src={src ?? undefined} alt="" aspect="portrait" frame="mat" className={cn('shrink-0', w, className)} imgClassName="object-contain" />;
}

/** Extras on a line, one per row with quantity and price (server cents). */
export function LineExtrasList({ line, className }: { line: Pick<CartLine, 'addOns' | 'extraSupplySets'>; className?: string }) {
  if (line.addOns.length === 0 && line.extraSupplySets === 0) return null;
  return (
    <ul aria-label="Extras" className={cn('space-y-1 text-small', className)}>
      {line.extraSupplySets > 0 && (
        <li className="flex items-center gap-2 text-ink">
          <span aria-hidden className="h-1 w-1 rounded-full bg-accent" />
          {line.extraSupplySets} extra supply {line.extraSupplySets === 1 ? 'set' : 'sets'}
        </li>
      )}
      {line.addOns.map((a) => (
        <li key={a.id} className="flex items-center gap-2 text-ink">
          <span aria-hidden className="h-1 w-1 rounded-full bg-accent" />
          <span className="min-w-0 flex-1">
            {a.name}
            {a.qty > 1 && <span className="text-ink-muted"> × {a.qty}</span>}
          </span>
          <span className="tabular-nums text-ink-muted">{formatCents(a.totalCents)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A quiet native disclosure (keeps <details> semantics) with a rotating chevron. */
export function Disclosure({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  return (
    <details className={cn('group/disc', className)}>
      <summary className="inline-flex min-h-[36px] cursor-pointer list-none items-center gap-1.5 rounded-[8px] text-small font-medium text-ink-muted outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-bg [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown aria-hidden className="h-4 w-4 transition-transform duration-base group-open/disc:rotate-180" />
      </summary>
      <div className="pb-1 pt-2">{children}</div>
    </details>
  );
}

/* ── Summary rows ────────────────────────────────────────────────────────────────────────────── */

export function SummaryRow({ label, children, muted, className }: { label: ReactNode; children: ReactNode; muted?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4', muted ? 'text-small text-ink-muted' : 'text-body text-ink', className)}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

export const signedCents = (cents: number) => (cents < 0 ? `−${formatCents(-cents)}` : formatCents(cents));

/* ── Form field (checkout, promo) ────────────────────────────────────────────────────────────── */

export const inputClasses =
  'block min-h-[48px] w-full rounded-field border border-line-strong bg-surface px-4 text-body text-ink shadow-e1 placeholder:text-ink-muted/70 transition-[border-color,box-shadow] duration-base hover:border-ink-muted focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-bg';
