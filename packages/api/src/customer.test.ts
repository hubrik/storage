import { describe, expect, it } from 'vitest';
import { sellerShare, startingPrices } from './customer';

describe('sellerShare', () => {
  it('takes the selling fee off the price', () => {
    expect(sellerShare(22000, 3000)).toBe(15400);
    expect(sellerShare(999, 3000)).toBe(699);
    expect(sellerShare(1000, 0)).toBe(1000);
  });
});

describe('startingPrices', () => {
  const none = { list_price: null, floor_price: null, estimated_value: null };
  it('starts from their own prices, then from the estimate', () => {
    expect(startingPrices({ list_price: 9000, floor_price: 7000, estimated_value: 5000 })).toEqual({
      price: 9000,
      floor: 7000,
    });
    expect(startingPrices({ ...none, estimated_value: 6200 })).toEqual({
      price: 6200,
      floor: 5000,
    });
    expect(startingPrices(none)).toEqual({ price: 5000, floor: 4000 });
  });
});
