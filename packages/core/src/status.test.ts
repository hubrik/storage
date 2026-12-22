import { describe, expect, it } from 'vitest';
import { ALLOWED_TRANSITIONS, ITEM_STATUSES, canTransition, customerGroup } from './status';

describe('item status rules', () => {
  it('allows every transition in the plan', () => {
    for (const [from, to] of ALLOWED_TRANSITIONS) expect(canTransition(from, to)).toBe(true);
  });

  it('blocks everything else', () => {
    const froms = [null, ...ITEM_STATUSES];
    let blocked = 0;
    for (const from of froms)
      for (const to of ITEM_STATUSES) {
        const listed = ALLOWED_TRANSITIONS.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to)).toBe(listed);
        if (!listed) blocked++;
      }
    expect(blocked).toBe(froms.length * ITEM_STATUSES.length - ALLOWED_TRANSITIONS.length);
  });

  it('cannot skip from stored to sold', () => {
    expect(canTransition('stored', 'sold')).toBe(false);
    expect(canTransition('returned', 'stored')).toBe(false);
  });

  it('groups statuses for the customer gallery', () => {
    expect(customerGroup('ready')).toBe('coming_home');
    expect(customerGroup('handed_over')).toBe('sold');
  });
});
