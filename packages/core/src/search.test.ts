import { describe, expect, it } from 'vitest';
import { matchesSearch } from './search';

describe('matchesSearch', () => {
  const bike = ['Kids’ bike', '16 inch wheels, café red', 'Bin B-21', null];
  it('finds everything when nothing is typed', () => {
    expect(matchesSearch('  ', bike)).toBe(true);
  });
  it('needs every word, in any order and any field', () => {
    expect(matchesSearch('wheels bike', bike)).toBe(true);
    expect(matchesSearch('bike helmet', bike)).toBe(false);
  });
  it('ignores case, accents and apostrophes', () => {
    expect(matchesSearch("KID'S CAFE", bike)).toBe(true);
    expect(matchesSearch('b-21', bike)).toBe(true);
  });
});
