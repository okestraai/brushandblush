import useEmblaCarousel from 'embla-carousel-react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Children, useCallback, useEffect, useState, type ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';
import { IconButton } from './IconButton';

export interface CarouselProps {
  /** One child per slide. */
  children: ReactNode;
  /** Accessible name, e.g. "Featured couples designs". */
  label: string;
  /**
   * Slide width. rail (default) peeks the next card: 78% on phones, 1/2 at sm, 1/3 at lg, 1/4 at xl.
   * hero: one full-width slide (hero/featured band). Or pass your own basis classes via `slideClassName`.
   */
  variant?: 'rail' | 'hero';
  slideClassName?: string;
  /** Arrows (desktop) — default true for rail. */
  arrows?: boolean;
  /** Dot pagination — default true for hero. */
  dots?: boolean;
  loop?: boolean;
  /** Toolbar slot rendered beside the arrows, e.g. a SectionHeader action link. */
  toolbar?: ReactNode;
  /** inverse on dusk bands. */
  tone?: 'default' | 'inverse';
  className?: string;
}

const basis = {
  rail: 'basis-[78%] sm:basis-1/2 lg:basis-1/3 xl:basis-1/4',
  hero: 'basis-full',
};

/**
 * Embla carousel with WAI-ARIA carousel semantics: a labelled region, slides as groups "3 of 8", real buttons.
 * Swipe on touch, trackpad drag on desktop, no autoplay (WCAG 2.2.2: nothing moves on its own).
 */
export function Carousel({
  children,
  label,
  variant = 'rail',
  slideClassName,
  arrows,
  dots,
  loop = false,
  toolbar,
  tone = 'default',
  className,
}: CarouselProps) {
  const [viewportRef, api] = useEmblaCarousel({ align: 'start', loop, containScroll: 'trimSnaps', skipSnaps: false });
  const [selected, setSelected] = useState(0);
  const [snaps, setSnaps] = useState<number[]>([]);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const slides = Children.toArray(children);
  const showArrows = arrows ?? variant === 'rail';
  const showDots = dots ?? variant === 'hero';
  const inverse = tone === 'inverse';

  const sync = useCallback(() => {
    if (!api) return;
    setSelected(api.selectedScrollSnap());
    setSnaps(api.scrollSnapList());
    setCanPrev(api.canScrollPrev());
    setCanNext(api.canScrollNext());
  }, [api]);

  useEffect(() => {
    if (!api) return;
    sync();
    api.on('select', sync).on('reInit', sync);
    return () => {
      api.off('select', sync).off('reInit', sync);
    };
  }, [api, sync]);

  return (
    <section aria-roledescription="carousel" aria-label={label} className={cn('relative', className)}>
      {(showArrows || toolbar) && (
        <div className="mb-5 flex items-center justify-end gap-2">
          {toolbar && <div className="mr-auto">{toolbar}</div>}
          {showArrows && (
            <div className="hidden gap-2 md:flex">
              <IconButton
                label="Previous slides"
                icon={<ArrowLeft strokeWidth={1.5} />}
                variant={inverse ? 'inverse' : 'secondary'}
                disabled={!canPrev}
                onClick={() => api?.scrollPrev()}
              />
              <IconButton
                label="Next slides"
                icon={<ArrowRight strokeWidth={1.5} />}
                variant={inverse ? 'inverse' : 'secondary'}
                disabled={!canNext}
                onClick={() => api?.scrollNext()}
              />
            </div>
          )}
        </div>
      )}
      <div ref={viewportRef} className="overflow-hidden">
        <div className={cn('flex touch-pan-y', variant === 'rail' ? '-ml-4 sm:-ml-6' : '')}>
          {slides.map((slide, i) => (
            <div
              key={i}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${slides.length}`}
              className={cn('min-w-0 shrink-0 grow-0', variant === 'rail' && 'pl-4 sm:pl-6', slideClassName ?? basis[variant])}
            >
              {slide}
            </div>
          ))}
        </div>
      </div>
      {showDots && snaps.length > 1 && (
        <div className="mt-6 flex justify-center gap-1">
          {snaps.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              aria-current={i === selected ? 'true' : undefined}
              onClick={() => api?.scrollTo(i)}
              className={cn('group flex h-6 items-center justify-center px-1', focusRing, 'rounded-full')}
            >
              <span
                aria-hidden
                className={cn(
                  'block h-1.5 rounded-full transition-[width,background-color] duration-slow ease-emphasized',
                  i === selected ? 'w-6' : 'w-1.5',
                  inverse
                    ? i === selected ? 'bg-gold-on-dusk' : 'bg-on-dusk/35 group-hover:bg-on-dusk/60'
                    : i === selected ? 'bg-ink' : 'bg-ink/25 group-hover:bg-ink/50',
                )}
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
