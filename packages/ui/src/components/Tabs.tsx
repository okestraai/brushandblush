import * as RTabs from '@radix-ui/react-tabs';
import type { ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

export interface TabItem {
  value: string;
  label: ReactNode;
  /** e.g. a count: "Reviews (24)". Put the number in the label text too if it matters. */
  addon?: ReactNode;
  content: ReactNode;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Accessible name for the tab list, e.g. "Design details". */
  label: string;
  /**
   * underline (default) editorial tabs with a rosewood underline: design page (Details · What's in the kit · Reviews).
   * pill segmented tabs on a parchment track: account sections, admin views.
   */
  variant?: 'underline' | 'pill';
  className?: string;
  listClassName?: string;
}

/** Tabs on Radix: arrow-key navigation, roving focus, aria-selected/controls wired. */
export function Tabs({ items, value, defaultValue, onValueChange, label, variant = 'underline', className, listClassName }: TabsProps) {
  const underline = variant === 'underline';
  return (
    <RTabs.Root value={value} defaultValue={defaultValue ?? items[0]?.value} onValueChange={onValueChange} className={className}>
      <RTabs.List
        aria-label={label}
        className={cn(
          'flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          underline ? 'gap-6 border-b border-line sm:gap-8' : 'inline-flex gap-1 rounded-full bg-surface-2 p-1',
          listClassName,
        )}
      >
        {items.map((t) => (
          <RTabs.Trigger
            key={t.value}
            value={t.value}
            disabled={t.disabled}
            className={cn(
              'inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-small font-medium transition-[color,background-color,box-shadow,border-color] duration-base ease-out',
              'disabled:cursor-not-allowed disabled:opacity-50',
              underline
                ? '-mb-px min-h-tap border-b-2 border-transparent text-ink-muted hover:text-ink data-[state=active]:border-primary data-[state=active]:text-ink'
                : 'min-h-[40px] rounded-full px-4 text-ink-muted hover:text-ink data-[state=active]:bg-surface data-[state=active]:text-ink data-[state=active]:shadow-e1',
              focusRing,
            )}
          >
            {t.label}
            {t.addon}
          </RTabs.Trigger>
        ))}
      </RTabs.List>
      {items.map((t) => (
        <RTabs.Content key={t.value} value={t.value} className={cn('pt-6 data-[state=active]:animate-fade-in', focusRing)}>
          {t.content}
        </RTabs.Content>
      ))}
    </RTabs.Root>
  );
}
