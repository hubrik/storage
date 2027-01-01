import { ALL_STUFF, countStuff } from '@storage/core';
import { describe, expect, it } from 'vitest';
import { groupsToShow } from './my-stuff';
import { ALL_OPEN } from './openings';

const counts = (group: Record<string, number>) => ({
  ...countStuff([], ALL_STUFF),
  all: Object.values(group).reduce((a, b) => a + b, 0),
  group,
});
const labels = (...args: Parameters<typeof groupsToShow>) =>
  groupsToShow(...args).map((g) => `${g.label} ${g.n}`);
const CLOSED = { storage: false, selling: false, money: false };

describe('the groups to choose from on My stuff', () => {
  it('shows all but what is on its way, with everything open', () => {
    expect(labels(counts({ stored: 2 }), 'all', ALL_OPEN)).toEqual([
      'All 2',
      'Stored 2',
      'For sale 0',
      'Coming home 0',
      'Sold 0',
    ]);
  });
  it('has nothing to choose while all is at home and nothing else is open', () => {
    expect(labels(counts({ stored: 2 }), 'all', CLOSED)).toEqual([]);
  });
  it('shows a group that has something in it, open or not', () => {
    expect(labels(counts({ stored: 2, sold: 1 }), 'all', CLOSED)).toEqual(['All 3', 'Sold 1']);
  });
  it('keeps the one that is on', () => {
    expect(labels(counts({}), 'stored', CLOSED)).toEqual(['All 0', 'Stored 0']);
  });
});
