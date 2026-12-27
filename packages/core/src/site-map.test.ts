import { describe, expect, it } from 'vitest';
import {
  doorWall,
  binBoxes,
  feetToInches,
  inchesToFeet,
  layoutRoom,
  moveInside,
  overlaps,
  resizeInside,
  roomParts,
  roomWalls,
  shelfGrid,
  shelfPlaceBox,
  slotOneOnRight,
  slotsAsSeen,
  smallestRoom,
  type MapPlace,
} from './site-map';

const shelf = (name: string, at: Partial<MapPlace> = {}): MapPlace => ({
  id: name,
  kind: 'shelf',
  name,
  x: null,
  y: null,
  width: null,
  depth: null,
  ...at,
});
const locker = { kind: 'locker' as const, width: 120, depth: 120 };
const noOverlap = (rects: { x: number; y: number; width: number; depth: number }[]) =>
  rects.every((a, i) => rects.slice(i + 1).every((b) => !overlaps(a, b)));

describe('layoutRoom', () => {
  it('finds a spot for everything nobody has placed, without overlaps', () => {
    const { room, placed, unplaced } = layoutRoom(
      { kind: 'locker', width: null, depth: null },
      Array.from({ length: 12 }, (_, i) => shelf(`S${i}`)),
    );
    expect(unplaced).toEqual([]);
    expect(placed).toHaveLength(12);
    expect(noOverlap(placed)).toBe(true);
    expect(room.width).toBe(120);
    expect(placed.every((r) => r.x + r.width <= room.width && r.y + r.depth <= room.depth)).toBe(
      true,
    );
  });
  it('keeps what was placed and works around it', () => {
    const { placed } = layoutRoom(locker, [
      shelf('new'),
      shelf('put', { x: 0, y: 0, width: 60, depth: 18 }),
    ]);
    expect(placed.find((r) => r.place.name === 'put')).toMatchObject({ x: 0, y: 0, width: 60 });
    expect(placed.find((r) => r.place.name === 'new')).toMatchObject({ x: 72, y: 0 });
  });
  it('says what there is no space for', () => {
    const { unplaced } = layoutRoom({ kind: 'locker', width: 60, depth: 24 }, [
      shelf('a'),
      shelf('b'),
    ]);
    expect(unplaced.map((p) => p.name)).toEqual(['b']);
  });
  it('finds a new spot for a place that is outside a room made smaller', () => {
    const { placed } = layoutRoom(locker, [shelf('a', { x: 300, y: 0, width: 48, depth: 18 })]);
    expect(placed[0]).toMatchObject({ x: 0, y: 0 });
  });
  it('draws an empty room', () => {
    expect(layoutRoom({ kind: 'locker', width: null, depth: null }, []).room).toEqual({
      width: 120,
      depth: 120,
    });
  });
});

describe('binBoxes', () => {
  it('fills the shelf with equal boxes', () => {
    const area = { x: 10, y: 20, width: 48, depth: 18 };
    const boxes = binBoxes(7, area);
    expect(boxes).toHaveLength(7);
    expect(noOverlap(boxes)).toBe(true);
    expect(boxes[0]).toMatchObject({ x: 10, y: 20 });
    expect(boxes.every((b) => b.x + b.width <= 58.001 && b.y + b.depth <= 38.001)).toBe(true);
    expect(binBoxes(0, area)).toEqual([]);
  });
  it('stacks them along a shelf that was turned', () => {
    const boxes = binBoxes(3, { x: 0, y: 0, width: 18, depth: 48 });
    expect(new Set(boxes.map((b) => b.x)).size).toBe(1);
  });
});

describe('moveInside', () => {
  it('snaps to half feet and stops at the walls', () => {
    const rect = { x: 14, y: -9, width: 48, depth: 18 };
    expect(moveInside(rect, locker)).toMatchObject({ x: 12, y: 0 });
    expect(moveInside({ ...rect, x: 500, y: 500 }, locker)).toMatchObject({ x: 72, y: 102 });
    expect(moveInside(rect, locker, 1)).toMatchObject({ x: 14, y: 0 });
  });
});

describe('resizeInside', () => {
  const room = { width: 240, depth: 180 };
  const rect = { x: 60, y: 60, width: 48, depth: 36 };
  const topLeft = { left: true, top: true };
  const bottomRight = { left: false, top: false };
  it('moves the dragged corner in half feet, and keeps the opposite one', () => {
    expect(resizeInside(rect, room, bottomRight, { x: 145, y: 118 })).toEqual({
      x: 60,
      y: 60,
      width: 84,
      depth: 60,
    });
    expect(resizeInside(rect, room, topLeft, { x: 31, y: 25 })).toEqual({
      x: 30,
      y: 24,
      width: 78,
      depth: 72,
    });
  });
  it('stops at the walls', () => {
    expect(resizeInside(rect, room, bottomRight, { x: 900, y: 900 })).toMatchObject({
      width: 180,
      depth: 120,
    });
    expect(resizeInside(rect, room, topLeft, { x: -50, y: -50 })).toEqual({
      x: 0,
      y: 0,
      width: 108,
      depth: 96,
    });
  });
  it('does not get smaller than it can be', () => {
    const min = { width: 30, depth: 24 };
    expect(resizeInside(rect, room, bottomRight, { x: 0, y: 0 }, min)).toEqual({ ...rect, ...min });
    expect(resizeInside(rect, room, topLeft, { x: 200, y: 200 }, min)).toEqual({
      x: 78,
      y: 72,
      ...min,
    });
  });
});

describe('smallestRoom', () => {
  it('fits what was put in position, and nothing else', () => {
    const inside = [
      shelf('A', { x: 12, y: 60, width: 48, depth: 18 }),
      shelf('B', { width: 200, depth: 200 }),
    ].map((p) => ({ ...p, parent_id: 'room' }));
    expect(smallestRoom(inside, 'room')).toEqual({ width: 60, depth: 78 });
    expect(smallestRoom(inside, 'empty')).toEqual({ width: 12, depth: 12 });
  });
});

describe('a room that is not a rectangle', () => {
  // A smaller rectangle on top of a larger one.
  const room = { width: 240, depth: 240 };
  const cutouts = [
    { x: 0, y: 0, width: 60, depth: 100 },
    { x: 180, y: 0, width: 60, depth: 100 },
  ];
  it('has a wall along every side of its outline', () => {
    const walls = roomWalls(room, cutouts);
    expect(walls).toHaveLength(8);
    expect(walls).toContainEqual({ side: 'bottom', x1: 0, y1: 240, x2: 240, y2: 240 });
    expect(walls).toContainEqual({ side: 'left', x1: 60, y1: 0, x2: 60, y2: 100 });
    expect(roomWalls(room, [])).toHaveLength(4);
  });
  it('has its door in the outside wall', () => {
    expect(doorWall(roomWalls(room, cutouts), 'top')).toMatchObject({ x1: 60, y1: 0, x2: 180 });
    expect(doorWall(roomWalls(room, cutouts), 'left')).toMatchObject({ x1: 0, y1: 100, y2: 240 });
  });
  it('is as big as what is left', () => {
    const area = roomParts(room, cutouts).reduce((sum, r) => sum + r.width * r.depth, 0);
    expect(area).toBe(240 * 240 - 2 * 60 * 100);
  });
  it('gets nothing put where there is no room', () => {
    const { placed } = layoutRoom({ kind: 'locker', ...room, cutouts }, [
      shelf('A', { x: 0, y: 0 }),
      shelf('B'),
    ]);
    for (const p of placed) for (const c of cutouts) expect(overlaps(p, c)).toBe(false);
    expect(placed).toHaveLength(2);
  });
});

describe('shelfGrid', () => {
  const bin = (id: string, level: number | null = null, slot: number | null = null) => ({
    id,
    level,
    slot,
  });
  it('stacks bins nobody has placed from the bottom up', () => {
    const { places, slots } = shelfGrid(
      { levels: 2, slots: 1 },
      ['a', 'b', 'c'].map((id) => bin(id)),
    );
    expect(places).toEqual({
      a: { level: 1, slot: 1 },
      b: { level: 2, slot: 1 },
      c: { level: 1, slot: 2 },
    });
    expect(slots).toBe(2);
  });
  it('keeps placed bins and moves the ones on a level that is gone', () => {
    const { places } = shelfGrid({ levels: 2, slots: 2 }, [
      bin('gone', 3, 1),
      bin('kept', 1, 1),
      bin('new'),
    ]);
    expect(places).toEqual({
      kept: { level: 1, slot: 1 },
      gone: { level: 2, slot: 1 },
      new: { level: 1, slot: 2 },
    });
  });
  it('draws the top level first, along the longer side', () => {
    const grid = shelfGrid({ levels: 2, slots: 4 }, []);
    const long = { x: 0, y: 0, width: 80, depth: 20 };
    expect(shelfPlaceBox(grid, { level: 2, slot: 1 }, long)).toEqual({
      x: 0,
      y: 0,
      width: 20,
      depth: 10,
    });
    expect(shelfPlaceBox(grid, { level: 1, slot: 2 }, { ...long, width: 20, depth: 80 })).toEqual({
      x: 10,
      y: 20,
      width: 10,
      depth: 20,
    });
  });
});

it('converts between feet and inches', () => {
  expect(inchesToFeet(126)).toBe(10.5);
  expect(feetToInches(10.5)).toBe(126);
});

describe('slotOneOnRight', () => {
  const at = (x: number | null, y: number | null, width: number, depth: number) => {
    const none = { x: null, y: null, width: null, depth: null };
    const room = { ...none, id: 'room', parent_id: null, kind: 'locker' as const, name: 'Room' };
    const shelf = { id: 's', parent_id: 'room', kind: 'shelf' as const, name: 'S', x, y };
    const sized = { ...shelf, width, depth };
    return {
      measured: slotOneOnRight([{ ...room, width: 360, depth: 264 }, sized], sized),
      sketch: slotOneOnRight([room, sized], sized),
    };
  };

  it('follows the side of the room that the shelf is on', () => {
    // Facing the left wall, the top of the map is on the right hand.
    expect(at(30, 6, 48, 120).measured).toBe(true);
    expect(at(312, 6, 48, 120).measured).toBe(false);
    expect(at(108, 12, 48, 24).measured).toBe(false);
    expect(at(24, 240, 48, 24).measured).toBe(true);
  });

  it('is on the left until the shelf is on a measured map', () => {
    expect(at(30, 6, 48, 120).sketch).toBe(false);
    expect(at(null, null, 48, 120).measured).toBe(false);
  });

  it('turns the slots around', () => {
    expect(slotsAsSeen(3, false)).toEqual([1, 2, 3]);
    expect(slotsAsSeen(3, true)).toEqual([3, 2, 1]);
  });
});
