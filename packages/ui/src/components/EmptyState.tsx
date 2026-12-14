import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  /** Primary action, usually a <Button> or a link styled with buttonClasses(). */
  action?: ReactNode;
  secondaryAction?: ReactNode;
  /** error adds role="alert" so the failure is announced. */
  tone?: 'default' | 'error';
  headingLevel?: 2 | 3;
  className?: string;
}

/** Empty and error states for every list and page (STO-5). Copy lives in docs/design/flows. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  tone = 'default',
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cn('mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-14 text-center sm:py-20', className)}
    >
      {icon && (
        <span
          aria-hidden
          className={cn(
            'relative mb-2 flex h-20 w-20 items-center justify-center rounded-full [&>svg]:h-8 [&>svg]:w-8 [&>svg]:stroke-[1.5]',
            'after:absolute after:-inset-2 after:rounded-full after:border after:border-accent/50',
            tone === 'error' ? 'bg-surface-2 text-danger' : 'bg-primary-soft/70 text-primary',
          )}
        >
          {icon}
        </span>
      )}
      <Heading className="text-balance font-display text-h2 font-normal text-ink">{title}</Heading>
      {description && <p className="text-pretty text-body text-ink-muted">{description}</p>}
      {(action || secondaryAction) && (
        <div className="mt-4 flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:items-center">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
