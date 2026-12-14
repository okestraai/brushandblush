import * as RAccordion from '@radix-ui/react-accordion';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

export interface AccordionItem {
  value: string;
  title: ReactNode;
  content: ReactNode;
}

export interface AccordionProps {
  items: AccordionItem[];
  /** single (default): one open at a time (FAQ). multiple: design page details. */
  type?: 'single' | 'multiple';
  defaultValue?: string[];
  /** Heading level of each trigger, to fit the page outline. */
  headingLevel?: 2 | 3 | 4;
  /** inverse for dusk bands (footer FAQ). */
  tone?: 'default' | 'inverse';
  className?: string;
}

/** Disclosure list on Radix Accordion: FAQ, "What's in the kit", care instructions, admin detail groups. */
export function Accordion({ items, type = 'single', defaultValue, headingLevel = 3, tone = 'default', className }: AccordionProps) {
  const inverse = tone === 'inverse';
  const H = `h${headingLevel}` as 'h2' | 'h3' | 'h4';
  const rootProps =
    type === 'single'
      ? ({ type: 'single', collapsible: true, defaultValue: defaultValue?.[0] } as const)
      : ({ type: 'multiple', defaultValue } as const);
  return (
    <RAccordion.Root {...rootProps} className={cn('border-t', inverse ? 'border-on-dusk/15' : 'border-line', className)}>
      {items.map((it) => (
        <RAccordion.Item key={it.value} value={it.value} className={cn('border-b', inverse ? 'border-on-dusk/15' : 'border-line')}>
          <RAccordion.Header asChild>
            <H className="m-0">
                  <RAccordion.Trigger
                    className={cn(
                      'group flex min-h-[56px] w-full items-center justify-between gap-4 py-4 text-left font-display text-h3 font-normal transition-colors duration-base',
                      inverse ? 'text-on-dusk hover:text-gold-on-dusk' : 'text-ink hover:text-primary',
                      focusRing,
                    )}
                  >
                    {it.title}
                    <Plus
                      aria-hidden
                      strokeWidth={1.5}
                      className="h-5 w-5 shrink-0 transition-transform duration-slow ease-emphasized group-data-[state=open]:rotate-45"
                    />
                  </RAccordion.Trigger>
            </H>
          </RAccordion.Header>
          <RAccordion.Content className="overflow-hidden data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down">
            <div className={cn('max-w-reading pb-5 text-body', inverse ? 'text-on-dusk-muted' : 'text-ink-muted')}>{it.content}</div>
          </RAccordion.Content>
        </RAccordion.Item>
      ))}
    </RAccordion.Root>
  );
}
