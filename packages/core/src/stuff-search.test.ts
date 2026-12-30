import { describe, expect, it } from 'vitest';
import {
  ALL_STUFF,
  countStuff,
  filterStuff,
  findThings,
  mainPhoto,
  needsOf,
  searchable,
  sortStuff,
  STUFF_SORTS,
  stuffFilterCount,
  totalWorth,
  worthOf,
  type StuffFacts,
} from './stuff-search';

const NOW = new Date('2026-12-22T12:00:00Z');
const SAME = Object.entries({
  couch: 'sofa',
  sofa: 'sofa',
  bike: 'bike',
  bicycle: 'bike',
  nightstand: 'nightstand',
  'bedside table': 'nightstand',
  bbq: 'bbq',
  grill: 'bbq',
}).map(([word, means]) => ({ word, means }));

const things = [
  ['Kids’ bike', '16 inch wheels', 'Bin B-21', 'Bikes'],
  ['4-person tent', 'MEC', 'Bin B-14', 'Camping, water and sports'],
  ['Grey sofa', 'Bin B-2', 'Furniture'],
  ['Snowboard and bindings', 'Burton', 'Bin B-14'],
  ['Café chairs', 'Oversized spot O-2'],
  ['Nightstand', 'Bin B-140'],
  ['Moving boxes', null, undefined],
].map((parts) => ({ name: parts[0], find: searchable(parts) }));
const find = (q: string) => findThings(q, things, SAME).found.map((t) => t.name);

describe('finding your things', () => {
  it('finds everything with nothing typed', () => {
    expect(find('  ')).toHaveLength(things.length);
    expect(find(' !! ')).toHaveLength(things.length);
  });
  it.each([
    ['sno', ['Snowboard and bindings']],
    ['board', ['Snowboard and bindings']],
    ['tent mec', ['4-person tent']],
    ['tent burton', []],
    ['CAFE CHAIR', ['Café chairs']],
    ["kid's bikes", ['Kids’ bike']],
    ['the box', ['Moving boxes']],
    ['boxes', ['Moving boxes']],
    ['4-person', ['4-person tent']],
    ['4 person', ['4-person tent']],
    ['couch', ['Grey sofa']],
    ['couches', ['Grey sofa']],
    ['bicycle', ['Kids’ bike']],
    ['bedside table', ['Nightstand']],
    ['zebra', []],
  ])('%s', (query, names) => expect(find(query)).toEqual(names));

  it('finds a bin by its name, however it is typed', () => {
    const inIt = ['4-person tent', 'Snowboard and bindings', 'Nightstand'];
    expect(find('b-14')).toEqual(inIt);
    expect(find('B14')).toEqual(inIt);
    expect(find('b-140')).toEqual(['Nightstand']);
    expect(find('b-21')).toEqual(['Kids’ bike']);
  });

  it('forgives small typing mistakes, and says so', () => {
    expect(findThings('snowbaord', things, SAME)).toMatchObject({
      close: true,
      found: [{ name: 'Snowboard and bindings' }],
    });
    expect(find('nihgtstand')).toEqual(['Nightstand']);
    expect(findThings('snowboard', things, SAME).close).toBe(false);
    // Short words and numbers are not guessed at.
    expect(find('tant')).toEqual(['4-person tent']);
    expect(find('tnt')).toEqual([]);
    expect(find('b-99')).toEqual([]);
  });
});

const fact = (over: Partial<StuffFacts>): StuffFacts => ({
  id: over.name ?? 'x',
  name: 'Thing',
  status: 'stored',
  category: 'home',
  kind: null,
  size: 'small',
  place: { name: 'B-1', kind: 'bin' },
  hasPhoto: true,
  worth: null,
  since: '2026-12-01T00:00:00Z',
  ...over,
});
const stuff = [
  fact({
    name: 'Kayak',
    category: 'outdoors',
    size: 'oversized',
    place: { name: 'O-2', kind: 'spot' },
    since: '2026-01-05T00:00:00Z',
  }),
  fact({ name: 'apron', category: 'kitchen', place: { name: 'B-10', kind: 'bin' } }),
  fact({
    name: 'Tent',
    category: 'outdoors',
    status: 'for_sale',
    size: 'medium',
    place: { name: 'B-9', kind: 'bin' },
    since: '2026-02-01T00:00:00Z',
  }),
  fact({ id: 'box', name: null, category: null, size: null, since: '2026-12-02T00:00:00Z' }),
  fact({
    name: 'Lamp',
    status: 'expected',
    place: null,
    hasPhoto: false,
    since: '2026-12-20T00:00:00Z',
  }),
];
const ids = (all: StuffFacts[]) => all.map((t) => t.id);

describe('filters', () => {
  it('tell the things of a team from those of one person', () => {
    const all = [fact({ name: 'Kayak', owner: 'team' }), fact({ name: 'Guitar', owner: 'sam' })];
    expect(ids(filterStuff(all, ALL_STUFF, NOW))).toEqual(['Kayak', 'Guitar']);
    expect(ids(filterStuff(all, { ...ALL_STUFF, owners: ['sam'] }, NOW))).toEqual(['Guitar']);
    expect(countStuff(all, ALL_STUFF, NOW).owners).toEqual({ team: 1, sam: 1 });
  });
  it('find what is tagged with any of the tags picked', () => {
    const all = [
      fact({ name: 'Bike', tags: ['sell', 'repair'] }),
      fact({ name: 'Books', tags: ['donate'] }),
      fact({ name: 'Lamp' }),
    ];
    expect(ids(filterStuff(all, { ...ALL_STUFF, tags: ['repair'] }, NOW))).toEqual(['Bike']);
    expect(ids(filterStuff(all, { ...ALL_STUFF, tags: ['sell', 'donate'] }, NOW))).toEqual([
      'Bike',
      'Books',
    ]);
    expect(countStuff(all, ALL_STUFF, NOW).tags).toEqual({ sell: 1, repair: 1, donate: 1 });
  });
  it('take any choice within a part, and every part', () => {
    const f = { ...ALL_STUFF, kinds: ['outdoors', 'kitchen'] };
    expect(ids(filterStuff(stuff, f, NOW))).toEqual(['Kayak', 'apron', 'Tent']);
    expect(ids(filterStuff(stuff, { ...f, places: ['bin'] }, NOW))).toEqual(['apron', 'Tent']);
    expect(ids(filterStuff(stuff, { ...f, group: 'for_sale' }, NOW))).toEqual(['Tent']);
    expect(ids(filterStuff(stuff, { ...ALL_STUFF, kinds: [''] }, NOW))).toEqual(['box']);
    expect(ids(filterStuff(stuff, { ...ALL_STUFF, places: ['not_here'] }, NOW))).toEqual(['Lamp']);
    expect(stuffFilterCount({ ...f, group: 'sold', sizes: ['small'] })).toBe(3);
  });

  it('tell a bin of ours from a bin at home', () => {
    const both = [fact({ name: 'Drill', own: true }), fact({ name: 'Mixer' })];
    expect(ids(filterStuff(both, { ...ALL_STUFF, places: ['own'] }, NOW))).toEqual(['Drill']);
    expect(ids(filterStuff(both, { ...ALL_STUFF, places: ['bin'] }, NOW))).toEqual(['Mixer']);
  });

  it('know what needs you', () => {
    expect(ids(filterStuff(stuff, { ...ALL_STUFF, needs: ['details'] }, NOW))).toEqual([
      'box',
      'Lamp',
    ]);
    // The tent is as old, but it is already for sale.
    expect(ids(filterStuff(stuff, { ...ALL_STUFF, needs: ['long_stored'] }, NOW))).toEqual([
      'Kayak',
    ]);
    expect(needsOf(fact({ status: 'sold', category: null }), NOW)).toEqual([]);
  });

  it('counts say what each choice would leave', () => {
    const f = { ...ALL_STUFF, group: 'stored' as const, kinds: ['outdoors'] };
    const counts = countStuff(stuff, f, NOW);
    expect(counts.all).toBe(2);
    expect(counts.group).toEqual({ stored: 1, for_sale: 1 });
    expect(counts.kinds).toEqual({ outdoors: 1, kitchen: 1, '': 1 });
    for (const kind of ['outdoors', 'kitchen', ''])
      expect(filterStuff(stuff, { ...f, kinds: [kind] }, NOW)).toHaveLength(
        counts.kinds[kind] ?? 0,
      );
  });
});

describe('order', () => {
  it.each([
    ['newest', ['Lamp', 'box', 'apron', 'Tent', 'Kayak']],
    ['oldest', ['Kayak', 'Tent', 'apron', 'box', 'Lamp']],
    ['name', ['apron', 'Kayak', 'Lamp', 'Tent', 'box']],
    // B-9 before B-10; not here yet goes last.
    ['place', ['box', 'Tent', 'apron', 'Kayak', 'Lamp']],
    ['size', ['Kayak', 'Tent', 'Lamp', 'apron', 'box']],
  ] as const)('%s', (sort, order) => expect(ids(sortStuff(stuff, sort))).toEqual(order));
  // By category has its own test, under kinds.
  it('is tested for every choice', () => expect(STUFF_SORTS).toHaveLength(7));
  it('worth the most first, and no price yet last', () => {
    const some = [null, 500, 9000].map((worth) => fact({ name: `${worth}`, worth }));
    expect(ids(sortStuff(some, 'worth'))).toEqual(['9000', '500', 'null']);
  });
});

describe('worth', () => {
  it('is what the owner asks, or else the estimate', () => {
    expect(worthOf({ list_price: 5000, estimated_value: 3000 })).toBe(5000);
    expect(worthOf({ list_price: null, estimated_value: 0 })).toBe(0);
    expect(worthOf({ list_price: null, estimated_value: null })).toBeNull();
  });
  it('adds up what is still theirs, and counts what has no price', () => {
    expect(
      totalWorth([
        fact({ worth: 5000 }),
        fact({ worth: 0 }),
        fact({ status: 'expected', worth: 1000 }),
        fact({ worth: null }),
        fact({ status: 'sold', worth: 99900 }),
        fact({ status: 'returned', worth: null }),
      ]),
    ).toEqual({ cents: 6000, priced: 3, waiting: 1 });
  });
});

describe('kinds within a category', () => {
  const sports = [
    fact({ name: 'Rope', category: 'outdoors', kind: 'climbing' }),
    fact({ name: 'Tent', category: 'outdoors', kind: 'camping' }),
    fact({ name: 'Axe', category: 'outdoors' }),
    fact({ name: 'Album', category: 'papers', kind: 'photos' }),
    fact({ name: 'Unknown', category: null }),
  ];
  it('filters and counts them', () => {
    const f = { ...ALL_STUFF, kinds: ['outdoors'], types: ['climbing'] };
    expect(filterStuff(sports, f, NOW).map((t) => t.name)).toEqual(['Rope']);
    expect(countStuff(sports, f, NOW).types).toEqual({ climbing: 1, camping: 1 });
  });
  it('sorts by category, then kind, then name, and leaves the rest for last', () => {
    expect(sortStuff(sports, 'category').map((t) => t.name)).toEqual([
      'Tent',
      'Rope',
      'Axe',
      'Album',
      'Unknown',
    ]);
  });
  it('never nudges anyone about papers and keepsakes', () => {
    const album = fact({ category: 'papers', since: '2020-01-01T00:00:00Z' });
    expect(needsOf(album, NOW)).toEqual([]);
  });
});

describe('main photo', () => {
  const photo = (kind: string, created_at: string, is_main = false) => ({
    kind,
    created_at,
    is_main,
  });
  it('is the one picked, else the clearest, and the door photo last', () => {
    const door = photo('door_verification', '1');
    const own = photo('customer_pre', '0');
    const first = photo('intake', '2');
    const second = photo('intake', '3');
    expect(mainPhoto([door, own, second, first])).toBe(first);
    expect(mainPhoto([door])).toBe(door);
    expect(mainPhoto([])).toBeUndefined();
    const picked = photo('door_verification', '9', true);
    expect(mainPhoto([first, picked])).toBe(picked);
  });
});

it('is quick with a thousand things', () => {
  const many = Array.from({ length: 1000 }, (_, i) => ({
    ...fact({ id: `${i}`, name: `Thing ${i}` }),
    find: searchable([`Thing ${i} of many`, 'Some notes about it, a few words long', `Bin B-${i}`]),
  }));
  const start = Date.now();
  for (const q of ['t', 'th', 'thing 5', 'nottes', 'zzzzzz']) {
    const { found } = findThings(q, many, SAME);
    countStuff(found, ALL_STUFF, NOW);
    sortStuff(filterStuff(found, ALL_STUFF, NOW), 'name');
  }
  // Loose, for slow machines.
  expect(Date.now() - start).toBeLessThan(1500);
});
