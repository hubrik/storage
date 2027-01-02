import { describe, expect, it } from 'vitest';
import {
  giveBlocked,
  giveDetail,
  giveLabel,
  givesHowMany,
  canGive,
  ownerChoices,
  ownerMark,
  placeMark,
  stuffMark,
  type GoesTo,
  type WhoseInList,
} from './owners';
import type { Inventory } from './teams';

const to = (over: Partial<GoesTo> = {}): GoesTo => ({
  owner_id: 'me',
  shared: false,
  whose: null,
  blocked: null,
  ...over,
});

describe('giving a thing to someone', () => {
  it('says who gets it', () => {
    expect(giveLabel(to())).toBe('Make it mine');
    expect(giveLabel(to({ shared: true, whose: 'The Millers' }))).toBe('Give it to The Millers');
  });

  it('says who gets the money, and who can give it back', () => {
    expect(giveDetail(to({ shared: true, whose: 'The Millers' }), 'me')).toContain(
      'still comes to you',
    );
    expect(giveDetail(to({ owner_id: 'rik', shared: true, whose: 'The Millers' }), 'me')).toContain(
      'the account of The Millers, with the money',
    );
    expect(giveDetail(to({ owner_id: 'sam', whose: 'Sam Helper' }), 'me')).toMatch(
      /^Only Sam can .* You cannot take it back/,
    );
    expect(giveDetail(to(), 'me')).toMatch(/^Only you can/);
  });

  it('says what is in the way', () => {
    expect(giveBlocked(to())).toBeUndefined();
    expect(giveBlocked(to({ blocked: 'place' }))).toContain('shared space');
    expect(giveBlocked(to({ blocked: 'stored' }))).toContain('Bring it home');
  });
});

describe('giving several things at once', () => {
  const some = { ...to(), item_ids: ['a', 'b'], stored: 0, place: 0 };
  it('says how many can go, only when not all can', () => {
    expect(givesHowMany(some, 2)).toBeUndefined();
    expect(givesHowMany(some, 3)).toBe('2 of the 3 can go.');
    expect(givesHowMany({ ...some, stored: 1, place: 2 }, 5)).toBe(
      '2 of the 5 can go. We store 1 on your account: bring it home first. 2 are in a private place: move them to a shared space first.',
    );
    expect(givesHowMany({ ...some, item_ids: [] }, 1)).toBe('None of these can go now.');
  });
  it('speaks of them', () => {
    expect(giveDetail(to(), 'me', true)).toBe(
      'Only you can change or sell them then. The team still sees them while they are in a shared space.',
    );
  });
  it('is for the owner, while it is not gone', () => {
    expect(canGive({ owner_id: 'me', status: 'stored' }, 'me')).toBe(true);
    expect(canGive({ owner_id: 'me', status: 'sold' }, 'me')).toBe(false);
    expect(canGive({ owner_id: 'sam', status: 'stored' }, 'me')).toBe(false);
  });
});

describe('the owner in a list of what is in a place', () => {
  const w = (over: Partial<WhoseInList>): WhoseInList => ({
    item_id: 'x',
    whose: 'The Millers',
    as_place: false,
    can_change: true,
    can_move: true,
    ...over,
  });
  it('is only there when it is someone else', () => {
    expect(ownerMark(undefined)).toBeUndefined();
    expect(ownerMark(w({ as_place: true }))).toBeUndefined();
    expect(ownerMark(w({ as_place: true, whose: 'The Millers' }), true)).toBe(
      'Belongs to The Millers',
    );
    expect(ownerMark(w({ whose: null }))).toBe('Yours');
    expect(ownerMark(w({ whose: 'Sam Helper' }))).toBe('Belongs to Sam Helper');
  });
});

describe('whose things are on My stuff', () => {
  const list = (key: string, over: Partial<Inventory> = {}): Inventory => ({
    key,
    ownerId: key.replace('team-', ''),
    name: null,
    team: null,
    canManage: true,
    everything: true,
    label: 'Mine',
    ...over,
  });
  const mine = list('robin');
  const millers = list('team-robin', { team: 'The Millers', label: 'The Millers' });
  const sams = list('sam', { name: 'Sam Helper', label: 'Sam Helper' });
  const item = (id: string, owner_id: string, shared = false) => ({ id, owner_id, shared });
  const owned = (item_id: string, whose: string | null): WhoseInList => ({
    item_id,
    whose,
    as_place: false,
    can_change: false,
    can_move: false,
  });
  const kayak = item('kayak', 'robin', true);
  const guitar = item('guitar', 'sam');
  const drill = item('drill', 'robin');
  const items = [kayak, guitar, item('piano', 'alex'), drill, item('amp', 'sam')];
  const owners = {
    guitar: owned('guitar', 'Sam Helper'),
    piano: owned('piano', 'Alex Helper'),
    amp: owned('amp', 'Sam Helper'),
  };

  it('can be filtered by the team, their own, then the others by name', () => {
    expect(ownerChoices({ items, owners }, [mine, millers])).toEqual([
      { key: 'team-robin', label: 'The Millers' },
      { key: 'robin', label: 'Mine' },
      { key: 'alex', label: 'Alex Helper' },
      { key: 'sam', label: 'Sam Helper' },
    ]);
  });

  it('cannot be filtered when all of it is of one', () => {
    expect(ownerChoices({ items: [kayak], owners: {} }, [mine, millers])).toEqual([]);
    expect(ownerChoices({ items: [drill], owners: {} }, [mine])).toEqual([]);
  });

  it('is said for what is not the team’s', () => {
    const marks = items.map((i) => stuffMark(i, owners, [mine, millers]));
    expect(marks).toEqual([
      undefined,
      'Belongs to Sam Helper',
      'Belongs to Alex Helper',
      'Yours',
      'Belongs to Sam Helper',
    ]);
  });

  it('is said for what is not their own, without a team or with several', () => {
    expect(stuffMark(drill, owners, [mine, sams])).toBeUndefined();
    expect(stuffMark(guitar, owners, [mine, sams])).toBe('Belongs to Sam Helper');
    const other = list('team-alex', { name: 'Alex', team: 'The Band', label: 'The Band' });
    expect(stuffMark(kayak, owners, [mine, millers, other])).toBe('Belongs to The Millers');
    expect(stuffMark(drill, owners, [mine, millers, other])).toBeUndefined();
  });
});

describe('placeMark', () => {
  it('says whose a place in a shared space is', () => {
    expect(placeMark(undefined)).toBe('Shared');
    expect(placeMark({ whose: null })).toBe('Mine');
    expect(placeMark({ whose: 'Sam Helper' })).toBe('Sam’s');
    expect(placeMark({ whose: 'sam@storage.test' })).toBe('sam’s');
  });
});
