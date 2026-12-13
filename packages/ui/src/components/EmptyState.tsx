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
      className={cn('mx-auto flex max-w-sm flex-col items-center gap-3 px-4 py-10 text-center', className)}
    >
      {icon && (
        <span
          aria-hidden
          className={cn(
            'flex h-14 w-14 items-center justify-center rounded-full [&>svg]:h-7 [&>svg]:w-7',
            tone === 'error' ? 'bg-surface-2 text-danger' : 'bg-primary-soft text-ink',
          )}
        >
          {icon}
        </span>
      )}
      <Heading className="font-display text-h2 text-ink">{title}</Heading>
      {description && <p className="text-body text-ink-muted">{description}</p>}
      {(action || secondaryAction) && (
        <div className="mt-2 flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:items-center">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
