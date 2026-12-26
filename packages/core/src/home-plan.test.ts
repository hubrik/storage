import { describe, expect, it } from 'vitest';
import {
  canAddPlace,
  canAddRoom,
  freeLine,
  thingsLeft,
  usedLine,
  type HomePlan,
} from './home-plan';

const free: HomePlan = {
  unlimited: false,
  rooms: 1,
  things: 12,
  free_rooms: 1,
  free_things: 50,
  price_cents: 1500,
  status: null,
  paid_until: null,
  cancels: false,
};

describe('the plan for home', () => {
  it('counts what is left of what is free', () => {
    expect(thingsLeft(free)).toBe(38);
    expect(canAddRoom(free)).toBe(false);
    expect(canAddRoom({ ...free, rooms: 0 })).toBe(true);
    expect(canAddPlace(free, 0)).toBe(true);
    expect(canAddPlace(free, 1)).toBe(false);
    expect(freeLine(free)).toBe('1 room and 50 things');
    expect(usedLine(free)).toBe('1 of 1 room and 12 of 50 things');
  });

  it('has nothing left, never less, for someone over the limit', () => {
    expect(thingsLeft({ ...free, things: 163 })).toBe(0);
  });

  it('has no limit on the plan', () => {
    const paid = { ...free, unlimited: true, rooms: 3, things: 1 };
    expect(thingsLeft(paid)).toBeNull();
    expect(canAddRoom(paid)).toBe(true);
    expect(canAddPlace(paid, 9)).toBe(true);
    expect(usedLine(paid)).toBe('3 rooms and 1 thing');
  });
});
