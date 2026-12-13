/**
 * Keyboard handling for the review queue (docs/design/admin.md §2.2). Shortcuts never fire while focus is in a
 * text field, and single-key shortcuts can be switched off (WCAG 2.1.4).
 */
export type ReviewAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'toggleDetail'
  | 'approve'
  | 'reject'
  | 'sendBack'
  | 'toggleSelect'
  | 'extendSelect'
  | 'rejectSelected'
  | 'zoom'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomFit'
  | 'tags'
  | 'undo'
  | 'view'
  | 'help'
  | { rating: '1' | '2' | '3' | '4' };

export interface KeyInput {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: { tagName?: string; isContentEditable?: boolean; type?: string } | null;
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'number', 'password', 'url', 'tel', 'date', 'datetime-local']);

export function isTypingTarget(t: KeyInput['target']): boolean {
  if (!t) return false;
  if (t.isContentEditable) return true;
  const tag = (t.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return tag === 'INPUT' && TEXT_INPUT_TYPES.has((t.type ?? 'text').toLowerCase());
}

export function reviewAction(e: KeyInput, opts: { singleKeyEnabled: boolean; detailOpen: boolean }): ReviewAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (isTypingTarget(e.target)) return null;
  // Arrow keys and ? always work; letters are "single-key" shortcuts that can be switched off.
  switch (e.key) {
    case 'ArrowLeft':
      return e.shiftKey ? 'extendSelect' : 'left';
    case 'ArrowRight':
      return e.shiftKey ? 'extendSelect' : 'right';
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'Enter':
    case ' ':
      return 'toggleDetail';
    case '?':
      return 'help';
  }
  if (!opts.singleKeyEnabled) return null;
  if (e.shiftKey && e.key === 'R') return 'rejectSelected';
  if (opts.detailOpen && ['1', '2', '3', '4'].includes(e.key)) return { rating: e.key as '1' | '2' | '3' | '4' };
  const map: Record<string, ReviewAction> = {
    h: 'left',
    l: 'right',
    k: 'up',
    j: 'down',
    a: 'approve',
    r: 'reject',
    s: 'sendBack',
    x: 'toggleSelect',
    z: 'zoom',
    '+': 'zoomIn',
    '=': 'zoomIn',
    '-': 'zoomOut',
    '0': 'zoomFit',
    t: 'tags',
    u: 'undo',
    v: 'view',
  };
  return map[e.key] ?? null;
}

/** Move the selection in a grid of `columns`; stays inside [0, count). */
export function moveSelection(index: number, dir: 'left' | 'right' | 'up' | 'down', columns: number, count: number): number {
  if (count <= 0) return -1;
  const i = Math.min(Math.max(index, 0), count - 1);
  const next = dir === 'left' ? i - 1 : dir === 'right' ? i + 1 : dir === 'up' ? i - columns : i + columns;
  return next < 0 || next >= count ? i : next;
}

/** After a decided tile leaves the grid, keep the selection on the tile that took its place. */
export function selectionAfterRemoval(index: number, countAfter: number): number {
  if (countAfter <= 0) return -1;
  return Math.min(index, countAfter - 1);
}

/** Global navigation chords: `g r` review, `g u` uploads, `g o` orders (admin.md §1). */
export function chordTarget(prev: string | null, key: string): 'review' | 'uploads' | 'orders' | null {
  if (prev !== 'g') return null;
  return key === 'r' ? 'review' : key === 'u' ? 'uploads' : key === 'o' ? 'orders' : null;
}
