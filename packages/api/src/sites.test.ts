import { describe, expect, it } from 'vitest';
import { collectAt, siteLabel, siteOf, type Site } from './sites';

const site = (id: string, name: string, city: string | null): Site => ({
  id,
  name,
  city,
  address: null,
  timezone: 'America/Vancouver',
  pickup_weekdays: [6],
});

describe('siteLabel', () => {
  const lake = site('1', 'Lakeside unit', 'Nelson');
  const baker = site('2', 'Baker St unit', 'Nelson');
  const trail = site('3', 'Trail unit', 'Trail');
  it('is the city when that is enough', () => {
    expect(siteLabel(trail, [lake, baker, trail])).toBe('Trail');
  });
  it('adds the name when a city has two', () => {
    expect(siteLabel(lake, [lake, baker, trail])).toBe('Nelson, Lakeside unit');
  });
  it('falls back to the name with no city', () => {
    expect(siteLabel(site('4', 'New unit', null), [])).toBe('New unit');
  });
});

describe('siteOf', () => {
  const tree = [
    { id: 'r', parent_id: null, kind: 'region' as const },
    { id: 's', parent_id: 'r', kind: 'site' as const },
    { id: 'l', parent_id: 's', kind: 'locker' as const },
    { id: 'b', parent_id: 'l', kind: 'bin' as const },
  ];
  it('walks up to the site', () => {
    expect(siteOf(tree, 'b')?.id).toBe('s');
    expect(siteOf(tree, 's')?.id).toBe('s');
  });
  it('has none above a site or without a place', () => {
    expect(siteOf(tree, 'r')).toBeNull();
    expect(siteOf(tree, null)).toBeNull();
  });
});

describe('collectAt', () => {
  it('names the city once', () => {
    expect(collectAt({ address: '601 Front St', city: 'Nelson' })).toBe(' at 601 Front St, Nelson');
    expect(collectAt({ address: '601 Front St, Nelson', city: 'Nelson' })).toBe(
      ' at 601 Front St, Nelson',
    );
    expect(collectAt({ address: null, city: 'Nelson' })).toBe(' in Nelson');
    expect(collectAt(null)).toBe('');
  });
});
