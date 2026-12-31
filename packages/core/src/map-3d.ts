// A room at an angle, with its shelves and bins as solid blocks. The same plan as the flat map
// (`site-map.ts`), with heights: those that someone typed, and usual ones for the rest. It works out
// what to draw where; the apps only colour it.
import {
  DEFAULT_SIZE,
  doorWall,
  roomLayout,
  roomParts,
  roomWalls,
  shelfGrid,
  type MapDoor,
  type MapKind,
  type MapPlace,
  type Rect,
  type Size,
  type Wall,
} from './site-map';

export type Map3dPlace = MapPlace & {
  parent_id: string | null;
  cutouts: readonly Rect[];
  door: MapDoor | null;
  levels: number | null;
  slots: number | null;
  level: number | null;
  slot: number | null;
  /** Straight in it. */
  things: number;
};

/** Inches, for what nobody has measured. A shelf depends on how many levels it has. */
export const USUAL_HEIGHT = { room: 96, level: 20, bin: 13, spot: 16 } as const;
/** The walls of an area on a floor are cut off low, to see what is in it. */
const LOW_WALL = 20;
const BOARD = 2;
const POST = 2;
const DOOR = { width: 36, height: 80 };

export type Box = Rect & { z: number; height: number };
/** What a face belongs to, for its colour. */
export type Look = 'floor' | 'wall' | 'door' | 'area' | 'shelf' | 'bin' | 'full' | 'spot';
export type Side = 'top' | 'left' | 'right';
export type Point = { x: number; y: number };
export type Face = {
  /** The place it is part of. Null for the room itself. */
  placeId: string | null;
  look: Look;
  side: Side;
  points: Point[];
};

/** Quarter turns to the right: which corner of the room is in front. */
export type Turn = 0 | 1 | 2 | 3;
export const TURNS: readonly Turn[] = [0, 1, 2, 3];

type Part = { placeId: string; look: Look; box: Box };
type Piece<P> = {
  place: P;
  box: Box;
  parts: Part[];
  /** Of an area. */
  floor: Rect[];
  walls: Wall[];
  inside: Piece<P>[];
};

const HALF_WIDTH = Math.sqrt(3) / 2;
/** Where a point in the room is on the picture, in inches. */
const project = (x: number, y: number, z: number): Point => ({
  x: (x - y) * HALF_WIDTH,
  y: (x + y) / 2 - z,
});

/** The rectangle in a room that was turned once: what was at the top is at the right. */
const turnOnce = <R extends Rect>(r: R, room: Size): R => ({
  ...r,
  x: room.depth - r.y - r.depth,
  y: r.x,
  width: r.depth,
  depth: r.width,
});
const turnSize = (room: Size): Size => ({ width: room.depth, depth: room.width });
const NEXT_SIDE: Record<MapDoor, MapDoor> = {
  top: 'right',
  right: 'bottom',
  bottom: 'left',
  left: 'top',
};

function turnRect<R extends Rect>(rect: R, room: Size, turn: Turn): R {
  let at = rect;
  let size = room;
  for (let i = 0; i < turn; i++) {
    at = turnOnce(at, size);
    size = turnSize(size);
  }
  return at;
}

function turnWall(wall: Wall, room: Size, turn: Turn): Wall {
  const { x, y, width, depth } = turnRect(
    { x: wall.x1, y: wall.y1, width: wall.x2 - wall.x1, depth: wall.y2 - wall.y1 },
    room,
    turn,
  );
  let side = wall.side;
  for (let i = 0; i < turn; i++) side = NEXT_SIDE[side];
  return { side, x1: x, y1: y, x2: x + width, y2: y + depth };
}

/** The bins on a shelf, its boards and its posts. */
function shelfParts<P extends Map3dPlace>(
  places: readonly P[],
  shelf: P,
  at: Rect,
  heightOf: (id: string) => number | null,
): { height: number; parts: Part[] } {
  const bins = places.filter((p) => p.parent_id === shelf.id && p.kind === 'bin');
  const across = at.width >= at.depth;
  const length = across ? at.width : at.depth;
  const deep = across ? at.depth : at.width;
  const levels = shelf.levels ?? 1;
  // Nobody said how many fit side by side: as many as usual bins do.
  const usual = Math.max(1, Math.floor(length / DEFAULT_SIZE.bin.width));
  const grid = shelfGrid({ levels, slots: shelf.slots ?? usual }, bins);
  const height = heightOf(shelf.id) ?? levels * USUAL_HEIGHT.level;
  const step = height / levels;
  const slot = length / grid.slots;
  /** From along and into the shelf to the room. */
  const box = (along: number, into: number, size: Size, z: number, tall: number): Box => ({
    x: at.x + (across ? along : into),
    y: at.y + (across ? into : along),
    width: across ? size.width : size.depth,
    depth: across ? size.depth : size.width,
    z,
    height: tall,
  });
  const board = Math.min(BOARD, step / 4);
  const post = Math.min(POST, deep / 4, length / 4);
  const parts: Part[] = [];
  const own = (b: Box): Part => ({ placeId: shelf.id, look: 'shelf', box: b });
  for (let level = 1; level <= levels; level++) {
    const z = (level - 1) * step;
    parts.push(own(box(0, 0, { width: length, depth: deep }, z, board)));
    // A post is cut at each board. In one piece it would be under a board and above it at once, and
    // then nothing says that the bins on that board come after it.
    for (const along of [0, length - post])
      for (const into of [0, deep - post])
        parts.push(own(box(along, into, { width: post, depth: post }, z + board, step - board)));
    for (const bin of bins) {
      const spot = grid.places[bin.id];
      if (spot?.level !== level) continue;
      const wide = Math.min(bin.width ?? DEFAULT_SIZE.bin.width, slot * 0.9);
      const depth = Math.min(bin.depth ?? deep, deep * 0.9);
      parts.push({
        placeId: bin.id,
        look: bin.things > 0 ? 'full' : 'bin',
        box: box(
          (spot.slot - 0.5) * slot - wide / 2,
          (deep - depth) / 2,
          { width: wide, depth },
          z + board,
          Math.min(heightOf(bin.id) ?? USUAL_HEIGHT.bin, (step - board) * 0.9),
        ),
      });
    }
  }
  return { height, parts };
}

const solid = { floor: [], walls: [], inside: [] };

function piecesIn<P extends Map3dPlace>(
  places: readonly P[],
  room: P,
  from: Point,
  heightOf: (id: string) => number | null,
): Piece<P>[] {
  return roomLayout(places, room).placed.map(({ place, ...rect }) => {
    const at = { ...rect, x: from.x + rect.x, y: from.y + rect.y };
    const one = (height: number, look: Look): Piece<P> => {
      const box = { ...at, z: 0, height };
      return { ...solid, place, box, parts: [{ placeId: place.id, look, box }] };
    };
    if (place.kind === 'locker') {
      const inside = piecesIn(places, place, at, heightOf);
      const height = Math.max(LOW_WALL, ...inside.map((p) => p.box.height));
      const { room: size } = roomLayout(places, place);
      return {
        place,
        box: { ...at, z: 0, height },
        parts: [],
        floor: roomParts(size, place.cutouts).map((r) => ({ ...r, x: at.x + r.x, y: at.y + r.y })),
        walls: roomWalls(size, place.cutouts).map((w) => ({
          side: w.side,
          x1: at.x + w.x1,
          y1: at.y + w.y1,
          x2: at.x + w.x2,
          y2: at.y + w.y2,
        })),
        inside,
      };
    }
    if (place.kind === 'shelf') {
      const { height, parts } = shelfParts(places, place, at, heightOf);
      return { ...solid, place, box: { ...at, z: 0, height }, parts };
    }
    const typed = heightOf(place.id);
    if (place.kind === 'spot')
      return one(
        typed ?? (place.things > 0 ? USUAL_HEIGHT.spot : 1),
        place.things > 0 ? 'full' : 'spot',
      );
    return one(typed ?? USUAL_HEIGHT.bin, place.things > 0 ? 'full' : 'bin');
  });
}

/** Whether a has to be drawn before b, because b can be in front of it. */
function behind(a: Box, b: Box): boolean {
  // Nothing is ever exactly on the inch after dividing a shelf into places.
  const near = 0.01;
  // Seen from above, what is lower never covers what is higher, wherever it stands.
  if (a.z + a.height <= b.z + near) return true;
  if (b.z + b.height <= a.z + near) return false;
  const before = a.x + a.width <= b.x + near || a.y + a.depth <= b.y + near;
  const after = b.x + b.width <= a.x + near || b.y + b.depth <= a.y + near;
  // Both: they are beside each other on the picture, and neither covers the other.
  if (before !== after) return before;
  if (before) return false;
  // In the same spot, which the map allows: the one farther to the front goes last.
  return a.x + a.width + a.y + a.depth < b.x + b.width + b.y + b.depth;
}

/** From the back to the front. */
export function drawOrder<T extends { box: Box }>(items: readonly T[]): T[] {
  const done = new Set<T>();
  const out: T[] = [];
  const visit = (item: T) => {
    if (done.has(item)) return;
    done.add(item);
    for (const other of items) if (other !== item && behind(other.box, item.box)) visit(other);
    out.push(item);
  };
  items.forEach(visit);
  return out;
}

/** The three sides of a block that can be seen. */
function boxFaces({ placeId, look, box }: Part): Face[] {
  const { x, y, z, width, depth, height } = box;
  const [x2, y2, z2] = [x + width, y + depth, z + height];
  const face = (side: Side, points: Point[]): Face => ({ placeId, look, side, points });
  return [
    face('top', [project(x, y, z2), project(x2, y, z2), project(x2, y2, z2), project(x, y2, z2)]),
    face('left', [project(x, y2, z2), project(x2, y2, z2), project(x2, y2, z), project(x, y2, z)]),
    face('right', [project(x2, y, z2), project(x2, y2, z2), project(x2, y2, z), project(x2, y, z)]),
  ];
}

const flat = (r: Rect, placeId: string | null, look: Look): Face => ({
  placeId,
  look,
  side: 'top',
  points: [
    project(r.x, r.y, 0),
    project(r.x + r.width, r.y, 0),
    project(r.x + r.width, r.y + r.depth, 0),
    project(r.x, r.y + r.depth, 0),
  ],
});

type Ends = Pick<Wall, 'x1' | 'y1' | 'x2' | 'y2'>;
const upright = (w: Ends, height: number, placeId: string | null, look: Look): Face => ({
  placeId,
  look,
  side: w.y1 === w.y2 ? 'left' : 'right',
  points: [
    project(w.x1, w.y1, height),
    project(w.x2, w.y2, height),
    project(w.x2, w.y2, 0),
    project(w.x1, w.y1, 0),
  ],
});

const atBack = (w: Wall) => w.side === 'top' || w.side === 'left';

export type NamedPiece<P> = {
  place: P;
  /** The middle of its top, where its name goes. */
  at: Point;
};
export type Room3d<P> = {
  /** From the back to the front. */
  faces: Face[];
  /** The edges of the floor at the front, where no wall is drawn, for under the places. `door` is the door in one. */
  edges: { from: Point; to: Point; door: boolean }[];
  pieces: NamedPiece<P>[];
  /** What the picture takes up. */
  bounds: Rect;
  unplaced: P[];
};

/** A room as a picture, in inches. `heightOf` gives the heights that someone typed. */
export function room3d<P extends Map3dPlace>(
  places: readonly P[],
  room: P,
  heightOf: (id: string) => number | null,
  turn: Turn = 0,
): Room3d<P> {
  const { room: size, unplaced } = roomLayout(places, room);
  const roomHeight = heightOf(room.id) ?? USUAL_HEIGHT.room;
  const turnBox = (b: Box): Box => turnRect(b, size, turn);
  const turnPiece = (p: Piece<P>): Piece<P> => ({
    ...p,
    box: turnBox(p.box),
    parts: p.parts.map((q) => ({ ...q, box: turnBox(q.box) })),
    floor: p.floor.map((r) => turnRect(r, size, turn)),
    walls: p.walls.map((w) => turnWall(w, size, turn)),
    inside: p.inside.map(turnPiece),
  });
  const pieces = piecesIn(places, room, { x: 0, y: 0 }, heightOf).map(turnPiece);

  const floor = roomParts(size, room.cutouts).map((r) => turnRect(r, size, turn));
  const straight = roomWalls(size, room.cutouts);
  const walls = straight.map((w) => turnWall(w, size, turn));
  const door = room.door && doorWall(straight, room.door);
  const doorTurned = door && turnWall(door, size, turn);
  const opening = doorTurned && doorway(doorTurned);

  /** A wall with a part of the room behind it stays low, so that it hides nothing. */
  const wallHeight = (w: Wall) => {
    const hidden = {
      x: w.x1 - roomHeight,
      y: w.y1 - roomHeight,
      width: w.x2 - w.x1 + roomHeight,
      depth: w.y2 - w.y1 + roomHeight,
    };
    const covers = floor.some(
      (r) =>
        r.x < hidden.x + hidden.width &&
        hidden.x < r.x + r.width &&
        r.y < hidden.y + hidden.depth &&
        hidden.y < r.y + r.depth &&
        // In front of the wall is not behind it.
        (w.side === 'top' ? r.y < w.y1 : r.x < w.x1),
    );
    return covers ? 4 : roomHeight;
  };
  const doorAtBack = doorTurned && atBack(doorTurned);

  const pieceFaces = (p: Piece<P>): Face[] => [
    ...p.floor.map((r) => flat(r, p.place.id, 'area')),
    ...p.walls.filter(atBack).map((w) => upright(w, LOW_WALL, p.place.id, 'wall')),
    ...drawOrder(p.parts).flatMap(boxFaces),
    ...drawOrder(p.inside).flatMap(pieceFaces),
  ];

  const faces: Face[] = [
    ...floor.map((r) => flat(r, null, 'floor')),
    ...walls.filter(atBack).map((w) => upright(w, wallHeight(w), null, 'wall')),
    ...(doorAtBack && opening
      ? [upright(opening, Math.min(DOOR.height, roomHeight * 0.85), null, 'door')]
      : []),
    ...drawOrder(pieces).flatMap(pieceFaces),
  ];
  const line = (w: Ends, isDoor: boolean) => ({
    from: project(w.x1, w.y1, 0),
    to: project(w.x2, w.y2, 0),
    door: isDoor,
  });
  const edges = [
    ...walls.filter((w) => !atBack(w)).map((w) => line(w, false)),
    ...(opening && !doorAtBack ? [line(opening, true)] : []),
  ];

  const points = [...faces.flatMap((f) => f.points), ...edges.flatMap((e) => [e.from, e.to])];
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return {
    faces,
    edges,
    pieces: pieces.map(({ place, box }) => ({
      place,
      at: project(
        box.x + box.width / 2,
        box.y + box.depth / 2,
        place.kind === 'locker' ? 0 : box.height,
      ),
    })),
    bounds: { x: left, y: top, width: Math.max(...xs) - left, depth: Math.max(...ys) - top },
    unplaced,
  };
}

/** The part of a wall that the door takes, in the middle of it. */
export function doorway({ x1, y1, x2, y2 }: Ends): Ends {
  const x = (x1 + x2) / 2;
  const y = (y1 + y2) / 2;
  const half = Math.min(DOOR.width, (x2 - x1 + y2 - y1) * 0.6) / 2;
  return y1 === y2
    ? { x1: x - half, x2: x + half, y1: y, y2: y }
    : { x1: x, x2: x, y1: y - half, y2: y + half };
}

/** Whether a point is in a shape without dents, which every face is. */
function inFace({ points }: Face, at: Point): boolean {
  let sign = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!a || !b) return false;
    const turn = Math.sign((b.x - a.x) * (at.y - a.y) - (b.y - a.y) * (at.x - a.x));
    if (turn === 0) continue;
    if (sign !== 0 && turn !== sign) return false;
    sign = turn;
  }
  return true;
}

/** The place that is seen at a point of the picture. */
export function placeAt(faces: readonly Face[], at: Point): string | null {
  for (let i = faces.length - 1; i >= 0; i--) {
    const face = faces[i];
    if (face && inFace(face, at)) return face.placeId;
  }
  return null;
}

/** The place at a point, or else the nearest within reach of a finger. */
export function placeNear(faces: readonly Face[], at: Point, reach: number): string | null {
  const straight = placeAt(faces, at);
  if (straight) return straight;
  for (const far of [reach / 3, (reach * 2) / 3, reach])
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const id = placeAt(faces, {
        x: at.x + Math.cos(angle) * far,
        y: at.y + Math.sin(angle) * far,
      });
      if (id) return id;
    }
  return null;
}

/** How much of a place can be seen, from 0 to 1. */
export function seen(faces: readonly Face[], placeId: string): number {
  const own = faces.filter((f) => f.placeId === placeId);
  let visible = 0;
  let all = 0;
  for (const { points } of own) {
    const [a, b, , d] = points;
    if (!a || !b || !d) continue;
    for (const u of [0.2, 0.5, 0.8])
      for (const v of [0.2, 0.5, 0.8]) {
        all++;
        const at = {
          x: a.x + (b.x - a.x) * u + (d.x - a.x) * v,
          y: a.y + (b.y - a.y) * u + (d.y - a.y) * v,
        };
        if (placeAt(faces, at) === placeId) visible++;
      }
  }
  return all === 0 ? 0 : visible / all;
}

/** So much of a place is enough to find it. */
const ENOUGH = 0.4;
/**
 * The side to look from to see a place. The first one that shows enough of it, since that is the way
 * round of the flat map, or else the one that shows the most.
 */
export function bestTurn<P extends Map3dPlace>(
  places: readonly P[],
  room: P,
  heightOf: (id: string) => number | null,
  placeId: string,
): Turn {
  let best: { turn: Turn; seen: number } = { turn: 0, seen: 0 };
  for (const turn of TURNS) {
    const now = seen(room3d(places, room, heightOf, turn).faces, placeId);
    if (now >= ENOUGH) return turn;
    if (now > best.seen) best = { turn, seen: now };
  }
  return best.turn;
}

/** Whether every height in the room was typed, or some are the usual ones. */
export function hasUsualHeights<P extends Map3dPlace>(
  places: readonly P[],
  room: P,
  heightOf: (id: string) => number | null,
): boolean {
  const kinds: MapKind[] = ['shelf', 'bin'];
  const inside = (id: string): P[] =>
    places.filter((p) => p.parent_id === id).flatMap((p) => [p, ...inside(p.id)]);
  return inside(room.id).some((p) => kinds.includes(p.kind) && heightOf(p.id) === null);
}

/** Of a name on the picture, in points, with text at its usual size. */
const NAME = { height: 20, letter: 7, edges: 12, most: 92 };
export type Spot = { left: number; top: number; wide: number; high: number };

/** The rectangle around points. */
export function around(points: readonly Point[]): Spot {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { left, top, wide: Math.max(...xs) - left, high: Math.max(...ys) - top };
}

/** Where each name goes: on its block, or just beside it when another name is there. */
export function nameSpots<P extends { name: string }>(
  named: readonly { place: P; at: Point; lit: boolean }[],
  sheet: { width: number; height: number },
  /** How much larger than usual the text is. */
  larger: number,
  /** What is lit up, which no name may cover. */
  keepFree?: Spot,
): (Spot & { place: P; lit: boolean })[] {
  const high = NAME.height * larger;
  const taken: Spot[] = keepFree ? [keepFree] : [];
  return named.flatMap(({ place, at, lit }) => {
    const wide = Math.min(
      NAME.most * larger,
      place.name.length * NAME.letter * larger + NAME.edges,
    );
    // The one that is lit up has its name above it, so that it can be seen.
    const up = lit ? -high - 4 : -high / 2;
    /** Just right and left of what is lit up, for a name that would be behind it. */
    const beside =
      keepFree &&
      !lit &&
      Math.abs(at.x - keepFree.left - keepFree.wide / 2) < (keepFree.wide + wide) / 2 &&
      Math.abs(at.y - keepFree.top - keepFree.high / 2) < (keepFree.high + high) / 2
        ? [
            [keepFree.left + keepFree.wide + 2 + wide / 2 - at.x, 0] as const,
            [keepFree.left - 2 - wide / 2 - at.x, 0] as const,
          ]
        : [];
    for (const [dx, dy] of [
      [0, 0],
      [0, -14],
      [0, 14],
      [-22, 0],
      [22, 0],
      [0, -26],
      [0, 26],
      [-34, 14],
      [34, 14],
      [0, 40],
      [0, -40],
      [-34, -14],
      [34, -14],
      [-48, 0],
      [48, 0],
      ...beside,
    ] as const) {
      const left = Math.max(2, Math.min(at.x - wide / 2 + dx, sheet.width - wide - 2));
      const top = Math.max(2, Math.min(at.y + up + dy, sheet.height - high - 2));
      const clear = taken.every(
        (t) =>
          left >= t.left + t.wide + 1 ||
          t.left >= left + wide + 1 ||
          top >= t.top + t.high + 1 ||
          t.top >= top + high + 1,
      );
      if (!clear) continue;
      taken.push({ left, top, wide, high });
      return [{ place, lit, left, top, wide, high }];
    }
    // No space for it. Its block can still be tapped.
    return [];
  });
}
