import { describe, expect, it } from 'vitest';
import { confirmCode, idFrom, isConfirmed } from './confirm';

describe('a yes from the person', () => {
  const code = confirmCode('token', 'Sell the skis for $50');

  it('fits only what they saw, for the one who asked', () => {
    expect(isConfirmed('token', 'Sell the skis for $50', code)).toBe(true);
    expect(isConfirmed('token', 'Sell the skis for $5', code)).toBe(false);
    expect(isConfirmed('another token', 'Sell the skis for $50', code)).toBe(false);
  });

  it('cannot be made up', () => {
    for (const guess of [
      '',
      'yes',
      code.slice(0, -1),
      `${code}0`,
      code.replace(/.$/, '!'),
      'é'.repeat(22),
    ])
      expect(isConfirmed('token', 'Sell the skis for $50', guess)).toBe(false);
  });

  it('is a new one each time, and always makes the same id', () => {
    const again = confirmCode('token', 'Sell the skis for $50');
    expect(again).not.toBe(code);
    expect(idFrom(code)).toBe(idFrom(code));
    expect(idFrom(code)).not.toBe(idFrom(again));
    expect(idFrom(code)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
