import { describe, expect, it } from 'vitest';
import {
  aPlace,
  gridForBin,
  levelOf,
  mainPlaces,
  nestedPlaces,
  choicesByName,
  choicesForAdding,
  choicesForNew,
  choicesForPlace,
  choicesForPuttingAway,
  choicesForThing,
  newPlacesForPuttingAway,
  nextName,
  onMap,
  kindsFor,
  otherKind,
  ownPlacesIn,
  placeLine,
  placesInLine,
  placeCanUseLabel,
  placeNeedsLabel,
  thingCanUseLabel,
  thingNeedsPlace,
  thingsInside,
  withMap,
  type OwnPlace,
} from './own-places';

const place = (
  id: string,
  kind: OwnPlace['kind'],
  parent_id: string | null,
  name: string,
  more: Partial<OwnPlace> = {},
): OwnPlace => ({
  id,
  kind,
  parent_id,
  name,
  label: null,
  things: 0,
  width: null,
  depth: null,
  height: null,
  photo_path: null,
  floor: null,
  levels: null,
  slots: null,
  level: null,
  shared: false,
  slot: null,
  ...more,
});

const places = [
  place('bin10', 'bin', 'shelf', 'Bin 10', { label: 'PKAAAAAA', things: 3 }),
  place('bin2', 'bin', 'shelf', 'Bin 2'),
  place('shelf', 'shelf', 'crawl', 'Left shelf', { things: 1 }),
  place('crawl', 'locker', 'home', 'Crawlspace'),
  place('den', 'locker', 'home', 'Den'),
  place('home', 'site', null, 'Home'),
  place('cabin', 'site', null, 'Cabin'),
];
const the = (id: string): OwnPlace => {
  const found = places.find((p) => p.id === id);
  if (!found) throw new Error(`No ${id}`);
  return found;
};
const names = (all: { place: OwnPlace; allowed: boolean }[]) =>
  all.map((c) => (c.allowed ? c.place.name : `(${c.place.name})`));

describe('own places', () => {
  it('has a map of the outermost places with something in them', () => {
    const of = (listed: OwnPlace[], all = places) => withMap(listed, all).map((p) => p.id);
    // Nothing is in the cabin.
    expect(of(places)).toEqual(['home']);
    // Only a room of a home is shared: its map, and no map of a bin or shelf by itself.
    expect(of([the('crawl'), the('shelf')])).toEqual(['crawl']);
    expect(of([the('shelf'), the('bin2')])).toEqual([]);
    // What is in it need not be in the list.
    expect(of([the('crawl')])).toEqual(['crawl']);
  });

  it('lists what is in a place, by kind and then by name', () => {
    expect(ownPlacesIn(places, null).map((p) => p.name)).toEqual(['Cabin', 'Home']);
    expect(ownPlacesIn(places, 'shelf').map((p) => p.name)).toEqual(['Bin 2', 'Bin 10']);
  });
  it('says which places are straight in a place', () => {
    expect(placesInLine(places, 'home')).toBe('2 areas');
    expect(placesInLine(places, 'shelf')).toBe('2 bins');
    expect(placesInLine(places, 'cabin')).toBe('');
  });
  it('lists every place under what it is in', () => {
    const all = [...places, place('spot', 'spot', 'crawl', 'By the hatch')];
    expect(nestedPlaces(all).map((p) => `${p.depth} ${p.place.name}`)).toEqual([
      '0 Cabin',
      '0 Home',
      '1 Crawlspace',
      '2 Left shelf',
      '3 Bin 2',
      '3 Bin 10',
      '2 By the hatch',
      '1 Den',
    ]);
    // A shared shelf without its room starts the list.
    expect(nestedPlaces([the('shelf'), the('bin2')]).map((p) => p.depth)).toEqual([0, 1]);
  });
  it('lists what can be picked from A to Z on every level', () => {
    const all = [...places, place('spot', 'spot', 'crawl', 'By the hatch')];
    const can = new Set(['bin10', 'bin2', 'spot', 'shelf', 'den']);
    expect(names(choicesByName(all, can))).toEqual([
      '(Home)',
      '(Crawlspace)',
      'By the hatch',
      'Left shelf',
      'Bin 2',
      'Bin 10',
      'Den',
    ]);
  });
  it('names an area as one', () => {
    expect([aPlace('bin'), aPlace('locker')]).toEqual(['a bin', 'an area']);
    expect(nextName(places, 'locker')).toBe('Area 1');
  });
  it('shows the whole places with their floors and areas', () => {
    expect(mainPlaces(places).map((p) => `${p.depth} ${p.place.name}`)).toEqual([
      '0 Cabin',
      '0 Home',
      '1 Crawlspace',
      '1 Den',
    ]);
    expect(mainPlaces([the('bin2')]).map((p) => p.place.name)).toEqual(['Bin 2']);
  });
  it('goes from the top down where things are above each other', () => {
    const floors = [
      place('low', 'floor', 'home', 'Basement', { floor: 1 }),
      place('mid', 'floor', 'home', 'Main', { floor: 2 }),
      place('up', 'floor', 'home', 'Upstairs', { floor: 3 }),
    ];
    expect(ownPlacesIn(floors.concat(the('home')), 'home').map((p) => p.name)).toEqual([
      'Upstairs',
      'Main',
      'Basement',
    ]);
    const shelf = place('s', 'shelf', 'crawl', 'Rack', { levels: 2, slots: 2 });
    const rack = [
      shelf,
      place('a', 'bin', 's', 'Bin 1', { level: 1, slot: 2 }),
      place('b', 'bin', 's', 'Bin 2', { level: 2, slot: 1 }),
      // Nobody has said where this one is: it gets the first free place from the bottom.
      place('c', 'bin', 's', 'Bin 3'),
    ];
    expect(ownPlacesIn(rack, 's').map((p) => [p.name, levelOf(rack, p)])).toEqual([
      ['Bin 2', 2],
      ['Bin 3', 1],
      ['Bin 1', 1],
    ]);
    expect(levelOf(places, the('bin2'))).toBeNull();
  });
  it('shows a shared bin whose room is not shared', () => {
    expect(ownPlacesIn([the('bin10')], null).map((p) => p.name)).toEqual(['Bin 10']);
    expect(placeLine([the('bin10')], 'bin10')).toBe('Bin 10');
  });
  it('finds a place on the map of the room around it', () => {
    const at = (all: OwnPlace[], id: string) => {
      const found = onMap(all, id);
      return found && [found.room.name, found.drawn.name];
    };
    expect(at(places, 'shelf')).toEqual(['Crawlspace', 'Left shelf']);
    expect(at(places, 'bin10')).toEqual(['Crawlspace', 'Left shelf']);
    expect(at(places, 'crawl')).toEqual(['Home', 'Crawlspace']);
    expect(at(places, 'home')).toBeNull();
    // Shared without the room it is in.
    expect(at([the('bin10'), the('shelf')], 'bin10')).toBeNull();
    const floors = [
      place('up', 'floor', 'home', 'Upstairs'),
      place('attic', 'locker', 'up', 'Attic'),
      the('home'),
    ];
    expect(at(floors, 'attic')).toEqual(['Upstairs', 'Attic']);
    expect(at(floors, 'up')).toBeNull();
  });
  it('counts everything inside, and says where a place is', () => {
    expect(thingsInside(places, 'home')).toBe(4);
    expect(placeLine(places, 'bin10')).toBe('Bin 10, Left shelf, Crawlspace, Home');
    expect(placeLine(places, null)).toBe('');
  });
  it('offers a thing every place but its own, and no bin when it is too big', () => {
    expect(names(choicesForThing(places, { location_id: 'bin2', oversized: false }))).toEqual([
      'Cabin',
      'Home',
      'Crawlspace',
      'Left shelf',
      'Bin 10',
      'Den',
    ]);
    expect(names(choicesForThing(places, { location_id: null, oversized: true }))).not.toContain(
      'Bin 2',
    );
  });
  it('offers new things every place, also a bin without a label', () => {
    expect(names(choicesForAdding(places))).toEqual([
      'Cabin',
      'Home',
      'Crawlspace',
      'Left shelf',
      'Bin 2',
      'Bin 10',
      'Den',
    ]);
  });
  it('offers a new shelf rooms only, and a new floor whole places only', () => {
    expect(names(choicesForNew(places, 'shelf'))).toEqual(['(Home)', 'Crawlspace', 'Den']);
    expect(names(choicesForNew(places, 'floor'))).toEqual(['Cabin', 'Home']);
    expect(choicesForNew(places, 'site')).toEqual([]);
  });
  it('offers a shelf other rooms only', () => {
    expect(names(choicesForPlace(places, the('shelf')))).toEqual(['(Home)', 'Den']);
    expect(names(choicesForPlace(places, the('bin10')))).toEqual([
      'Cabin',
      'Home',
      'Crawlspace',
      'Den',
    ]);
    expect(choicesForPlace(places, the('home'))).toEqual([]);
  });
  it('changes an area into a floor, and a floor without areas into an area', () => {
    const up = place('up', 'floor', 'home', 'Upstairs');
    const all = [...places, up];
    expect(otherKind(all, the('crawl'), false)).toBe('floor');
    expect(otherKind(all, up, true)).toBe('locker');
    expect(otherKind(all, up, false)).toBeNull();
    expect(otherKind([...all, place('attic', 'locker', 'up', 'Attic')], up, true)).toBeNull();
    expect(otherKind(all, the('shelf'), true)).toBeNull();
    // A floor takes shelves, so what was in the area can stay.
    expect(names(choicesForPlace(all, the('shelf')))).toEqual(['(Home)', 'Upstairs', 'Den']);
  });
  it('knows what a place added as the wrong one can become', () => {
    const all = [
      place('home', 'site', null, 'Home'),
      place('main', 'floor', 'home', 'Main'),
      place('den', 'locker', 'main', 'Den'),
      place('full', 'shelf', 'den', 'Full'),
      place('box', 'bin', 'full', 'Box'),
      place('empty', 'shelf', 'den', 'Empty'),
      place('loose', 'bin', 'home', 'Loose'),
      place('shed', 'locker', 'home', 'Shed'),
      place('nook', 'locker', 'main', 'Nook', { shared: true }),
    ];
    const kinds = (id: string, room = true) =>
      all.flatMap((p) => (p.id === id ? kindsFor(all, p, room) : []));
    expect(kinds('empty')).toEqual(['bin', 'locker']);
    expect(kinds('empty', false)).toEqual(['bin']);
    expect(kinds('full')).toEqual(['locker']);
    expect(kinds('box')).toEqual(['shelf', 'locker']);
    // No shelf straight in a whole place.
    expect(kinds('loose')).toEqual(['locker']);
    expect(kinds('shed')).toEqual(['floor', 'bin']);
    expect(kinds('den')).toEqual(['floor']);
    // Shared apart from what it is in, which a shelf or bin cannot be.
    expect(kinds('nook')).toEqual(['floor']);
    expect(kinds('home')).toEqual([]);
  });
  it('makes room on a shelf for a bin that is being moved', () => {
    const shelf = place('s', 'shelf', 'crawl', 'S', { levels: 2, slots: 1 });
    const a = place('a', 'bin', 's', 'A', { level: 1, slot: 1 });
    const b = place('b', 'bin', 's', 'B');
    const c = place('c', 'bin', 'other', 'C');
    // On its own shelf it leaves its place, and the other one stays where it is drawn.
    expect(gridForBin([shelf, a, b], shelf, a)).toEqual({
      levels: 2,
      slots: 1,
      places: { b: { level: 2, slot: 1 } },
    });
    // From elsewhere onto a full shelf, which gets longer.
    expect(gridForBin([shelf, a, b, c], shelf, c)?.slots).toBe(2);
    expect(gridForBin(places, the('shelf'), the('bin10'))).toBeNull();
  });
  it('knows what still needs a label', () => {
    expect(places.filter(placeNeedsLabel).map((p) => p.id)).toEqual(['bin2']);
    const bare = (kind: OwnPlace['kind']) => placeCanUseLabel(place('x', kind, null, 'X'));
    expect(['locker', 'shelf', 'spot'].map((k) => bare(k as OwnPlace['kind']))).toEqual([
      true,
      true,
      true,
    ]);
    expect([bare('site'), bare('floor')]).toEqual([false, false]);
    expect(placeCanUseLabel({ ...place('x', 'locker', null, 'X'), label: 'ABCD2345' })).toBe(false);
    const thing = (kind: string, label_id: string | null = null, in_own_place = true) =>
      thingCanUseLabel({ label_id, in_own_place, location: { kind } });
    expect(thing('locker')).toBe(true);
    expect(thing('locker', 'x')).toBe(false);
    expect(thing('bin')).toBe(false);
    expect(thing('shelf', null, false)).toBe(false);
  });
  it('knows what still has to be put away', () => {
    const thing = (kind: string | null, more: { label_id?: string; to_storage_at?: string } = {}) =>
      thingNeedsPlace({
        label_id: null,
        to_storage_at: null,
        in_own_place: true,
        location: kind ? { kind } : null,
        ...more,
      });
    expect(thing('site')).toBe(true);
    // An area or a floor says where it is.
    expect(['floor', 'locker', 'shelf', 'bin', 'spot'].map((k) => thing(k))).not.toContain(true);
    // Its own label says that it stands there. In no place at all, that does not help.
    expect(thing('site', { label_id: 'x' })).toBe(false);
    expect(thing(null, { label_id: 'x' })).toBe(true);
    expect(thing('site', { to_storage_at: '2027-01-01' })).toBe(false);
  });
  it('offers everything inside a place to put things away, with or without a label', () => {
    const picks = (oversized: boolean) =>
      choicesForPuttingAway(places, { oversized })
        .filter((c) => c.allowed)
        .map((c) => c.place);
    expect(picks(false).some((p) => p.kind === 'shelf')).toBe(true);
    expect(picks(false).some((p) => p.kind === 'bin')).toBe(true);
    expect(picks(false).some((p) => p.id === 'bin2')).toBe(true);
    expect(picks(false).some((p) => p.kind === 'locker')).toBe(true);
    expect(picks(false).map((p) => p.kind)).not.toContain('site');
    expect(picks(true).map((p) => p.kind)).not.toContain('bin');
  });
  it('offers new places on the way, as far as the plan and the size allow', () => {
    const home = place('h', 'site', null, 'Home');
    const made = (all: OwnPlace[], can: { oversized: boolean; area: boolean }) =>
      newPlacesForPuttingAway(all, home, can).map((n) => `${n.kind} in ${n.parent.name}`);
    expect(made([home], { oversized: false, area: true })).toEqual([
      'locker in Home',
      'bin in Home',
      'floor in Home',
    ]);
    const garage = place('g', 'locker', 'h', 'Garage');
    expect(made([home, garage], { oversized: true, area: false })).toEqual([
      'floor in Home',
      'shelf in Garage',
    ]);
  });
  it('counts on from the highest number', () => {
    expect(nextName(places, 'bin')).toBe('Bin 11');
    expect(nextName(places, 'shelf')).toBe('Locker 1');
  });
});
