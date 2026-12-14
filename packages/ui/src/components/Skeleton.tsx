import { cn } from '../utils/cn';

export interface SkeletonProps {
  shape?: 'rect' | 'text' | 'circle';
  /** For shape="text": number of lines; the last is shorter. */
  lines?: number;
  className?: string;
}

/**
 * Loading placeholder (STO-5). Always aria-hidden: put aria-busy="true" and a visually hidden
 * "Loading designs…" on the region that is loading.
 */
export function Skeleton({ shape = 'rect', lines = 1, className }: SkeletonProps) {
  // Warm shimmer: parchment with a soft ivory sweep. Static parchment under reduced motion.
  const base =
    'animate-shimmer bg-surface-2 bg-[linear-gradient(90deg,rgb(var(--bb-color-surface-2))_0%,rgb(var(--bb-color-surface-3))_40%,rgb(var(--bb-color-surface-2))_80%)] bg-[length:200%_100%] motion-reduce:animate-none';
  if (shape === 'text') {
    return (
      <span aria-hidden className={cn('flex flex-col gap-2', className)}>
        {Array.from({ length: lines }, (_, i) => (
          <span key={i} className={cn(base, 'block h-3.5 rounded-full', i === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')} />
        ))}
      </span>
    );
  }
  return <span aria-hidden className={cn(base, 'block', shape === 'circle' ? 'rounded-full' : 'rounded-image', className)} />;
}

/** Placeholder matching DesignTile's grid layout. */
export function DesignTileSkeleton({ aspect = 'portrait' }: { aspect?: 'portrait' | 'landscape' | 'square' }) {
  return (
    <span aria-hidden className="flex flex-col gap-3.5">
      <Skeleton className={aspectClass[aspect]} />
      <span className="flex flex-col gap-2 px-0.5">
        <Skeleton className="h-2.5 w-16 rounded-full" />
        <Skeleton shape="text" lines={2} />
      </span>
    </span>
  );
}

export const aspectClass = { portrait: 'aspect-[4/5]', landscape: 'aspect-[5/4]', square: 'aspect-square' } as const;
