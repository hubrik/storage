import { describe, expect, it } from 'vitest';
import {
  EVERYTHING,
  filterCount,
  priceRangeText,
  readShopFilters,
  shopSearchPath,
} from './shop-search';

describe('shop filters in the address', () => {
  it('come back the same', () => {
    const filters = {
      q: 'red kayak & paddle',
      category: 'outdoors',
      conditions: ['very_good' as const, 'good' as const],
      sizes: ['large' as const],
      city: 'Nelson',
      min: 5000,
      max: 20050,
      sort: 'price_low' as const,
      page: 3,
    };
    const path = shopSearchPath(filters);
    const params: Record<string, string[]> = {};
    for (const part of path.replace('/search?', '').split('&')) {
      const [key = '', value = ''] = part.split('=');
      (params[key] ??= []).push(decodeURIComponent(value));
    }
    expect(readShopFilters(params)).toEqual(filters);
  });

  it('are as short as they can be', () => {
    expect(shopSearchPath({})).toBe('/search');
    expect(shopSearchPath({ q: 'kayak', page: 1 })).toBe('/search?q=kayak');
  });

  it('ignore what makes no sense', () => {
    expect(
      readShopFilters({
        q: '  ',
        condition: ['good', 'broken'],
        size: 'huge',
        min: 'abc',
        max: '-5',
        sort: 'random',
        page: '0',
      }),
    ).toEqual({ ...EVERYTHING, conditions: ['good'] });
    expect(readShopFilters({ max: '99999999999' }).max).toBeUndefined();
    expect(readShopFilters({ page: '2.5' }).page).toBe(1);
    expect(readShopFilters({ q: 'x'.repeat(500) }).q).toHaveLength(100);
  });

  it('put prices the right way round', () => {
    expect(readShopFilters({ min: '200', max: '50' })).toMatchObject({ min: 5000, max: 20000 });
  });

  it('are described and counted', () => {
    expect(priceRangeText(5000, 20000)).toBe('$50 to $200');
    expect(priceRangeText(undefined, 20000)).toBe('Up to $200');
    expect(priceRangeText(0)).toBe('$0 or more');
    expect(priceRangeText()).toBeNull();
    expect(
      filterCount({ ...EVERYTHING, q: 'a', conditions: ['good', 'worn'], min: 0, max: 5 }),
    ).toBe(3);
  });
});
