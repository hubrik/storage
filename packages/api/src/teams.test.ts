import { describe, expect, it } from 'vitest';
import {
  accessLine,
  inventories,
  inventoryOf,
  pickInventory,
  spaceName,
  whoseTitle,
  type MyTeamSpace,
  type Space,
  type Team,
  type TeamMember,
} from './teams';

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
    expect(line({ space_ids: ['gone'] })).toBe('Can see what the team shares');
    expect(line({ role: 'manage' })).toBe('Can manage what the team shares');
  });
});

describe('whose things', () => {
  const team = (over: Partial<Team> = {}): Team => ({
    id: 't',
    owner_id: 'rik',
    owner_name: 'Rik Miller',
    role: 'manage',
    everything: false,
    joined: true,
    team_name: null,
    shared: true,
    own: false,
    ...over,
  });
  const mine = (over: Partial<MyTeamSpace> = {}): MyTeamSpace => ({
    name: null,
    shared: false,
    own: true,
    ...over,
  });
  const labels = (teams: Team[], m = mine()) => inventories('me', teams, m).map((i) => i.label);

  it('is one list for someone who shares nothing', () => {
    const list = inventories('me', [], mine());
    expect(list.map((i) => [i.label, i.shared])).toEqual([['Mine', undefined]]);
  });

  it('keeps what belongs to the team apart from what is their own', () => {
    const list = inventories('me', [], mine({ shared: true, name: 'The Millers' }));
    expect(list.map((i) => [i.label, i.shared])).toEqual([
      ['Mine', false],
      ['The Millers', true],
    ]);
    expect(list.map((i) => whoseTitle(i, 'stuff'))).toEqual(['My stuff', 'Our stuff']);
  });

  it('shows the team by its name, and its owner only when they share more', () => {
    expect(labels([team()])).toEqual(['Mine', 'Rik’s team']);
    expect(labels([team({ team_name: 'The Millers' })])).toEqual(['Mine', 'The Millers']);
    expect(labels([team({ own: true, everything: true })])).toEqual([
      'Mine',
      'Rik’s team',
      'Rik Miller',
    ]);
    expect(labels([team({ shared: false, own: true })])).toEqual(['Mine', 'Rik Miller']);
    expect(labels([team({ shared: false })])).toEqual(['Mine', 'Rik’s team']);
    expect(labels([team({ joined: false })])).toEqual(['Mine']);
  });

  it('starts with their own, or with the team when they have nothing', () => {
    const pick = (key: string | undefined, m: MyTeamSpace, teams = [team()]) =>
      pickInventory(inventories('me', teams, m), key, m).label;
    expect(pick(undefined, mine())).toBe('Mine');
    expect(pick(undefined, mine({ own: false }))).toBe('Rik’s team');
    expect(pick('me', mine({ own: false }))).toBe('Mine');
    expect(pick(undefined, mine({ own: false, shared: true }), [])).toBe('My team');
    // Chosen before the team had anything, or before they were taken off it.
    expect(pick('rik', mine())).toBe('Rik’s team');
    expect(pick('team-gone', mine())).toBe('Mine');
    expect(pick('team-rik', mine(), [team({ shared: false, own: true })])).toBe('Rik Miller');
  });

  it('knows whose a thing is', () => {
    const list = inventories('me', [team({ own: true })], mine());
    expect(inventoryOf(list, 'rik', true)?.label).toBe('Rik’s team');
    expect(inventoryOf(list, 'rik', false)?.label).toBe('Rik Miller');
    expect(inventoryOf(list, 'me', true)?.label).toBe('Mine');
    expect(inventoryOf(list, 'gone', false)).toBeUndefined();
    // Rik's own, in a shared space, seen by someone who gets only what the team has.
    expect(inventoryOf(inventories('me', [team()], mine()), 'rik', false)).toBeUndefined();
  });
});
