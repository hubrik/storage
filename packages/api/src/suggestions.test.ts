import { describe, expect, it } from 'vitest';
import { pricesFromEstimate, suggestedPrices } from './suggestions';

describe('suggestedPrices', () => {
  it('fills in both prices', () => {
    expect(suggestedPrices({ low: 6000, ask: 8000 }, 4500)).toEqual({
      listPrice: 8000,
      floorPrice: 6000,
    });
  });
  it('never offers a lowest price below what we accept', () => {
    expect(suggestedPrices({ low: 3000, ask: 5000 }, 4500)).toEqual({
      listPrice: 5000,
      floorPrice: 4500,
    });
  });
  it('fills in nothing when it is worth less than we accept, or cannot be priced', () => {
    expect(suggestedPrices({ low: 1000, ask: 2000 }, 4500)).toBeNull();
    expect(suggestedPrices(null, 4500)).toBeNull();
  });
});

describe('pricesFromEstimate', () => {
  it('asks the estimate and takes a fifth less', () => {
    expect(pricesFromEstimate(6200, 4500)).toEqual({ listPrice: 6200, floorPrice: 5000 });
  });
  it('has nothing to show without an estimate, or below what we accept', () => {
    expect(pricesFromEstimate(null, 100)).toBeNull();
    expect(pricesFromEstimate(0, 100)).toBeNull();
    expect(pricesFromEstimate(2000, 4500)).toBeNull();
  });
});
