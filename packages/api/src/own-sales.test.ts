import { describe, expect, it } from 'vitest';
import { postedOn, soldText } from './own-sales';

const post = (name: string, typed: string | null = null) => ({
  id: name,
  marketplace: name,
  site_name: typed,
  posted_at: '2027-01-01T00:00:00Z',
  site: { name },
});

describe('selling it yourself', () => {
  it('names the sites it is on', () => {
    expect(postedOn({ posts: [] })).toBe('');
    expect(postedOn({ posts: [post('Kijiji')] })).toBe('Kijiji');
    expect(
      postedOn({ posts: [post('eBay'), post('Kijiji'), post('Somewhere else', 'Letgo')] }),
    ).toBe('eBay, Kijiji and Letgo');
  });
  it('says what is known about the sale', () => {
    const sale = { price_cents: null, site_name: null, sold_at: '', site: null };
    expect(soldText(sale)).toBe('Sold');
    expect(soldText({ ...sale, price_cents: 4500, site: { name: 'Kijiji' } })).toBe(
      'Sold for $45 on Kijiji',
    );
  });
});
