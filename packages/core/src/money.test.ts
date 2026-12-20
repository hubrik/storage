import { describe, expect, it } from 'vitest';
import { formatCents, parseDollars } from './money';

describe('money', () => {
  it('formats cents', () => {
    expect(formatCents(1500)).toBe('$15');
    expect(formatCents(1550)).toBe('$15.50');
    expect(formatCents(-300)).toBe('−$3');
    expect(formatCents(123456)).toBe('$1,234.56');
  });
  it('parses dollars', () => {
    expect(parseDollars('12')).toBe(1200);
    expect(parseDollars('$12.5')).toBe(1250);
    expect(parseDollars('12.05')).toBe(1205);
    expect(parseDollars('abc')).toBeNull();
    expect(parseDollars('1.234')).toBeNull();
  });
});
