import { Eye, EyeOff, ImageOff } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';
import { aspectClass } from './Skeleton';

export interface DesignTileLinkProps {
  href: string;
  className: string;
  children: ReactNode;
}

export interface DesignTileProps {
  title: string;
  /** Design page URL. Omit for a non-link tile (e.g. inside a cart line that has its own links). */
  href?: string;
  /** Plug in a router link: `renderLink={(p) => <Link to={p.href} className={p.className}>{p.children}</Link>}`. */
  renderLink?: (props: DesignTileLinkProps) => ReactNode;
  imageSrc?: string;
  /** Required. Describe the scene plainly: "Outline of a couple walking on a pier at sunset". */
  imageAlt: string;
  /** Responsive sources (NFR-2). */
  imageSrcSet?: string;
  imageSizes?: string;
  aspect?: 'portrait' | 'landscape' | 'square';
  /** grid: listing tile. compact: 72px thumbnail beside the text (cart lines, order history). */
  layout?: 'grid' | 'compact';
  /** Usually <PriceTag prefix="From" cents={…} size="sm" />. */
  price?: ReactNode;
  /** Secondary line, e.g. "8×10 · Watercolour · Full kit". */
  meta?: ReactNode;
  /** Top-left badges, e.g. <Badge>New</Badge>. */
  badges?: ReactNode;
  /**
   * Top-right action outside the link, e.g. the wishlist heart <IconButton label="Save Sunset pier walk to wishlist" pressed …/>
   * (CAT-9). Rendered as a sibling of the link so the button never nests inside an anchor. Grid layout only.
   */
  action?: ReactNode;
  /** Load eagerly only for the first row above the fold (LCP, NFR-1). */
  loading?: 'lazy' | 'eager';
  /**
   * Optional discretion mode (not used in the MVP; kept for later). "discreet" blurs the image
   * and shows `neutralTitle` until the shopper taps "Tap to show". Reveal is per tile and per
   * mount: it is never persisted. Only for images the viewer is entitled to see: never use CSS
   * blur to hide content a session must not receive.
   */
  blur?: 'none' | 'discreet';
  neutralTitle?: string;
  revealLabel?: string;
  hideLabel?: string;
  onReveal?: () => void;
  className?: string;
}

export function DesignTile({
  title,
  href,
  renderLink,
  imageSrc,
  imageAlt,
  imageSrcSet,
  imageSizes,
  aspect = 'portrait',
  layout = 'grid',
  price,
  meta,
  badges,
  action,
  loading = 'lazy',
  blur = 'none',
  neutralTitle = 'Design hidden',
  revealLabel = 'Tap to show',
  hideLabel = 'Hide',
  onReveal,
  className,
}: DesignTileProps) {
  const [revealed, setRevealed] = useState(false);
  const [failed, setFailed] = useState(false);
  const hideRef = useRef<HTMLButtonElement>(null);
  const revealRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<'hide' | 'reveal' | null>(null);

  const hidden = blur === 'discreet' && !revealed;
  const shownTitle = hidden ? neutralTitle : title;
  const compact = layout === 'compact';

  useEffect(() => {
    if (focusAfter.current === 'hide') hideRef.current?.focus();
    if (focusAfter.current === 'reveal') revealRef.current?.focus();
    focusAfter.current = null;
  }, [revealed]);

  const reveal = () => {
    focusAfter.current = 'hide';
    setRevealed(true);
    onReveal?.();
  };
  const conceal = () => {
    focusAfter.current = 'reveal';
    setRevealed(false);
  };

  const image = (
    <span
      className={cn(
        'relative block overflow-hidden rounded-card bg-surface-2',
        compact ? 'h-[72px] w-[72px] shrink-0' : aspectClass[aspect],
      )}
    >
      {imageSrc && !failed ? (
        <img
          src={imageSrc}
          srcSet={imageSrcSet}
          sizes={imageSizes}
          alt={imageAlt}
          loading={loading}
          decoding="async"
          onError={() => setFailed(true)}
          className={cn(
            'h-full w-full object-cover transition-[filter,transform] duration-base',
            hidden && 'scale-110 blur-xl',
          )}
        />
      ) : (
        <span role="img" aria-label={failed ? 'Preview unavailable' : imageAlt} className="flex h-full w-full flex-col items-center justify-center gap-1 text-ink-muted">
          <ImageOff aria-hidden className="h-6 w-6" />
          {!compact && failed && <span className="text-micro">Preview unavailable</span>}
        </span>
      )}
      {badges && !compact && <span className="absolute left-2 top-2 flex gap-1">{badges}</span>}
    </span>
  );

  const text = (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className={cn('text-small font-medium text-ink', compact ? 'line-clamp-2' : 'line-clamp-1')}>{shownTitle}</span>
      {meta && <span className="text-micro text-ink-muted">{meta}</span>}
      {price && <span>{price}</span>}
    </span>
  );

  const body = (
    <>
      {image}
      {text}
    </>
  );
  const bodyClass = cn('flex rounded-card', compact ? 'flex-row items-start gap-3' : 'flex-col gap-2');

  // While hidden, the image must not act as a link: a tap reveals instead of navigating.
  const linkable = href && !hidden;
  const linkClass = cn(bodyClass, focusRing);

  return (
    <div className={cn('relative', className)} data-blur={blur} data-revealed={blur === 'discreet' ? revealed : undefined}>
      {linkable ? (
        renderLink ? (
          renderLink({ href, className: linkClass, children: body })
        ) : (
          <a href={href} className={linkClass}>
            {body}
          </a>
        )
      ) : (
        <div className={bodyClass}>{body}</div>
      )}

      {action && !compact && blur !== 'discreet' && <span className="absolute right-1 top-1 z-[1] rounded-full bg-surface/90">{action}</span>}

      {blur === 'discreet' &&
        (hidden ? (
          <button
            ref={revealRef}
            type="button"
            onClick={reveal}
            className={cn(
              'absolute inline-flex items-center justify-center gap-1.5 rounded-control bg-surface/90 text-small font-medium text-ink shadow-card',
              compact ? 'left-0 top-0 h-[72px] w-[72px] flex-col text-micro' : 'inset-x-2 top-2 min-h-tap px-3',
              focusRing,
            )}
          >
            <Eye aria-hidden className="h-4 w-4" />
            {revealLabel}
          </button>
        ) : (
          <button
            ref={hideRef}
            type="button"
            onClick={conceal}
            aria-label={`${hideLabel} ${title}`}
            className={cn(
              'absolute inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface/90 text-ink shadow-card',
              compact ? 'left-[44px] top-[44px] h-7 w-7' : 'right-2 top-2',
              focusRing,
            )}
          >
            <EyeOff aria-hidden className="h-4 w-4" />
          </button>
        ))}
    </div>
  );
}
