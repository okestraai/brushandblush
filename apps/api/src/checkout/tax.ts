import type Stripe from 'stripe';
import type { AddressInput } from '@bb/contracts';

/**
 * CHK-4: tax is calculated before the customer pays. With Stripe, Stripe Tax computes it (`tax.calculations`), and
 * the paid order records a tax transaction from that calculation. Without Stripe (dev/tests) a placeholder state
 * table stands in. Digital goods (DIG-6) are taxed by the buyer's location: the shipping address when there is
 * one, otherwise the request IP (Stripe) or nothing (placeholder table).
 */

export interface TaxLine {
  reference: string;
  amountCents: number;
  digital: boolean;
}

export interface TaxInput {
  lines: TaxLine[];
  /** Shipping per shipment, taxed at the shipment's address. */
  shipments: Array<{ address: AddressInput; shippingCents: number; lineRefs: string[] }>;
  /** Discount spread over lines by the caller already (amounts are post-discount). */
  ipAddress: string | null;
}

export interface TaxResult {
  taxCents: number;
  calculationId: string | null;
}

export interface TaxCalculator {
  readonly name: string;
  calculate(input: TaxInput): Promise<TaxResult>;
}

/** Placeholder combined rates in basis points (dev and tests only; Stripe Tax is the real source). */
export const PLACEHOLDER_TAX_BPS: Record<string, number> = { CA: 725, NY: 400, TX: 625, WA: 650, IL: 625, FL: 600, PA: 600, NJ: 663 };

export class TableTaxCalculator implements TaxCalculator {
  readonly name = 'table';
  async calculate(input: TaxInput): Promise<TaxResult> {
    let tax = 0;
    const placed = new Set<string>();
    for (const s of input.shipments) {
      const bps = PLACEHOLDER_TAX_BPS[s.address.region.toUpperCase()] ?? 0;
      const base = input.lines.filter((l) => s.lineRefs.includes(l.reference)).reduce((n, l) => n + l.amountCents, 0) + s.shippingCents;
      s.lineRefs.forEach((r) => placed.add(r));
      tax += Math.round((base * bps) / 10_000);
    }
    // Digital lines without an address: no location known, so no tax in the placeholder.
    const digitalWithAddress = input.shipments[0];
    if (digitalWithAddress) {
      const bps = PLACEHOLDER_TAX_BPS[digitalWithAddress.address.region.toUpperCase()] ?? 0;
      const base = input.lines.filter((l) => l.digital && !placed.has(l.reference)).reduce((n, l) => n + l.amountCents, 0);
      tax += Math.round((base * bps) / 10_000);
    }
    return { taxCents: tax, calculationId: null };
  }
}

export class StripeTaxCalculator implements TaxCalculator {
  readonly name = 'stripe';
  constructor(private readonly stripe: Stripe) {}

  async calculate(input: TaxInput): Promise<TaxResult> {
    const address = input.shipments[0]?.address;
    if (!address && !input.ipAddress) return { taxCents: 0, calculationId: null };
    const calc = await this.stripe.tax.calculations.create({
      currency: 'usd',
      customer_details: address
        ? { address: { line1: address.line1, line2: address.line2 ?? undefined, city: address.city, state: address.region, postal_code: address.postalCode, country: address.country }, address_source: 'shipping' }
        : { ip_address: input.ipAddress! },
      line_items: input.lines
        .filter((l) => l.amountCents > 0)
        .map((l) => ({ amount: l.amountCents, reference: l.reference, tax_behavior: 'exclusive' as const, tax_code: l.digital ? 'txcd_10302000' : 'txcd_99999999' })),
      shipping_cost: input.shipments.length ? { amount: input.shipments.reduce((n, s) => n + s.shippingCents, 0) } : undefined,
    });
    return { taxCents: calc.tax_amount_exclusive, calculationId: calc.id ?? null };
  }
}
