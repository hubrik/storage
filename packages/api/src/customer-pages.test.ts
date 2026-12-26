import { searchable, type ItemStatus } from '@storage/core';
import { describe, expect, it } from 'vitest';
import { groupScans, newestFirst, type HistoryEvent } from './customer-history';
import { pageOfStuff, stuffQuerySchema, type CustomerThing } from './customer-stuff';

const thing = (id: string, name: string, status: ItemStatus, day: string): CustomerThing => ({
  id,
  name,
  status,
  since: `2026-12-${day}T10:00:00Z`,
  category: null,
  kind: null,
  size: null,
  place: null,
  hasPhoto: false,
  worth: null,
  photo: null,
  brand: null,
  model: null,
  description: null,
  list_price: null,
  location_id: null,
  location_name: null,
  location_kind: null,
  parent_location_name: null,
  label_code: null,
  bin_label_code: null,
  find: searchable([name]),
});

describe('pageOfStuff', () => {
  const things = [
    thing('a', 'Camping tent', 'stored', '01'),
    thing('b', 'Beach tent', 'returned', '02'),
    thing('c', 'Kayak', 'for_sale', '03'),
    thing('d', 'Skis', 'expected', '04'),
  ];
  const names = (query: object) =>
    pageOfStuff(things, stuffQuerySchema.parse(query)).rows.map((t) => t.name);

  it('starts with what is here, newest first', () => {
    expect(names({})).toEqual(['Kayak', 'Camping tent']);
    expect(names({ show: 'coming' })).toEqual(['Skis']);
    expect(names({ show: 'gone' })).toEqual(['Beach tent']);
    expect(names({ show: 'all', sort: 'name' })).toEqual([
      'Beach tent',
      'Camping tent',
      'Kayak',
      'Skis',
    ]);
  });
  it('counts what a search finds everywhere', () => {
    const found = pageOfStuff(things, stuffQuerySchema.parse({ q: 'tents' }));
    expect(found.total).toBe(1);
    expect(found.counts).toEqual({ here: 1, coming: 0, gone: 1, all: 2 });
  });
  it('goes to the last page when asked for one past it, and ignores nonsense', () => {
    const found = pageOfStuff(things, stuffQuerySchema.parse({ show: 'all', page: '9' }), [], 3);
    expect([found.page, found.pages, found.rows.length]).toEqual([2, 2, 1]);
    expect(stuffQuerySchema.parse({ show: 'x', sort: ['a'], page: '-1' })).toEqual({
      q: '',
      show: 'here',
      sort: 'newest',
      page: 1,
    });
  });
});

describe('history', () => {
  const scan = (key: string, at: string, action: string): HistoryEvent => ({
    key,
    at,
    kind: 'scan',
    items: [{ id: key, title: key }],
    scan: {
      id: key,
      occurred_at: at,
      action,
      from_status: null,
      to_status: 'stored',
      note: null,
      actor: null,
      from_location: null,
      to_location: { name: 'B-1' },
    },
  });
  it('makes one line of the same scan on several things, on one day', () => {
    const events = [
      scan('a', '2026-12-03T20:02:00Z', 'created'),
      scan('b', '2026-12-03T20:01:00Z', 'created'),
      scan('c', '2026-12-03T20:00:00Z', 'item_moved'),
      scan('d', '2026-12-02T20:00:00Z', 'item_moved'),
    ];
    const lines = groupScans(events).map((e) => (e.kind === 'scan' ? e.items.length : 0));
    expect(lines).toEqual([2, 1, 1]);
  });
  it('is newest first, and keeps the order of scans at the same moment', () => {
    const at = '2026-12-03T20:00:00Z';
    const events: HistoryEvent[] = [
      scan('b', at, 'created'),
      scan('a', '2026-12-03T20:00:00+00:00', 'created'),
      scan('later', '2026-12-03T13:00:00-08:00', 'created'),
      { key: 'joined', at, kind: 'joined' },
    ];
    expect(events.sort(newestFirst).map((e) => e.key)).toEqual(['later', 'joined', 'b', 'a']);
  });
});
