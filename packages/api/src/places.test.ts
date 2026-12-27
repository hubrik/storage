import { describe, expect, it } from 'vitest';
import { placeBranch } from './places';

const places = [
  { id: 'r', parent_id: null, kind: 'region' as const, name: 'Kootenays' },
  { id: 's', parent_id: 'r', kind: 'site' as const, name: 'Nelson unit' },
  { id: 'a', parent_id: 's', kind: 'shelf' as const, name: 'A1' },
  { id: 'b10', parent_id: 'a', kind: 'bin' as const, name: 'B-10' },
  { id: 'b2', parent_id: 'a', kind: 'bin' as const, name: 'B-2' },
  { id: 'o', parent_id: 's', kind: 'spot' as const, name: 'O-1' },
];

describe('placeBranch', () => {
  it('finds what a place is in, and everything in it', () => {
    const shelf = placeBranch(places, 'a');
    expect(shelf?.path.map((p) => p.name)).toEqual(['Kootenays', 'Nelson unit']);
    expect(shelf?.inside.map((p) => p.name)).toEqual(['B-2', 'B-10']);
    expect(placeBranch(places, 's')?.inside.map((p) => p.name)).toEqual([
      'A1',
      'B-2',
      'B-10',
      'O-1',
    ]);
  });
  it('is null for a place that does not exist', () => {
    expect(placeBranch(places, 'gone')).toBeNull();
  });
});
