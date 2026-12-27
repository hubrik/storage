import { describe, expect, it } from 'vitest';
import { keepingCost, ownerShare } from './keeping-cost';

const prices = {
  bin_price_cents: 1500,
  shelf_price_cents: 1600,
  oversized_price_cents: 3000,
  intake_fee_cents: 300,
  bin_intake_fee_cents: 1000,
  commission_rate_bps: 3000,
};

describe('what keeping things costs', () => {
  it('adds up each kind of place, and the fees for collecting', () => {
    expect(keepingCost({ bin: 2, shelf: 1, spot: 1 }, prices)).toEqual({
      bin: 3000,
      shelf: 1600,
      spot: 3000,
      monthly: 7600,
      once: 2600,
    });
  });
  it('is nothing for nothing', () => {
    expect(keepingCost({ bin: 0, shelf: 0, spot: 0 }, prices)).toMatchObject({
      monthly: 0,
      once: 0,
    });
  });
  it('says what the owner of a sold thing keeps', () => {
    expect(ownerShare(prices)).toBe('70%');
    expect(ownerShare({ commission_rate_bps: 2750 })).toBe('72.5%');
  });
});
