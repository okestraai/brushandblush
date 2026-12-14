import type { BadgeTone } from '@bb/ui';

/** "in_production" -> "In production". */
export function statusText(s: string): string {
  const t = s.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function orderTone(s: string): BadgeTone {
  if (['delivered', 'shipped'].includes(s)) return 'success';
  if (['on_hold'].includes(s)) return 'warning';
  if (['cancelled', 'refunded'].includes(s)) return 'danger';
  if (['in_production', 'paid'].includes(s)) return 'info';
  return 'neutral';
}

export function designTone(s: string): BadgeTone {
  if (s === 'published') return 'success';
  if (s === 'retired') return 'danger';
  if (s === 'approved') return 'info';
  if (s === 'in_review') return 'warning';
  return 'neutral';
}

export function runTone(s: string): BadgeTone {
  if (s === 'completed') return 'success';
  if (s === 'failed') return 'danger';
  if (s === 'stopped') return 'warning';
  return 'info';
}
