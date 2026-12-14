import { ImageOff } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '../utils/cn';

export type ImageAspect = 'portrait' | 'landscape' | 'square' | 'print' | 'wide' | 'cinema' | 'hero';

export interface ImageFrameProps {
  src?: string;
  /** Required. Plain description of what is shown (NFR-3). Use "" only for purely decorative images. */
  alt: string;
  srcSet?: string;
  sizes?: string;
  /**
   * portrait 4:5 (tiles, editorial) · print 3:4 (outline sheets) · square · landscape 5:4 · wide 16:9 (bands) ·
   * cinema 21:9 (desktop hero strip) · hero 4:5 on phones, 5:4 from lg.
   */
  aspect?: ImageAspect;
  /**
   * plain rounded image · mat warm-white mount inside a parchment frame (line art, outlines) ·
   * arch arched top (hero portraits, about pages: one per page) · bleed no radius (full-bleed bands).
   */
  frame?: 'plain' | 'mat' | 'arch' | 'bleed';
  /** Soft frame shadow that lifts the image off the page. */
  elevated?: boolean;
  /** Slow zoom on hover of the closest `group` ancestor or the frame itself. */
  zoomOnHover?: boolean;
  /** Dark gradient at the bottom for overlaid text (use cream text on it). */
  scrim?: boolean;
  /** Content laid over the image, e.g. badges top-left or a caption on the scrim. */
  overlay?: ReactNode;
  /** Visible caption under the image: small, muted, sentence case. */
  caption?: ReactNode;
  loading?: 'lazy' | 'eager';
  /** Hero images above the fold: fetchpriority high. */
  priority?: boolean;
  className?: string;
  imgClassName?: string;
}

export const imageAspectClass: Record<ImageAspect, string> = {
  portrait: 'aspect-portrait',
  landscape: 'aspect-landscape',
  square: 'aspect-square',
  print: 'aspect-print',
  wide: 'aspect-wide',
  cinema: 'aspect-cinema',
  hero: 'aspect-portrait lg:aspect-landscape',
};

const frames = {
  plain: 'rounded-image',
  mat: 'rounded-image bg-surface-2 p-[7%] shadow-hairline',
  arch: 'rounded-t-full rounded-b-image',
  bleed: 'rounded-none',
};

/** Editorial image with consistent framing, a parchment placeholder while loading, and a graceful failure state. */
export function ImageFrame({
  src,
  alt,
  srcSet,
  sizes,
  aspect = 'portrait',
  frame = 'plain',
  elevated = false,
  zoomOnHover = false,
  scrim = false,
  overlay,
  caption,
  loading = 'lazy',
  priority = false,
  className,
  imgClassName,
}: ImageFrameProps) {
  const [failed, setFailed] = useState(false);
  const mat = frame === 'mat';
  const box = (
    <div
      className={cn(
        'group/frame relative isolate overflow-hidden bg-surface-2',
        imageAspectClass[aspect],
        frames[frame],
        elevated && 'shadow-frame',
      )}
    >
      <div className={cn('relative h-full w-full overflow-hidden', mat && 'rounded-[4px] bg-surface shadow-e1')}>
        {src && !failed ? (
          <img
            src={src}
            srcSet={srcSet}
            sizes={sizes}
            alt={alt}
            loading={priority ? 'eager' : loading}
            decoding="async"
            {...(priority ? { fetchpriority: 'high' } : {})}
            onError={() => setFailed(true)}
            className={cn(
              'h-full w-full',
              mat ? 'object-contain' : 'object-cover',
              zoomOnHover &&
                'transition-transform duration-slower ease-emphasized group-hover:scale-[1.04] group-hover/frame:scale-[1.04] motion-reduce:transform-none',
              imgClassName,
            )}
          />
        ) : (
          <span
            role={alt ? 'img' : undefined}
            aria-label={alt ? (failed ? 'Image unavailable' : alt) : undefined}
            className="flex h-full w-full items-center justify-center text-ink-muted"
          >
            <ImageOff aria-hidden className="h-6 w-6" strokeWidth={1.5} />
          </span>
        )}
      </div>
      {scrim && <div aria-hidden className="pointer-events-none absolute inset-0 bg-image-scrim" />}
      {overlay && <div className="absolute inset-0">{overlay}</div>}
    </div>
  );
  if (!caption) return <div className={className}>{box}</div>;
  return (
    <figure className={className}>
      {box}
      <figcaption className="mt-3 text-small text-ink-muted">{caption}</figcaption>
    </figure>
  );
}
