import { Injectable } from '@nestjs/common';

/** PRD §10 / CHK-4: print partner behind an interface; the mock carries the shipping-rate table. */
export const FULFILMENT_PROVIDER = Symbol('FULFILMENT_PROVIDER');

export interface ShipToAddress {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
}

export interface ShippableLine {
  /** Size code, e.g. "8x10". Determines flat vs. rolled packaging. */
  sizeCode: string;
  kit: 'outline_only' | 'full_kit';
  quantity: number;
  /** Supply SKUs to pack (full kits and add-ons). */
  supplySkus: string[];
}

export interface ShippingRate {
  methodCode: 'standard' | 'expedited' | 'express';
  label: string;
  amountCents: number;
  estimatedDays: [number, number];
}

export interface FulfilmentOrder {
  orderId: string;
  orderNumber: string;
  address: ShipToAddress;
  methodCode: ShippingRate['methodCode'];
  lines: Array<ShippableLine & { printFileKey: string }>;
  /** commerce (CHK-10, CFG-8): packing slip per shipment; gifts carry a message card and no prices. Optional. */
  packingSlip?: {
    shipmentRef: string;
    gift: boolean;
    giftMessage: string | null;
    showPrices: boolean;
    lines: Array<{ title: string; detail: string; quantity: number; lineTotalCents?: number }>;
  };
}

export type PartnerStatus = 'submitted' | 'in_production' | 'shipped' | 'delivered' | 'problem' | 'cancelled';

export interface FulfilmentProvider {
  readonly name: string;
  quoteShipping(address: ShipToAddress, lines: ShippableLine[]): Promise<ShippingRate[]>;
  submitOrder(order: FulfilmentOrder): Promise<{ partnerRef: string }>;
  getStatus(partnerRef: string): Promise<{ status: PartnerStatus; carrier?: string; trackingNumber?: string }>;
  cancel(partnerRef: string): Promise<{ cancelled: boolean }>;
}

/**
 * Placeholder US rate table (owner to confirm with the partner). Base per method plus a per-item
 * increment; kits weigh more than sheets; 16x20 ships rolled with a surcharge.
 */
export const SHIPPING_RATE_TABLE = {
  methods: {
    standard: { label: 'Standard (5-8 business days)', baseCents: 599, perSheetCents: 50, perKitCents: 150, days: [5, 8] as [number, number] },
    expedited: { label: 'Expedited (3-4 business days)', baseCents: 1299, perSheetCents: 75, perKitCents: 200, days: [3, 4] as [number, number] },
    express: { label: 'Express (1-2 business days)', baseCents: 2499, perSheetCents: 100, perKitCents: 300, days: [1, 2] as [number, number] },
  },
  /** Oversize surcharge per order containing these sizes. */
  oversizeCents: { '16x20': 400 } as Record<string, number>,
  /** MVP ships to the US only (PRD §3). */
  countries: ['US'],
};

export function quoteFromTable(address: ShipToAddress, lines: ShippableLine[]): ShippingRate[] {
  if (!SHIPPING_RATE_TABLE.countries.includes(address.country.toUpperCase())) return [];
  const sheets = lines.filter((l) => l.kit === 'outline_only').reduce((n, l) => n + l.quantity, 0);
  const kits = lines.filter((l) => l.kit === 'full_kit').reduce((n, l) => n + l.quantity, 0);
  if (sheets + kits === 0) return [];
  const oversize = Math.max(0, ...lines.map((l) => SHIPPING_RATE_TABLE.oversizeCents[l.sizeCode] ?? 0));
  return (Object.keys(SHIPPING_RATE_TABLE.methods) as Array<ShippingRate['methodCode']>).map((code) => {
    const m = SHIPPING_RATE_TABLE.methods[code];
    return {
      methodCode: code,
      label: m.label,
      amountCents: m.baseCents + sheets * m.perSheetCents + kits * m.perKitCents + oversize,
      estimatedDays: m.days,
    };
  });
}

@Injectable()
export class MockFulfilmentProvider implements FulfilmentProvider {
  readonly name = 'mock';
  readonly orders = new Map<string, { order: FulfilmentOrder; status: PartnerStatus }>();

  async quoteShipping(address: ShipToAddress, lines: ShippableLine[]): Promise<ShippingRate[]> {
    return quoteFromTable(address, lines);
  }

  async submitOrder(order: FulfilmentOrder): Promise<{ partnerRef: string }> {
    const partnerRef = `mock_ff_${order.orderNumber}`;
    this.orders.set(partnerRef, { order, status: 'submitted' });
    return { partnerRef };
  }

  async getStatus(partnerRef: string) {
    const entry = this.orders.get(partnerRef);
    if (!entry) return { status: 'problem' as const };
    return entry.status === 'shipped' || entry.status === 'delivered'
      ? { status: entry.status, carrier: 'USPS', trackingNumber: `9400${partnerRef.length}000000` }
      : { status: entry.status };
  }

  /** Test helper: move a mock order along. */
  advance(partnerRef: string, status: PartnerStatus): void {
    const entry = this.orders.get(partnerRef);
    if (entry) entry.status = status;
  }

  async cancel(partnerRef: string) {
    const entry = this.orders.get(partnerRef);
    if (!entry || entry.status !== 'submitted') return { cancelled: false };
    entry.status = 'cancelled';
    return { cancelled: true };
  }
}
