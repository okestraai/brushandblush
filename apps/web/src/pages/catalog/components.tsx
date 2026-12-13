import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, CloudOff, SearchX } from 'lucide-react';
import type { DesignSummary } from '@bb/contracts';
import { Badge, Button, DesignTile, DesignTileSkeleton, EmptyState, PriceTag, buttonClasses } from '@bb/ui';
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

export function DesignGrid({ items, dimmed = false, label }: { items: DesignSummary[]; dimmed?: boolean; label?: string }) {
  return (
    <ul aria-label={label} className={`grid grid-cols-2 gap-4 lg:grid-cols-4 transition-opacity ${dimmed ? 'opacity-50' : ''}`}>
      {items.map((d, i) => (
        <li key={d.id}>
          <DesignTile
            title={d.title}
            href={`/designs/${encodeURIComponent(d.slug)}`}
            renderLink={tileLink}
            imageSrc={d.previewUrl ?? undefined}
            imageAlt={designAlt(d)}
            aspect={d.orientation}
            loading={i < 4 ? 'eager' : 'lazy'}
            price={<PriceTag cents={d.fromPriceCents} prefix="from " size="sm" />}
            meta={DETAIL[d.detailLevel]}
            badges={d.isNew ? <Badge tone="accent">New</Badge> : undefined}
            action={<WishlistButton designId={d.id} title={d.title} size="sm" />}
          />
        </li>
      ))}
    </ul>
  );
}

export function GridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul aria-hidden className="grid grid-cols-2 gap-4 lg:grid-cols-4">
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
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  const parent = [...items].reverse().find((c, i) => i > 0 && c.href) ?? items.find((c) => c.href);
  return (
    <nav aria-label="Breadcrumb" className="text-small text-ink-muted">
      {parent?.href && (
        <Link to={parent.href} className="inline-flex items-center gap-1 lg:hidden min-h-tap">
          <ChevronLeft aria-hidden className="h-4 w-4" /> {parent.label}
        </Link>
      )}
      <ol className="hidden lg:flex items-center gap-2">
        {items.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden>/</span>}
            {c.href && i < items.length - 1 ? (
              <Link to={c.href} className="hover:text-ink underline-offset-2 hover:underline">
                {c.label}
              </Link>
            ) : (
              <span aria-current={i === items.length - 1 ? 'page' : undefined}>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Kids pages use the `kids` theme (brand.md "Kids pages", CAT-7 visual separation). */
export function PageShell({ children, busy = false, audience }: { children: ReactNode; busy?: boolean; audience?: 'couples' | 'kids' | null }) {
  return (
    <main id="main" aria-busy={busy} data-theme={audience === 'kids' ? 'kids' : undefined} className="mx-auto w-full max-w-6xl px-4 py-6 lg:py-10 bg-bg text-ink font-body">
      {children}
    </main>
  );
}

/** Sets document.title on the client after navigation (the server already injected it on first load). */
export function useTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (title) document.title = `${title} · Brush and Blush`;
  }, [title]);
}
