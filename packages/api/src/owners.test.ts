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
  type GoesTo,
  type WhoseInList,
} from './owners';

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

describe('filtering the list of a team by whose it is', () => {
  const millers = { ownerId: 'robin', team: 'The Millers' };
  const item = (id: string, owner_id: string, shared = false) => ({ id, owner_id, shared });
  const owned = (item_id: string, whose: string | null): WhoseInList => ({
    item_id,
    whose,
    as_place: false,
    can_change: false,
    can_move: false,
  });

  it('offers the team, their own, then the others by name', () => {
    const items = [
      item('kayak', 'robin', true),
      item('guitar', 'sam'),
      item('piano', 'alex'),
      item('drill', 'robin'),
      item('amp', 'sam'),
    ];
    const owners = {
      guitar: owned('guitar', 'Sam Helper'),
      piano: owned('piano', 'Alex Helper'),
      drill: owned('drill', null),
      amp: owned('amp', 'Sam Helper'),
    };
    expect(ownerChoices({ items, owners }, millers)).toEqual([
      { key: 'team-robin', label: 'The Millers' },
      { key: 'robin', label: 'Mine' },
      { key: 'alex', label: 'Alex Helper' },
      { key: 'sam', label: 'Sam Helper' },
    ]);
  });

  it('offers nothing when all of it is the team’s, or it is the list of one person', () => {
    expect(ownerChoices({ items: [item('kayak', 'robin', true)], owners: {} }, millers)).toEqual(
      [],
    );
    expect(
      ownerChoices(
        { items: [item('drill', 'robin')], owners: { drill: owned('drill', null) } },
        { ownerId: 'robin', team: null },
      ),
    ).toEqual([]);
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
