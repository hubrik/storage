import { describe, expect, it } from 'vitest';
import { buildLocationTree, parseLabelCode, type Location } from './inventory';

const loc = (id: string, parent_id: string | null, name: string): Location => ({
  id,
  parent_id,
  name,
  kind: 'bin',
  zone: null,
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
