import type { AddressCheck, ShippingMethodCode, ShippingMethodOption } from '@bb/contracts';

/**
 * CHK-4 / FUL-6..8 shipping options per shipment, from admin settings (docs/pricing.md):
 * standard $6.95, free from $60 per shipment; expedited $14.95, hidden when paints are in the shipment (FUL-8).
 * Estimates are business days including production (FUL-6).
 */

export interface ShipmentLineInfo {
  sizeCode: string;
  mediumCode: string | null;
  kitType: 'outline_only' | 'full_kit';
}

export interface ShippingSettings {
  standardCents: number;
  expeditedCents: number;
  freeThresholdCents: number;
  standardDays: [number, number];
  expeditedDays: [number, number];
}

const PAINTS = new Set(['watercolour', 'acrylic']);

export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d;
}

export interface ShippingQuote {
  methods: ShippingMethodOption[];
  note: string | null;
}

export function shippingOptions(
  lines: ShipmentLineInfo[],
  itemsSubtotalCents: number,
  address: AddressCheck | null,
  s: ShippingSettings,
  opts: { freeShippingPromo?: boolean; now?: Date } = {},
): ShippingQuote {
  const now = opts.now ?? new Date();
  const hasPaints = lines.some((l) => l.kitType === 'full_kit' && l.mediumCode !== null && PAINTS.has(l.mediumCode));
  // Canvas (acrylic surface) ships boxed and 16 x 20 ships rolled or boxed (FUL-7): no PO boxes or military addresses.
  const hasCanvasOrLarge = lines.some((l) => l.mediumCode === 'acrylic' || l.sizeCode === '16x20');
  if (address?.poBoxOrMilitary && hasCanvasOrLarge) {
    return { methods: [], note: "Canvas and 16 x 20 can't ship to PO boxes or military addresses. Use a street address or change the size." };
  }
  const free = opts.freeShippingPromo || (s.freeThresholdCents > 0 && itemsSubtotalCents >= s.freeThresholdCents);
  const make = (code: ShippingMethodCode, label: string, amountCents: number, [minDays, maxDays]: [number, number]): ShippingMethodOption => ({
    code,
    label,
    amountCents,
    minDays,
    maxDays,
    arrivesFrom: addBusinessDays(now, minDays).toISOString().slice(0, 10),
    arrivesBy: addBusinessDays(now, maxDays).toISOString().slice(0, 10),
    available: true,
    reason: null,
  });
  const methods = [make('standard', `Standard (${s.standardDays[0]}-${s.standardDays[1]} business days)`, free ? 0 : s.standardCents, s.standardDays)];
  let note: string | null = null;
  if (hasPaints) note = "Paints ship by ground only, so faster options aren't available for this order.";
  else methods.push(make('expedited', `Expedited (${s.expeditedDays[0]}-${s.expeditedDays[1]} business days)`, opts.freeShippingPromo ? 0 : s.expeditedCents, s.expeditedDays));
  return { methods, note };
}
