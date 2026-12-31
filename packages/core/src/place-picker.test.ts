import { describe, expect, it } from 'vitest';
import { findPlaces, flatRows, rowsInside, rowsWith, type PlaceRow } from './place-picker';

/** Two spaces for each step in. A name in brackets cannot be picked. */
const list = (text: string): PlaceRow[] => {
  const way: string[] = [];
  return text
    .split('\n')
    .filter((l) => l.trim())
    .map((l, id) => {
      const depth = l.search(/\S/) / 2;
      const name = l.trim().replace(/[()]/g, '');
      way.splice(depth, Infinity, name);
      const line = [...way].reverse().join(', ');
      return { id: `${id}`, name, line, depth, allowed: !l.includes('('), bin: /^B-/.test(name) };
    });
};
const rows = list(`
Cabin
  Shelf 1
Home - Rik, Sonja, and Grace
  1st Floor
    (Dining Room)
      Left bench drawer
    Kitchen
      High pantry shelf
  2nd Floor
    Grace Closet
      Top shelf
  Crawlspace
    A-1
      B-002
    A-2
`);
const names = (some: PlaceRow[]) => some.map((r) => r.name);
const home = 'Home - Rik, Sonja, and Grace';

describe('a list of places to pick from', () => {
  it('keeps what the wanted ones are in, and nothing next to it', () => {
    expect(names(rowsWith(rows, (r) => r.name === 'Left bench drawer'))).toEqual([
      home,
      '1st Floor',
      'Dining Room',
      'Left bench drawer',
    ]);
    expect(rowsWith(rows, () => false)).toEqual([]);
    expect(rowsWith(rows, () => true)).toEqual(rows);
  });
  it('has everything until something is typed', () => {
    expect(findPlaces(' ', rows).rows).toEqual(rows);
    expect(names(findPlaces('', rows).found)).not.toContain('Dining Room');
  });
  it('finds a place with what is in it', () => {
    const { rows: shown, found } = findPlaces('kitchen', rows);
    expect(names(shown)).toEqual([home, '1st Floor', 'Kitchen', 'High pantry shelf']);
    expect(names(found)).toEqual(['Kitchen', 'High pantry shelf']);
    expect(names(findPlaces('dining', rows).found)).toEqual(['Left bench drawer']);
  });
  it('does not find all of a home by its name alone', () => {
    expect(names(findPlaces('grace', rows).found)).toEqual([home, 'Grace Closet', 'Top shelf']);
    expect(names(findPlaces('cabin', rows).found)).toEqual(['Cabin']);
    expect(names(findPlaces('cabin shelf', rows).found)).toEqual(['Shelf 1']);
  });
  it('finds words in any order, codes, and near misses', () => {
    expect(names(findPlaces('shelf pantry', rows).found)).toEqual(['High pantry shelf']);
    expect(names(findPlaces('b002', rows).found)).toEqual(['B-002']);
    expect(names(findPlaces('A-1', rows).found)).toEqual(['A-1', 'B-002']);
    expect(names(findPlaces('kitchin', rows).found)[0]).toBe('Kitchen');
    expect(findPlaces('nowhere', rows)).toEqual({ rows: [], found: [] });
  });
});

describe('rowsInside', () => {
  const unit = { id: 'u', name: 'Unit' };
  const room = { id: 'r', name: 'Room A' };
  const locker = { id: 'l', name: 'A-1' };
  const list = rowsInside([
    { id: 'b10', name: 'B-10', kind: 'bin', parents: [unit, room, locker], note: 'empty' },
    { id: 'f', name: 'Floor spot', kind: 'spot', parents: [unit] },
    { id: 'l', name: 'A-1', kind: 'shelf', parents: [unit, room] },
    { id: 'b2', name: 'B-2', kind: 'bin', parents: [unit, room, locker] },
  ]);

  it('puts each under what it is in, from A to Z, and once', () => {
    expect(list.map((r) => [r.depth, r.name, r.allowed])).toEqual([
      [0, 'Unit', false],
      [1, 'Floor spot', true],
      [1, 'Room A', false],
      [2, 'A-1', true],
      [3, 'B-2', true],
      [3, 'B-10', true],
    ]);
    expect(list.at(-1)).toMatchObject({
      line: 'B-10, A-1, Room A, Unit',
      bin: true,
      note: 'empty',
    });
  });

  it('is found by the room it is in', () => {
    expect(findPlaces('room a', list).found.map((r) => r.id)).toEqual(['l', 'b2', 'b10']);
  });
});

describe('flatRows', () => {
  it('keeps the order, and can be searched', () => {
    const floors = flatRows([
      { id: '2', name: 'Upstairs' },
      { id: '1', name: 'Main floor' },
    ]);
    expect(floors.map((r) => r.name)).toEqual(['Upstairs', 'Main floor']);
    expect(findPlaces('main', floors).found.map((r) => r.id)).toEqual(['1']);
  });
});
