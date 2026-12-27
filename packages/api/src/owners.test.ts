import { describe, expect, it } from 'vitest';
import {
  giveBlocked,
  giveDetail,
  giveLabel,
  ownerMark,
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
    expect(ownerMark(w({ whose: null }))).toBe('Yours');
    expect(ownerMark(w({ whose: 'Sam Helper' }))).toBe('Belongs to Sam Helper');
  });
});
