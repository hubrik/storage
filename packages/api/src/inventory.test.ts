import { describe, expect, it } from 'vitest';
import {
  buildLocationTree,
  labelPlaces,
  moveTargets,
  parseLabelCode,
  placePath,
  type Location,
} from './inventory';

const loc = (id: string, parent_id: string | null, name: string): Location => ({
  id,
  parent_id,
  name,
  kind: 'bin',
  zone: null,
  address: null,
  city: null,
  phone: null,
  email: null,
  timezone: null,
  owner_id: null,
  shared: false,
  hosted: false,
  belongs_to: null,
  removed_at: null,
  pickup_weekdays: [],
  delivery_price_cents: null,
  pickup_notice_days: null,
  pickup_price_cents: null,
  ebay_location_key: null,
  map_x: null,
  map_y: null,
  map_width: null,
  map_depth: null,
  map_door: null,
  map_cutouts: null,
  floor_number: null,
  shelf_levels: null,
  shelf_slots: null,
  bin_level: null,
  bin_slot: null,
  size_width: null,
  size_depth: null,
  size_height: null,
  photo_path: null,
  created_at: '',
  updated_at: '',
});

describe('parseLabelCode', () => {
  it('reads bare codes and URLs', () => {
    expect(parseLabelCode('abcdefgh')).toBe('ABCDEFGH');
    expect(parseLabelCode('https://storage.ai/l/K7MPQ2XZ')).toBe('K7MPQ2XZ');
    expect(parseLabelCode(' k7mpq2xz \n')).toBe('K7MPQ2XZ');
  });
  it('rejects codes with look-alike characters or the wrong length', () => {
    expect(parseLabelCode('ABCDEFG0')).toBeNull();
    expect(parseLabelCode('ABC')).toBeNull();
    expect(parseLabelCode('https://example.com/other')).toBeNull();
  });
});

describe('buildLocationTree', () => {
  it('nests children and sorts names naturally', () => {
    const tree = buildLocationTree([
      loc('s', null, 'Shelf'),
      loc('b10', 's', 'B-10'),
      loc('b2', 's', 'B-2'),
      loc('orphan', 'missing', 'Orphan'),
    ]);
    expect(tree.map((n) => n.name)).toEqual(['Orphan', 'Shelf']);
    expect(tree[1]?.children.map((n) => n.name)).toEqual(['B-2', 'B-10']);
  });
});

describe('labelPlaces', () => {
  it('lists bins, shelves and spots, the unlabelled ones first, with where they are', () => {
    const places = labelPlaces(
      [
        { id: 'r', parent_id: null, kind: 'region', name: 'Kootenays' },
        { id: 's', parent_id: 'r', kind: 'site', name: 'Nelson unit' },
        { id: 'l', parent_id: 's', kind: 'locker', name: 'Rooms A' },
        { id: 'a1', parent_id: 'l', kind: 'shelf', name: 'A1' },
        { id: 'b10', parent_id: 'a1', kind: 'bin', name: 'B-10' },
        { id: 'b2', parent_id: 'a1', kind: 'bin', name: 'B-2' },
      ],
      [{ code: 'K7MPQ2XZ', target_id: 'a1' }],
    );
    expect(places.map((p) => [p.name, p.code])).toEqual([
      ['B-2', null],
      ['B-10', null],
      ['A1', 'K7MPQ2XZ'],
    ]);
    expect(places[0]?.within).toBe('Nelson unit, Rooms A, A1');
  });
});

describe('placePath', () => {
  it('says where a thing is, nearest place first', () => {
    expect(
      placePath([
        { kind: 'bin', name: 'B-14' },
        { kind: 'shelf', name: 'A1' },
        { kind: 'locker', name: 'Room A' },
        { kind: 'site', name: 'Nelson unit' },
      ]),
    ).toBe('Bin B-14, Locker A1, Room A, Nelson unit');
  });
  it('is null when a thing has no place', () => {
    expect(placePath([])).toBeNull();
    expect(placePath(undefined)).toBeNull();
  });
});

describe('moveTargets', () => {
  const place = (id: string, kind: 'bin' | 'shelf' | 'spot') => ({
    id,
    kind,
    name: id,
    within: 'Unit',
    parents: [{ id: 'unit', name: 'Unit' }],
    code: null,
  });
  const places = [
    place('B-10', 'bin'),
    place('B-2', 'bin'),
    place('A', 'shelf'),
    place('F', 'spot'),
  ];
  const rentals = [
    { location_id: 'B-2', customer_id: 'maya' },
    { location_id: 'F', customer_id: 'jordan' },
  ];

  it('leaves out the place it is in, and other customers’ places', () => {
    const thing = { ownerId: 'maya', locationId: null, oversized: false };
    expect(moveTargets(places, rentals, thing).map((t) => [t.id, t.empty])).toEqual([
      ['B-10', true],
      ['B-2', false],
      ['A', false],
    ]);
    expect(moveTargets(places, rentals, { ...thing, locationId: 'B-2' })).toHaveLength(2);
  });

  it('offers an oversized thing shelves and spots only', () => {
    const thing = { ownerId: 'jordan', locationId: null, oversized: true };
    expect(moveTargets(places, rentals, thing).map((t) => t.id)).toEqual(['A', 'F']);
  });
});
