import { Star } from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '../utils/cn';

/**
 * StarRating (CAT-10). Display mode (no `onChange`): five stars with a partial fill and a text equivalent,
 * "4.6 out of 5 stars". Input mode (`onChange`): a radio group of five stars, arrow keys move, each option named
 * "4 stars: Really liked it", and the chosen meaning shown as visible text.
 *
 * Stars use `warning` (ochre, ≥ 3:1 as a graphic on surface) and always sit beside a number or label, so meaning
 * never depends on colour or shape alone.
 *
 * Spec: docs/design/flows/reviews-and-wishlists.md A1, A2.
 */
export const STAR_LABELS = ["Didn't like it", 'It was OK', 'Liked it', 'Really liked it', 'Loved it'] as const;

export interface StarRatingProps {
  /** 0–5; decimals allowed in display mode. Null in input mode = nothing chosen yet. */
  value: number | null;
  onChange?: (value: number) => void;
  /** Input mode legend. */
  legend?: string;
  labels?: readonly string[];
  size?: 'sm' | 'md' | 'lg';
  error?: string;
  name?: string;
  className?: string;
}

const sizes = { sm: 'h-4 w-4', md: 'h-5 w-5', lg: 'h-8 w-8' };

export function StarRating({ value, onChange, legend = 'Your rating', labels = STAR_LABELS, size = 'md', error, name, className }: StarRatingProps) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);

  if (!onChange) {
    const v = Math.max(0, Math.min(5, value ?? 0));
    const text = `${Number.isInteger(v) ? v : v.toFixed(1)} out of 5 stars`;
    return (
      <span role="img" aria-label={text} className={cn('inline-flex items-center gap-0.5', className)}>
        {[0, 1, 2, 3, 4].map((i) => {
          const fill = Math.max(0, Math.min(1, v - i));
          return (
            <span key={i} aria-hidden className={cn('relative inline-block', sizes[size])}>
              <Star className={cn('absolute inset-0 text-line-strong', sizes[size])} />
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={cn('fill-warning text-warning', sizes[size])} />
              </span>
            </span>
          );
        })}
      </span>
    );
  }

  const groupName = name ?? `stars-${id}`;
  const shown = hover ?? value;
  return (
    <fieldset className={className} aria-describedby={error ? `${groupName}-err` : undefined} aria-invalid={error ? true : undefined}>
      <legend className="text-small font-semibold text-ink">{legend}</legend>
      <div className="mt-1 flex items-center gap-1" onMouseLeave={() => setHover(null)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer rounded-full p-1.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus" onMouseEnter={() => setHover(n)}>
            <input
              type="radio"
              className="sr-only"
              name={groupName}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              aria-label={`${n} ${n === 1 ? 'star' : 'stars'}: ${labels[n - 1]}`}
            />
            <Star aria-hidden className={cn(sizes.lg, shown !== null && n <= shown ? 'fill-warning text-warning' : 'text-line-strong')} />
          </label>
        ))}
        <span className="ml-2 text-small text-ink" aria-hidden>
          {shown ? `${shown} ${shown === 1 ? 'star' : 'stars'}: ${labels[shown - 1]}` : ''}
        </span>
      </div>
      {error && (
        <p id={`${groupName}-err`} role="alert" className="mt-1 text-small text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
