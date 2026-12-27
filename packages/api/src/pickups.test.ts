import { describe, expect, it } from 'vitest';
import { groupPickList, pickPlace, type PickRow } from './pickups';

const row = (over: Partial<PickRow>): PickRow => ({
  item_id: '20000000-0000-4000-a000-000000000001',
  title: 'Thing',
  size_category: 'medium',
  status: 'return_requested',
  owner_name: 'Maya',
  booking_id: '50000000-0000-4000-a000-000000000001',
  window_starts_at: '2026-12-22T18:00:00Z',
  locker: 'Locker B',
  shelf: 'B1',
  place: 'B-09',
  place_kind: 'bin',
  label_code: null,
  pulled: false,
  ...over,
});

describe('groupPickList', () => {
  it('keeps walking order and groups by locker, then shelf', () => {
    const groups = groupPickList([
      row({ title: 'Tires', locker: 'Locker B', shelf: 'B1' }),
      row({ title: 'Bike', locker: 'Locker B', shelf: 'B1' }),
      row({ title: 'Mixer', locker: 'Locker B', shelf: 'B2' }),
      row({ title: 'Kayak', locker: 'Locker C', shelf: null, place_kind: 'spot', place: 'O-2' }),
    ]);
    expect(groups.map((g) => g.locker)).toEqual(['Locker B', 'Locker C']);
    expect(groups[0]?.shelves.map((s) => [s.shelf, s.rows.map((r) => r.title)])).toEqual([
      ['B1', ['Tires', 'Bike']],
      ['B2', ['Mixer']],
    ]);
    expect(groups[1]?.shelves[0]?.shelf).toBe('Floor spots');
  });
});

describe('pickPlace', () => {
  it('says what a thing is in or on', () => {
    expect(pickPlace(row({}))).toBe('Bin B-09');
    expect(pickPlace(row({ place: 'O-2', place_kind: 'spot' }))).toBe('Spot O-2');
    expect(pickPlace(row({ place: 'A-1', place_kind: 'shelf' }))).toBe('Shelf A-1');
    expect(pickPlace(row({ place: null, place_kind: null }))).toBe('No place');
  });
});
