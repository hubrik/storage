import { z } from 'zod';

/** All money is integer cents in CAD. */
export const centsSchema = z.number().int();
export type Cents = number;

export function formatCents(cents: Cents): string {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rest = abs % 100;
  return `${sign}$${dollars.toLocaleString('en-CA')}${rest ? '.' + String(rest).padStart(2, '0') : ''}`;
}

/** With the currency behind it when that is not our own: Apple charges some people in another one. */
export const formatPrice = (cents: Cents, currency: string): string =>
  currency === 'CAD' ? formatCents(cents) : `${formatCents(cents)} ${currency}`;

/** Parse a user-typed dollar amount ("12", "12.5", "$12.50") into cents. */
export function parseDollars(input: string): Cents | null {
  const m = /^\s*\$?\s*(\d+)(?:\.(\d{1,2}))?\s*$/.exec(input);
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  return whole * 100 + frac;
}

/** A price as people type it: "45", "45.", "1,200" or "12,50". Null when it is not one, or is under `min`. */
export function parsePrice(input: string, min: Cents): Cents | null {
  const cents = parseDollars(
    input
      .replace(/,(?=\d{3}(\D|$))/g, '')
      .replace(',', '.')
      .replace(/\.$/, ''),
  );
  return cents != null && cents >= min ? cents : null;
}

/** Cents as they go into a price field: "1200" or "12.50". */
export const priceText = (cents: Cents) => formatCents(cents).replace(/[$,\s]/g, '');

/** What a supplier bills us in US dollars, from millionths of one: "US$1.24", or "US$0.043" for one use. */
export const formatUsdMicros = (micros: number, digits = 2) =>
  `US$${(micros / 1_000_000).toLocaleString('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
