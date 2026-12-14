import * as RToggleGroup from '@radix-ui/react-toggle-group';
import type { ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

export interface SegmentedOption {
  value: string;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  /** Accessible name when the label is icon-only, e.g. "Grid view". */
  ariaLabel?: string;
}

export interface SegmentedControlProps {
  /** Accessible name of the group, e.g. "View" or "Size unit". */
  label: string;
  options: SegmentedOption[];
  value: string;
  onValueChange: (value: string) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

/**
 * Single-choice segmented toggle on Radix ToggleGroup: grid/list view, inches/cm, admin queue filters.
 * Not for configurator options (use OptionGroup, which explains disabled choices, CFG-2).
 * An empty selection is not allowed: clicking the active segment keeps it.
 */
export function SegmentedControl({ label, options, value, onValueChange, size = 'md', fullWidth, className }: SegmentedControlProps) {
  return (
    <RToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(v) => v && onValueChange(v)}
      className={cn('inline-flex gap-1 rounded-full bg-surface-2 p-1 shadow-hairline', fullWidth && 'flex w-full', className)}
    >
      {options.map((o) => (
        <RToggleGroup.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          aria-label={o.ariaLabel}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium text-ink-muted',
            'transition-[background-color,color,box-shadow] duration-base ease-out hover:text-ink',
            'data-[state=on]:bg-surface data-[state=on]:text-ink data-[state=on]:shadow-e1',
            'disabled:cursor-not-allowed disabled:opacity-50',
            size === 'md' ? 'min-h-[40px] px-4 text-small' : 'min-h-[32px] px-3 text-micro',
            focusRing,
          )}
        >
          {o.icon && <span aria-hidden className="inline-flex [&>svg]:h-4 [&>svg]:w-4">{o.icon}</span>}
          {o.label}
        </RToggleGroup.Item>
      ))}
    </RToggleGroup.Root>
  );
}
