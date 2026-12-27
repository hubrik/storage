import { describe, expect, it } from 'vitest';
import { accessLine, spaceName, type Space, type TeamMember } from './teams';

const space = (id: string, kind: string, name: string): Space => ({ id, kind, name, things: 1 });
const spaces = [
  space('a', 'bin', 'B-14'),
  space('b', 'bin', 'Bin 3'),
  space('c', 'spot', 'O-2'),
  space('d', 'site', 'Cabin'),
];
const member = (over: Partial<TeamMember>): TeamMember => ({
  id: 'm',
  email: 'sam@example.com',
  name: null,
  role: 'view',
  everything: false,
  space_ids: [],
  joined: true,
  ...over,
});

describe('teams', () => {
  it('names a place once, also when its name says what it is', () => {
    expect(spaces.map(spaceName)).toEqual(['Bin B-14', 'Bin 3', 'Oversized spot O-2', 'Cabin']);
  });

  it('says what someone may do', () => {
    const line = (over: Partial<TeamMember>) => accessLine(member(over), spaces);
    expect(line({ role: 'manage', everything: true })).toBe('Can manage everything');
    expect(line({ space_ids: ['a'] })).toBe('Can see Bin B-14');
    expect(line({ space_ids: ['a', 'b', 'd'] })).toBe('Can see Bin B-14, Bin 3 and Cabin');
    expect(line({ space_ids: ['gone'] })).toBe('Can see places that are empty now');
  });
});
