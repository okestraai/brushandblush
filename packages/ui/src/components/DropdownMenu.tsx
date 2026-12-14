import * as RMenu from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export type DropdownMenuEntry =
  | { type?: 'item'; label: ReactNode; onSelect: () => void; icon?: ReactNode; disabled?: boolean; danger?: boolean; shortcut?: string }
  | { type: 'separator' }
  | { type: 'label'; label: ReactNode };

export interface DropdownMenuProps {
  /** A single focusable element, e.g. <IconButton label="More actions for order 1042" icon={<MoreHorizontal />} />. */
  trigger: ReactNode;
  items: DropdownMenuEntry[];
  align?: 'start' | 'center' | 'end';
  className?: string;
}

/** Action menu on Radix: account menu in the header, row actions in admin tables, sort menus. */
export function DropdownMenu({ trigger, items, align = 'end', className }: DropdownMenuProps) {
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className={cn(
            'z-popover min-w-[12rem] rounded-card border border-line/80 bg-surface p-1.5 text-ink shadow-e3',
            'data-[state=open]:animate-scale-in data-[state=closed]:animate-scale-out origin-[var(--radix-dropdown-menu-content-transform-origin)]',
            className,
          )}
        >
          {items.map((it, i) => {
            if (it.type === 'separator') return <RMenu.Separator key={i} className="mx-1 my-1.5 h-px bg-line" />;
            if (it.type === 'label')
              return (
                <RMenu.Label key={i} className="px-3 pb-1 pt-2 text-eyebrow uppercase text-ink-muted">
                  {it.label}
                </RMenu.Label>
              );
            return (
              <RMenu.Item
                key={i}
                disabled={it.disabled}
                onSelect={it.onSelect}
                className={cn(
                  'flex min-h-[40px] cursor-pointer select-none items-center gap-3 rounded-[10px] px-3 text-small outline-none',
                  'data-[highlighted]:bg-surface-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
                  it.danger ? 'text-danger' : 'text-ink',
                )}
              >
                {it.icon && <span aria-hidden className="inline-flex text-ink-muted [&>svg]:h-4 [&>svg]:w-4">{it.icon}</span>}
                <span className="flex-1">{it.label}</span>
                {it.shortcut && <span className="text-micro text-ink-muted">{it.shortcut}</span>}
              </RMenu.Item>
            );
          })}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}
