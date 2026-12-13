import type { AddressCheck, AddressInput } from '@bb/contracts';

/**
 * CHK-3 address validation. Placeholder validator behind one function so a real service (USPS, Smarty, Stripe
 * address element) can replace it: US only (PRD §3), state and ZIP format checks, and a suggested correction
 * the customer may override once (EC-CHK-04). Also flags PO boxes and military addresses (EC-CHK-05).
 */

const STATES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'puerto rico': 'PR',
};
const CODES = new Set([...Object.values(STATES), 'AA', 'AE', 'AP']);
const MILITARY_REGIONS = new Set(['AA', 'AE', 'AP']);
const PO_BOX = /\b(p\.?\s*o\.?\s*box|post\s+office\s+box|pmb)\b/i;
const MILITARY_CITY = /^(apo|fpo|dpo)$/i;

const titleCase = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());

export function isPoBoxOrMilitary(a: Pick<AddressInput, 'line1' | 'line2' | 'city' | 'region'>): boolean {
  return PO_BOX.test(`${a.line1} ${a.line2 ?? ''}`) || MILITARY_CITY.test(a.city.trim()) || MILITARY_REGIONS.has(a.region.trim().toUpperCase());
}

export function checkAddress(input: AddressInput, acceptUnverified = false): AddressCheck {
  const poBoxOrMilitary = isPoBoxOrMilitary(input);
  if (input.country.toUpperCase() !== 'US') {
    return { status: 'unsupported', message: 'We ship within the US for now.', suggestion: null, poBoxOrMilitary };
  }
  const rawRegion = input.region.trim();
  const region = CODES.has(rawRegion.toUpperCase()) ? rawRegion.toUpperCase() : STATES[rawRegion.toLowerCase()];
  const zip = input.postalCode.trim();
  const zipOk = /^\d{5}(-\d{4})?$/.test(zip) || /^\d{9}$/.test(zip);
  if (!region || !zipOk) {
    return { status: 'invalid', message: "We couldn't confirm this address. Check the state and ZIP code.", suggestion: null, poBoxOrMilitary };
  }
  const suggestion: AddressInput = {
    ...input,
    region,
    postalCode: /^\d{9}$/.test(zip) ? `${zip.slice(0, 5)}-${zip.slice(5)}` : zip,
    city: input.city === input.city.toLowerCase() || input.city === input.city.toUpperCase() ? titleCase(input.city.trim()) : input.city.trim(),
    country: 'US',
  };
  const changed = suggestion.region !== rawRegion || suggestion.postalCode !== zip || suggestion.city !== input.city;
  if (changed && !acceptUnverified) {
    return { status: 'suggested', message: "We couldn't confirm this address exactly. Did you mean this?", suggestion, poBoxOrMilitary };
  }
  return { status: 'ok', message: null, suggestion: null, poBoxOrMilitary };
}

/** The address to ship to: the suggestion when one exists and wasn't overridden, else as entered (normalised). */
export function shippableAddress(input: AddressInput, check: AddressCheck): AddressInput {
  return check.suggestion ?? { ...input, country: input.country.toUpperCase() };
}
