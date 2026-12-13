/** Small display helpers for the admin console. Money is integer cents everywhere. */

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** "12.50" / "12" / "$12.5" -> 1250; null when it is not a valid non-negative amount with at most 2 decimals. */
export function inputToCents(text: string): number | null {
  const t = text.trim().replace(/^\$/, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** Environment chip (admin.md §1): always visible, warning for staging, danger for production. */
export function environmentOf(hostname: string): { label: 'Development' | 'Staging' | 'Production'; tone: 'neutral' | 'warning' | 'danger' } {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h.endsWith('.local') || h.endsWith('.ts.net')) return { label: 'Development', tone: 'neutral' };
  if (h.includes('staging') || h.includes('stage.')) return { label: 'Staging', tone: 'warning' };
  return { label: 'Production', tone: 'danger' };
}

export function relativeAge(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export function shortDateTime(iso: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
