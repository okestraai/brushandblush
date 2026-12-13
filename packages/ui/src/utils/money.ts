export interface FormatMoneyOptions {
  currency?: string;
  locale?: string;
  /** Always show cents ("$48.00"). Use in checkout totals; listings drop ".00". */
  alwaysCents?: boolean;
}

/** Formats integer cents. Money is always integer cents in this codebase (CLAUDE.md). */
export function formatCents(cents: number, opts: FormatMoneyOptions = {}): string {
  const { currency = 'USD', locale = 'en-US', alwaysCents = false } = opts;
  if (!Number.isInteger(cents)) throw new Error(`formatCents expects integer cents, got ${cents}`);
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: whole && !alwaysCents ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
