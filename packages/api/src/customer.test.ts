import { describe, expect, it } from 'vitest';
import { sellerShare } from './customer';

describe('sellerShare', () => {
  it('takes the selling fee off the price', () => {
    expect(sellerShare(22000, 3000)).toBe(15400);
    expect(sellerShare(999, 3000)).toBe(699);
    expect(sellerShare(1000, 0)).toBe(1000);
  });
});
