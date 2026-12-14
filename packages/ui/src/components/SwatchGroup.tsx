import * as RRadioGroup from '@radix-ui/react-radio-group';
import { Check } from 'lucide-react';
import { contrastRatio } from '../tokens';
import { cn } from '../utils/cn';

export interface Swatch {
  value: string;
  /** Every colour is named (PRD §17): "Dusty rose", "Sage green". Shown as text, not only as a tooltip. */
  name: string;
  /** Hex, e.g. "#C97A7B". */
  hex: `#${string}`;
  disabled?: boolean;
  disabledReason?: string;
}

export interface SwatchGroupProps {
  /** Group label, e.g. "Palette" or "Frame colour". */
  label: string;
  swatches: Swatch[];
  value: string | null;
  onValueChange: (value: string) => void;
  /** grid shows name under each swatch (default) · inline shows only the chosen name beside the label. */
  layout?: 'grid' | 'inline';
  className?: string;
}

/**
 * Named colour swatches on Radix RadioGroup (arrow keys, one tab stop). For palette choice and colour guides.
 * The selected name is always visible text, so colour is never the only cue.
 */
export function SwatchGroup({ label, swatches, value, onValueChange, layout = 'grid', className }: SwatchGroupProps) {
  const chosen = swatches.find((s) => s.value === value);
  return (
    <div className={className}>
      <p className="mb-3 flex items-baseline gap-2 text-eyebrow uppercase text-ink">
        {label}
        {layout === 'inline' && chosen && <span className="text-small normal-case tracking-normal text-ink-muted">{chosen.name}</span>}
      </p>
      <RRadioGroup.Root
        aria-label={label}
        value={value ?? undefined}
        onValueChange={onValueChange}
        className={cn('flex flex-wrap', layout === 'grid' ? 'gap-x-3 gap-y-4' : 'gap-2')}
      >
        {swatches.map((s) => {
          const checkOnDark = contrastRatio(s.hex, '#FFFFFF') >= 3;
          return (
            <RRadioGroup.Item
              key={s.value}
              value={s.value}
              disabled={s.disabled}
              aria-label={s.disabled && s.disabledReason ? `${s.name}, ${s.disabledReason}` : s.name}
              className={cn(
                'group flex flex-col items-center gap-1.5 rounded-[10px] outline-none disabled:cursor-not-allowed disabled:opacity-40',
                layout === 'grid' ? 'w-16' : '',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'relative flex h-11 w-11 items-center justify-center rounded-full shadow-hairline ring-offset-2 ring-offset-bg transition-[box-shadow] duration-base',
                  'group-hover:ring-1 group-hover:ring-ink/30 group-data-[state=checked]:ring-2 group-data-[state=checked]:ring-ink',
                  'group-focus-visible:ring-2 group-focus-visible:ring-focus',
                )}
                style={{ backgroundColor: s.hex }}
              >
                <RRadioGroup.Indicator>
                  <Check className={cn('h-4 w-4', checkOnDark ? 'text-white' : 'text-ink')} strokeWidth={2.5} />
                </RRadioGroup.Indicator>
              </span>
              {layout === 'grid' && <span className="text-center text-micro leading-tight text-ink-muted group-data-[state=checked]:text-ink">{s.name}</span>}
            </RRadioGroup.Item>
          );
        })}
      </RRadioGroup.Root>
    </div>
  );
}
