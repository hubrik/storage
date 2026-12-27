import { describe, expect, it } from 'vitest';
import { formatCents, formatUsdMicros, parseDollars, parsePrice, priceText } from './money';

describe('money', () => {
  it('formats cents', () => {
    expect(formatCents(1500)).toBe('$15');
    expect(formatCents(1550)).toBe('$15.50');
    expect(formatCents(-300)).toBe('−$3');
    expect(formatCents(123456)).toBe('$1,234.56');
  });
  it('formats what we are billed in US dollars', () => {
    expect(formatUsdMicros(1_236_000)).toBe('US$1.24');
    expect(formatUsdMicros(43_210, 3)).toBe('US$0.043');
    expect(formatUsdMicros(0)).toBe('US$0.00');
  });
  it('parses dollars', () => {
    expect(parseDollars('12')).toBe(1200);
    expect(parseDollars('$12.5')).toBe(1250);
    expect(parseDollars('12.05')).toBe(1205);
    expect(parseDollars('abc')).toBeNull();
    expect(parseDollars('1.234')).toBeNull();
  });
});

describe('parsePrice', () => {
  it('reads what people type', () => {
    expect(parsePrice('45', 100)).toBe(4500);
    expect(parsePrice('45.', 100)).toBe(4500);
    expect(parsePrice('1,200', 100)).toBe(120000);
    expect(parsePrice('12,50', 100)).toBe(1250);
  });
  it('refuses what is not a price, or too low', () => {
    expect(parsePrice('', 100)).toBeNull();
    expect(parsePrice('ten', 100)).toBeNull();
    expect(parsePrice('4', 500)).toBeNull();
  });
  it('reads back what it filled in', () => {
    expect(priceText(123450)).toBe('1234.50');
    expect(parsePrice(priceText(123450), 100)).toBe(123450);
  });
});
