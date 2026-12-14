import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, CloudOff, SearchX } from 'lucide-react';
import type { DesignSummary } from '@bb/contracts';
import { Badge, Button, Container, DesignTile, DesignTileSkeleton, EmptyState, PriceTag, buttonClasses, cn, focusRing } from '@bb/ui';
import { WishlistButton } from '../wishlist/WishlistButton';

/** Router-aware link for @bb/ui DesignTile. */
export const tileLink = ({ href, className, children }: { href: string; className: string; children: ReactNode }) => (
  <Link to={href} className={className}>
    {children}
  </Link>
);

const DETAIL: Record<string, string> = { simple: 'Simple', medium: 'Medium detail', intricate: 'Intricate' };

export function designAlt(d: Pick<DesignSummary, 'title'>): string {
  return `Line drawing: ${d.title}`;
}

/** "nature-and-sunsets" -> "Nature and sunsets" (tile eyebrow; the summary carries only the slug). */
export function categoryLabel(slug: string | null | undefined): string | undefined {
  if (!slug) return undefined;
  const words = slug.split('-').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Product grid (brand-v2 §8.4). */
export const GRID_CLASS = 'grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-3 lg:gap-x-8 lg:gap-y-14 xl:grid-cols-4';

/**
 * One design tile. Every tile is a 4:5 mat frame, so outlines of either orientation sit like framed prints and the
 * grid stays even (outlines are object-contain inside the mount).
 */
export function DesignCard({ d, eager = false, sizes }: { d: DesignSummary; eager?: boolean; sizes?: string }) {
  const broken = usePreviewBroken(d.previewUrl);
  const src = !d.previewUrl || broken ? PREVIEW_PLACEHOLDER : d.previewUrl;
  return (
    <DesignTile
      key={src}
      title={d.title}
      href={`/designs/${encodeURIComponent(d.slug)}`}
      renderLink={tileLink}
      imageSrc={src}
      imageAlt={src === PREVIEW_PLACEHOLDER ? `Preview coming soon: ${d.title}` : designAlt(d)}
      imageSizes={sizes ?? '(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, 50vw'}
      aspect="portrait"
      frame="mat"
      loading={eager ? 'eager' : 'lazy'}
      eyebrow={categoryLabel(d.categorySlug)}
      price={<PriceTag cents={d.fromPriceCents} prefix="from " size="sm" />}
      meta={DETAIL[d.detailLevel]}
      badges={d.isNew ? <Badge tone="dusk">New</Badge> : undefined}
      action={<WishlistButton designId={d.id} title={d.title} size="sm" />}
    />
  );
}

/**
 * Shown when a design has no preview yet (or it fails to load): a faint pencil sketch of hills and a sun on warm
 * paper, so the grid still reads as framed line art instead of a broken image.
 */
export const PREVIEW_PLACEHOLDER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="#FFFDF9"/><g fill="none" stroke="#24172A" stroke-opacity=".22" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="262" cy="170" r="38"/><path d="M40 330c46-52 86-74 124-66s62 42 98 40 52-38 98-44"/><path d="M40 372c58-30 106-38 150-26s82 30 170 2"/><path d="M40 410c70-14 138-14 204 0s96 8 116 2"/><path d="M96 300l10-26 10 26M110 296l6-16 6 16"/></g><g fill="#C19A57"><rect x="196" y="442" width="8" height="8" transform="rotate(45 200 446)"/></g></svg>`,
  );

function usePreviewBroken(src: string | null | undefined): boolean {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
    if (!src) return;
    let live = true;
    const img = new Image();
    img.onerror = () => live && setBroken(true);
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return broken;
}

export function DesignGrid({
  items,
  dimmed = false,
  label,
  insertAfter,
  insert,
}: {
  items: DesignSummary[];
  dimmed?: boolean;
  label?: string;
  /** One editorial break spanning the grid after this many tiles (brand-v2 §8.4). */
  insertAfter?: number;
  insert?: ReactNode;
}) {
  return (
    <ul aria-label={label} className={cn(GRID_CLASS, 'transition-opacity duration-base', dimmed && 'opacity-50')}>
      {items.map((d, i) => (
        <Fragment key={d.id}>
          {insert && insertAfter !== undefined && i === insertAfter && items.length >= insertAfter + 2 && <li className="col-span-full my-2 lg:my-4">{insert}</li>}
          <li>
            <DesignCard d={d} eager={i < 4} />
          </li>
        </Fragment>
      ))}
    </ul>
  );
}

export function GridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul aria-hidden className={GRID_CLASS}>
      {Array.from({ length: count }, (_, i) => (
        <li key={i}>
          <DesignTileSkeleton />
        </li>
      ))}
    </ul>
  );
}

/** STO-5 error state, copy from docs/design/wireframes. */
export function LoadError({ onRetry, note }: { onRetry: () => void; note?: string }) {
  return (
    <EmptyState
      tone="error"
      icon={<CloudOff aria-hidden className="h-8 w-8" />}
      title="That didn’t load. It’s us, not you."
      description={note}
      action={
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}

/** Retired / unpublished / unknown: one page, no hint which (ia.md "404"). */
export function NotFoundState({ title = 'This scene has moved on.', backHref = '/couples', backLabel = 'Browse couples scenes' }: { title?: string; backHref?: string; backLabel?: string }) {
  return (
    <EmptyState
      icon={<SearchX aria-hidden className="h-8 w-8" />}
      title={title}
      description="It may have been retired, or the link is mistyped."
      action={
        <Link to={backHref} className={buttonClasses({ variant: 'primary' })}>
          {backLabel}
        </Link>
      }
    />
  );
}

export interface Crumb {
  label: string;
  href?: string;
}

/** Full trail on desktop; a single back link on mobile (ia.md §3). */
export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  const parent = [...items].reverse().find((c, i) => i > 0 && c.href) ?? items.find((c) => c.href);
  return (
    <nav aria-label="Breadcrumb" className={cn('text-small text-ink-muted', className)}>
      {parent?.href && (
        <Link to={parent.href} className={cn('inline-flex min-h-tap items-center gap-1 rounded-[4px] hover:text-ink lg:hidden', focusRing)}>
          <ChevronLeft aria-hidden className="h-4 w-4" /> {parent.label}
        </Link>
      )}
      <ol className="hidden items-center gap-2.5 lg:flex">
        <li className="flex items-center gap-2.5">
          <Link to="/" className={cn('rounded-[4px] underline-offset-4 hover:text-ink hover:underline', focusRing)}>
            Home
          </Link>
        </li>
        {items.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex items-center gap-2.5">
            <span aria-hidden className="h-1 w-1 rotate-45 bg-accent" />
            {c.href && i < items.length - 1 ? (
              <Link to={c.href} className={cn('rounded-[4px] underline-offset-4 hover:text-ink hover:underline', focusRing)}>
                {c.label}
              </Link>
            ) : (
              <span aria-current={i === items.length - 1 ? 'page' : undefined} className="text-ink">
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Page wrapper for simple catalog pages. The layout already renders <main id="main">, so this is a div (no nested
 * main landmark). Kids pages use the `kids` theme (brand.md "Kids pages", CAT-7 visual separation).
 */
export function PageShell({
  children,
  busy = false,
  audience,
  size = 'content',
  className,
}: {
  children: ReactNode;
  busy?: boolean;
  audience?: 'couples' | 'kids' | null;
  size?: 'content' | 'wide' | 'reading' | 'narrow';
  className?: string;
}) {
  return (
    <div aria-busy={busy} data-theme={audience === 'kids' ? 'kids' : undefined} className={cn('bg-bg font-body text-ink', className)}>
      <Container size={size} className="py-8 lg:py-14">
        {children}
      </Container>
    </div>
  );
}

/** Sets document.title on the client after navigation (the server already injected it on first load). */
export function useTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (title) document.title = `${title} · Brush and Blush`;
  }, [title]);
}
