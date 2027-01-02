import { ALL_STUFF } from '@storage/core';
import { describe, expect, it } from 'vitest';
import { shelveStuff, stuffChoices, toggleStuff } from './my-stuff';
import { guessChoices, sortLine, sortLineOf, sortNews, type Sorting } from './sorting';
import { categoryName, type Category } from './categories';

const categories: Category[] = [
  {
    slug: 'outdoors',
    name: 'Camping and sports',
    kinds: [
      { slug: 'climbing', name: 'Climbing' },
      { slug: 'camping', name: 'Camping' },
    ],
  },
  { slug: 'papers', name: 'Papers', kinds: [{ slug: 'photos', name: 'Photos' }] },
];

describe('names and filters', () => {
  it('names a category with its kind', () => {
    expect(categoryName(categories, 'outdoors', 'climbing')).toBe('Camping and sports · Climbing');
    expect(categoryName(categories, 'outdoors', null)).toBe('Camping and sports');
    expect(categoryName(categories, 'moon', 'climbing')).toBeUndefined();
  });
  it('offers the kinds of the categories that are on, and drops them with their category', () => {
    const kinds = (on: string[]) =>
      stuffChoices(categories, { kinds: on }).flatMap((c) =>
        c.part === 'types' ? c.choices.map((k) => k.key) : [],
      );
    expect(kinds([])).toEqual([]);
    expect(kinds(['outdoors'])).toEqual(['climbing', 'camping']);
    const both = { ...ALL_STUFF, kinds: ['outdoors', 'papers'], types: ['climbing', 'photos'] };
    expect(toggleStuff(both, 'kinds', 'outdoors', categories)).toMatchObject({
      kinds: ['papers'],
      types: ['photos'],
    });
    expect(toggleStuff(both, 'types', 'photos', categories).types).toEqual(['climbing']);
  });
});

describe('shelveStuff', () => {
  const some = (n: number, category: string | null, kind: string | null) =>
    Array.from({ length: n }, () => ({ category, kind }));
  const headings = (things: ReturnType<typeof some>) =>
    shelveStuff(things, categories).map((s) => [s.category, s.count, s.kind, s.things.length]);

  it('gives a category its kinds once there are enough things', () => {
    expect(
      headings([
        ...some(1, null, null),
        ...some(1, 'papers', 'photos'),
        ...some(2, 'outdoors', 'camping'),
        ...some(1, 'outdoors', null),
        ...some(3, 'outdoors', 'climbing'),
      ]),
    ).toEqual([
      ['Camping and sports', 6, 'Climbing', 3],
      [undefined, 6, 'Camping', 2],
      [undefined, 6, 'Other', 1],
      ['Papers', 1, undefined, 1],
      ['No category yet', 1, undefined, 1],
    ]);
  });
  it('keeps a small category together, and has no heading when nothing is sorted', () => {
    expect(
      headings([...some(2, 'outdoors', 'camping'), ...some(2, 'outdoors', 'climbing')]),
    ).toEqual([['Camping and sports', 4, undefined, 4]]);
    expect(headings(some(3, null, null))).toEqual([[undefined, 3, undefined, 3]]);
    expect(headings(some(1, 'gone', null))).toEqual([[undefined, 1, undefined, 1]]);
  });
});

describe('what there is to say about sorting', () => {
  const sortId = '00000000-0000-4000-8000-000000000001';
  const idle: Sorting = { on: true, waiting: 0, sort_id: null, sorted_at: null, ask: false };
  const thing = (over: object) => ({
    status: 'stored' as const,
    category: null,
    sort_guesses: null,
    sorted_in: null,
    ...over,
  });
  const line = (sorting: Sorting, things: ReturnType<typeof thing>[]) =>
    sortLine(sortNews(sorting, things));
  const unsure = thing({ sort_guesses: [{ category: 'papers', kind: null }] });
  const sorted = thing({ category: 'papers', sorted_in: sortId });

  it('is about the first account with something to check, or else the first with any news', () => {
    const [me, sam] = [
      { of: { ownerId: 'me' }, sorting: idle },
      { of: { ownerId: 'sam' }, sorting: idle },
    ];
    const mine = { ...thing({}), owner_id: 'me' };
    const sams = { ...unsure, owner_id: 'sam' };
    expect(sortLineOf([me, sam], [mine, sams])).toMatchObject({
      label: 'Check these',
      account: sam,
    });
    expect(sortLineOf([me, sam], [mine])).toMatchObject({ label: 'Sort with AI', account: me });
    expect(sortLineOf([me], [sams])).toBeUndefined();
  });

  it('puts what needs a person first', () => {
    const now = { ...idle, waiting: 2, sort_id: sortId };
    expect(line(now, [unsure, sorted, thing({}), thing({})])).toEqual({
      label: 'Check these',
      detail: 'The AI could not place 1 thing. Sorting 2 things now.',
      toDo: true,
    });
    expect(line(now, [sorted, thing({}), thing({})])?.label).toBe('Sorting with AI');
    expect(line({ ...idle, sort_id: sortId }, [sorted, thing({})])?.label).toBe('Sorted with AI');
    expect(line(idle, [sorted, thing({})])).toMatchObject({
      label: 'Sort with AI',
      detail: '1 thing without a category',
    });
  });
  it('is silent when there is nothing to do', () => {
    expect(line(idle, [sorted])).toBeNull();
    expect(line({ ...idle, on: false }, [thing({})])).toBeNull();
    expect(line(idle, [{ ...unsure, status: 'returned' as never }])).toBeNull();
  });
  it('leaves out a guess that is no longer a category', () => {
    expect(
      guessChoices(
        [
          { category: 'outdoors', kind: 'climbing' },
          { category: 'moon', kind: null },
        ],
        categories,
      ).map((g) => g.label),
    ).toEqual(['Camping and sports · Climbing']);
    expect(guessChoices(null, categories)).toEqual([]);
  });
});
