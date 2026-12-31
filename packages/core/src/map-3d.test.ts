import { describe, expect, it } from 'vitest';
import {
  bestTurn,
  drawOrder,
  hasUsualHeights,
  nameSpots,
  placeAt,
  placeNear,
  room3d,
  seen,
  TURNS,
  USUAL_HEIGHT,
  type Box,
  type Face,
  type Map3dPlace,
} from './map-3d';

const place = (id: string, kind: Map3dPlace['kind'], at: Partial<Map3dPlace> = {}): Map3dPlace => ({
  id,
  kind,
  name: id,
  parent_id: 'room',
  x: null,
  y: null,
  width: null,
  depth: null,
  door: null,
  cutouts: [],
  levels: null,
  slots: null,
  level: null,
  slot: null,
  things: 0,
  ...at,
});
const none = () => null;
const room = place('room', 'floor', { parent_id: null, width: 360, depth: 264 });
const shelf = place('shelf', 'shelf', { x: 30, y: 6, width: 48, depth: 120, levels: 2, slots: 10 });
const bin = (id: string, level: number, slot: number) =>
  place(id, 'bin', { parent_id: 'shelf', level, slot });

const box = (x: number, y: number, z = 0): Box => ({ x, y, z, width: 10, depth: 10, height: 10 });
const middle = (points: { x: number; y: number }[]) => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

/** The middle of the top of a place, which is its first face. */
const topOf = (faces: Face[], id: string) =>
  middle(faces.find((f) => f.placeId === id)?.points ?? []);

describe('drawOrder', () => {
  it('goes from the back to the front, and from the bottom up', () => {
    const items = [
      { id: 'front', box: { ...box(20, 20), height: 20 } },
      { id: 'on top', box: box(0, 0, 10) },
      { id: 'back', box: box(0, 0) },
    ];
    expect(drawOrder(items).map((i) => i.id)).toEqual(['back', 'on top', 'front']);
  });

  it('puts a long shelf behind a small box in front of its far end', () => {
    const long = { id: 'long', box: { ...box(0, 0), depth: 200 } };
    const small = { id: 'small', box: box(12, 0) };
    expect(drawOrder([small, long]).map((i) => i.id)).toEqual(['long', 'small']);
  });
});

describe('room3d', () => {
  const places = [room, shelf, bin('low', 1, 3), bin('high', 2, 3)];

  it('draws a bin above the one that is a level lower', () => {
    const { faces } = room3d(places, room, none);
    const top = (id: string) => topOf(faces, id);
    expect(top('high').x).toBeCloseTo(top('low').x);
    expect(top('low').y - top('high').y).toBeCloseTo(USUAL_HEIGHT.level);
  });

  it('never puts a board over a bin that stands on it', () => {
    const upper = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((slot) => bin(`high ${slot}`, 2, slot));
    const lower = [1, 5, 10].map((slot) => bin(`low ${slot}`, 1, slot));
    for (const at of [shelf, { ...shelf, width: 120, depth: 48 }])
      for (const turn of TURNS) {
        const { faces } = room3d([room, at, ...lower, ...upper], room, none, turn);
        for (const { id } of upper) expect(placeAt(faces, topOf(faces, id))).toBe(id);
      }
  });

  it('uses the heights that were typed', () => {
    const tall = room3d(places, room, (id) => (id === 'shelf' ? 80 : null));
    const top = (id: string) => topOf(tall.faces, id).y;
    expect(top('low') - top('high')).toBeCloseTo(40);
  });

  it('keeps everything inside its bounds, from every side', () => {
    for (const turn of TURNS) {
      const { faces, bounds, pieces } = room3d(places, room, none, turn);
      expect(pieces.map((p) => p.place.id)).toEqual(['shelf']);
      for (const { points } of faces)
        for (const p of points) {
          expect(p.x).toBeGreaterThanOrEqual(bounds.x);
          expect(p.x).toBeLessThanOrEqual(bounds.x + bounds.width);
          expect(p.y).toBeGreaterThanOrEqual(bounds.y);
          expect(p.y).toBeLessThanOrEqual(bounds.y + bounds.depth);
        }
    }
  });

  it('shows what is in the areas on a floor', () => {
    const area = place('area', 'locker', { x: 60, y: 60, width: 100, depth: 100 });
    const inside = place('inside', 'shelf', { parent_id: 'area' });
    const { faces, pieces } = room3d([room, area, inside], room, none);
    expect(pieces.map((p) => p.place.id)).toEqual(['area']);
    expect(faces.some((f) => f.placeId === 'inside')).toBe(true);
  });

  it('keeps a wall low when a part of the room is behind it', () => {
    const heights = (cutouts: Map3dPlace['cutouts']) =>
      room3d([{ ...room, cutouts }], { ...room, cutouts }, none)
        .faces.filter((f) => f.look === 'wall')
        .map((f) => Math.round((f.points[3]?.y ?? 0) - (f.points[0]?.y ?? 0)));
    // The corner at the back is gone: the walls around it have nothing behind them.
    expect(new Set(heights([{ x: 0, y: 0, width: 24, depth: 156 }]))).toEqual(new Set([96]));
    // The corner at the right is gone: the wall under it would hide what is left of it.
    expect(heights([{ x: 336, y: 0, width: 24, depth: 156 }]).sort((a, b) => a - b)).toEqual([
      4, 96, 96,
    ]);
  });

  it('draws the door in the wall at the back, or on the floor at the front', () => {
    const back = { ...room, door: 'top' as const };
    expect(room3d([back], back, none).faces.some((f) => f.look === 'door')).toBe(true);
    expect(room3d([back], back, none, 2).faces.some((f) => f.look === 'door')).toBe(false);
    expect(room3d([back], back, none, 2).edges.some((e) => e.door)).toBe(true);
  });

  it('never leaves out a bin that nobody has put in a place', () => {
    const loose = place('loose', 'bin', { parent_id: 'shelf' });
    const bare = { ...shelf, levels: null, slots: null };
    expect(room3d([room, bare, loose], room, none).faces.some((f) => f.placeId === 'loose')).toBe(
      true,
    );
  });
});

describe('finding a place on the picture', () => {
  const places = [room, shelf, bin('low', 1, 3), bin('high', 2, 3)];
  const { faces } = room3d(places, room, none);

  it('finds what is in front, and what is near', () => {
    const top = topOf(faces, 'high');
    expect(placeAt(faces, top)).toBe('high');
    const small = place('small', 'bin', { x: 180, y: 180, width: 6, depth: 6 });
    const alone = room3d([room, small], room, () => 6).faces;
    const at = topOf(alone, 'small');
    expect(placeAt(alone, { x: at.x + 15, y: at.y })).toBeNull();
    expect(placeNear(alone, { x: at.x + 15, y: at.y }, 24)).toBe('small');
    expect(placeNear(alone, { x: at.x + 90, y: at.y }, 24)).toBeNull();
  });

  it('looks from a side where nothing is in front', () => {
    const small = place('small', 'bin', { x: 100, y: 100, width: 12, depth: 12 });
    const tall = place('tall', 'spot', { x: 114, y: 60, width: 24, depth: 120 });
    const front = place('front', 'spot', { x: 60, y: 114, width: 50, depth: 24 });
    const all = [room, small, tall, front];
    const height = (id: string) => (id === 'small' ? 12 : 60);
    const from = bestTurn(all, room, height, 'small');
    const covered = seen(room3d(all, room, height, 0).faces, 'small');
    expect(seen(room3d(all, room, height, from).faces, 'small')).toBeGreaterThan(covered);
  });

  it('stays at the first side when that shows it well', () => {
    const alone = place('alone', 'bin', { x: 180, y: 120 });
    expect(bestTurn([room, alone], room, none, 'alone')).toBe(0);
  });
});

it('knows whether a height is missing', () => {
  const area = place('area', 'locker');
  const inside = { ...shelf, parent_id: 'area' };
  expect(hasUsualHeights([room, area, inside], room, none)).toBe(true);
  expect(hasUsualHeights([room, area, inside], room, () => 40)).toBe(false);
  expect(hasUsualHeights([room, area], room, none)).toBe(false);
});

describe('nameSpots', () => {
  const sheet = { width: 300, height: 200 };
  const named = (name: string, x: number, y: number, lit = false) => ({
    place: { name },
    at: { x, y },
    lit,
  });

  it('keeps names apart, on the sheet, and off what is lit up', () => {
    const lit = { left: 100, top: 100, wide: 30, high: 20 };
    const spots = nameSpots(
      [named('Bin 5', 115, 100, true), named('A-1', 115, 110), named('A-2', 298, 2)],
      sheet,
      1.2,
      lit,
    );
    expect(spots).toHaveLength(3);
    const all = [lit, ...spots];
    for (const a of all) {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.left + a.wide).toBeLessThanOrEqual(sheet.width);
      expect(a.top).toBeGreaterThanOrEqual(0);
      for (const b of all)
        if (a !== b)
          expect(
            a.left + a.wide <= b.left ||
              b.left + b.wide <= a.left ||
              a.top + a.high <= b.top ||
              b.top + b.high <= a.top,
          ).toBe(true);
    }
  });

  it('puts a name beside something large that is lit up', () => {
    const lit = { left: 80, top: 50, wide: 140, high: 100 };
    const [spot] = nameSpots([named('Shelf A', 160, 100)], sheet, 1, lit);
    expect(spot?.left).toBeGreaterThanOrEqual(lit.left + lit.wide);
  });

  it('leaves out a name that has no space', () => {
    const crowd = Array.from({ length: 40 }, (_, i) => named(`Shelf ${i}`, 150, 100));
    const spots = nameSpots(crowd, sheet, 1);
    expect(spots.length).toBeGreaterThan(1);
    expect(spots.length).toBeLessThan(40);
  });
});
