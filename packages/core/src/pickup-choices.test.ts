import { describe, expect, it } from 'vitest';
import {
  addOne,
  countOf,
  lastOf,
  MAX_PICKUP_THINGS,
  namedThings,
  PICKUP_CHOICES,
  type PickupChoice,
  type PickupThing,
} from './pickup-choices';

const choice = (title: string): PickupChoice => {
  const found = PICKUP_CHOICES.find((c) => c.title === title);
  if (!found) throw new Error(`No choice called ${title}`);
  return found;
};
const box = choice('Box');
const bike = choice('Bike');
const ids = () => {
  let n = 0;
  return () => `new-${++n}`;
};

describe('pickup choices', () => {
  it('counts one thing for each tap', () => {
    const next = ids();
    let things: PickupThing[] = [];
    for (const c of [box, box, bike]) things = addOne(things, c, [], next);
    expect(things.map((t) => t.id)).toEqual(['new-1', 'new-2', 'new-3']);
    expect(countOf(things, box)).toBe(2);
    expect(things[2]).toMatchObject({ title: 'Bike', size: 'large' });
    expect(lastOf(things, box)?.id).toBe('new-2');
    expect(lastOf([], box)).toBeUndefined();
  });

  it('brings back one taken off before making a new one', () => {
    const kept = { id: 'kept', title: 'Box' };
    const once = addOne([], box, [kept], ids());
    expect(once).toEqual([kept]);
    expect(addOne(once, box, [kept], ids()).map((t) => t.id)).toEqual(['kept', 'new-1']);
  });

  it('keeps things with a name of their own apart', () => {
    const lamp = { id: 'a', title: 'Lamp' };
    expect(namedThings([lamp, { id: 'b', title: 'Box' }])).toEqual([lamp]);
  });

  it('shows what comes from home by its name, also when it is called like a choice', () => {
    const mine = { id: 'a', title: 'Bike', fromHome: true };
    const things = addOne([mine], bike, [], ids());
    expect(namedThings(things)).toEqual([mine]);
    expect(countOf(things, bike)).toBe(1);
    expect(lastOf([mine], bike)).toBeUndefined();
    expect(addOne([], bike, [mine], ids())[0]?.id).toBe('new-1');
  });

  it('stops at the most a pickup can hold', () => {
    const full = Array.from({ length: MAX_PICKUP_THINGS }, (_, i) => ({
      id: String(i),
      title: 'Box',
    }));
    expect(addOne(full, box, [], ids())).toHaveLength(MAX_PICKUP_THINGS);
  });

  it('has a different name for each choice', () => {
    expect(new Set(PICKUP_CHOICES.map((c) => c.title)).size).toBe(PICKUP_CHOICES.length);
  });
});
