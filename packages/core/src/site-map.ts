// The floor plan of a site, a floor or a locker, seen from above, in inches. Places that nobody has put in
// position yet get a free spot, so a map is worth opening before anyone has arranged it.

export type MapKind = 'site' | 'floor' | 'locker' | 'shelf' | 'bin' | 'spot';
export type MapDoor = 'top' | 'right' | 'bottom' | 'left';
export type Size = { width: number; depth: number };
export type Rect = Size & { x: number; y: number };

export type MapPlace = {
  id: string;
  kind: MapKind;
  name: string;
  x: number | null;
  y: number | null;
  width: number | null;
  depth: number | null;
};

/** Half a foot: what things snap to when they are moved on the map. */
export const MAP_STEP = 6;
export const MAP_MAX = 12000;

/** What a place takes up until someone measures it. */
export const DEFAULT_SIZE: Record<MapKind, Size> = {
  site: { width: 360, depth: 120 },
  floor: { width: 360, depth: 120 },
  locker: { width: 120, depth: 120 },
  shelf: { width: 48, depth: 18 },
  bin: { width: 24, depth: 18 },
  spot: { width: 48, depth: 48 },
};

/** Room to walk between places that were not arranged by hand. */
const GAP = 12;

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.depth && b.y < a.y + a.depth;
}

/** Walls that bend around a part that is not in the room. */
function inCutout(r: Rect, cutouts: readonly Rect[]): boolean {
  return cutouts.some((c) => overlaps(r, c));
}

function fits(r: Rect, room: Size): boolean {
  return r.x >= 0 && r.y >= 0 && r.x + r.width <= room.width && r.y + r.depth <= room.depth;
}

/** The first free spot, looking along the top wall first. */
function freeSpot(
  size: Size,
  taken: readonly Rect[],
  room: Size,
  cutouts: readonly Rect[],
): Rect | null {
  const by = (a: number, b: number) => a - b;
  const xs = [
    ...new Set([0, ...taken.map((r) => r.x + r.width + GAP), ...cutouts.map((r) => r.x + r.width)]),
  ].sort(by);
  const ys = [
    ...new Set([0, ...taken.map((r) => r.y + r.depth + GAP), ...cutouts.map((r) => r.y + r.depth)]),
  ].sort(by);
  for (const y of ys)
    for (const x of xs) {
      const spot = { x, y, ...size };
      if (!fits(spot, room) || inCutout(spot, cutouts)) continue;
      const around = {
        x: x - GAP + 1,
        y: y - GAP + 1,
        width: size.width + 2 * GAP - 2,
        depth: size.depth + 2 * GAP - 2,
      };
      if (!taken.some((r) => overlaps(around, r))) return spot;
    }
  return null;
}

export type PlacedPlace<P extends MapPlace = MapPlace> = Rect & { place: P };
export type RoomLayout<P extends MapPlace = MapPlace> = {
  room: Size;
  placed: PlacedPlace<P>[];
  /** There is no space left on the map for these. */
  unplaced: P[];
};

/**
 * Where everything in a room goes. A place stays where it was put, as long as that is inside the
 * room. `sizeOf` gives the size of a place that has none.
 */
export function layoutRoom<P extends MapPlace>(
  room: {
    kind: MapKind;
    width: number | null;
    depth: number | null;
    cutouts?: readonly Rect[];
  },
  places: readonly P[],
  sizeOf: (place: P) => Size = (p) => DEFAULT_SIZE[p.kind],
): RoomLayout<P> {
  const measured =
    room.width !== null && room.depth !== null ? { width: room.width, depth: room.depth } : null;
  const sized = places.map((place) => ({
    place,
    size:
      place.width !== null && place.depth !== null
        ? { width: place.width, depth: place.depth }
        : sizeOf(place),
  }));
  // Nobody has measured the room: wide enough for its widest place, and as deep as it needs to be.
  const bounds: Size = measured ?? {
    width: Math.max(DEFAULT_SIZE[room.kind].width, ...sized.map((p) => p.size.width)),
    depth: Number.POSITIVE_INFINITY,
  };

  const cutouts = room.cutouts ?? [];
  const spots = new Map<string, Rect>();
  for (const { place, size } of sized) {
    if (place.x === null || place.y === null) continue;
    const spot = { x: place.x, y: place.y, ...size };
    if (fits(spot, bounds) && !inCutout(spot, cutouts)) spots.set(place.id, spot);
  }
  const unplaced: P[] = [];
  for (const { place, size } of sized) {
    if (spots.has(place.id)) continue;
    const spot = freeSpot(size, [...spots.values()], bounds, cutouts);
    if (spot) spots.set(place.id, spot);
    else unplaced.push(place);
  }
  const placed = places.flatMap((place) => {
    const spot = spots.get(place.id);
    return spot ? [{ ...spot, place }] : [];
  });
  return {
    room: measured ?? {
      width: bounds.width,
      depth: Math.max(DEFAULT_SIZE[room.kind].depth, ...placed.map((r) => r.y + r.depth)),
    },
    placed,
    unplaced,
  };
}

/** What is drawn on a room's plan. Floors are above each other, so each has a plan of its own. */
export function onPlan<P extends MapPlace & { parent_id: string | null }>(
  places: readonly P[],
  roomId: string,
): P[] {
  return places.filter((p) => p.parent_id === roomId && p.kind !== 'floor');
}

/** Where everything in a site, floor or locker is drawn. A locker is as big as its own plan. */
export function roomLayout<
  P extends MapPlace & { parent_id: string | null; cutouts?: readonly Rect[] },
>(places: readonly P[], room: P): RoomLayout<P> {
  return layoutRoom(room, onPlan(places, room.id), (p) =>
    p.kind === 'locker' ? roomLayout(places, p).room : DEFAULT_SIZE[p.kind],
  );
}

/** The lines that the edges of the cut-outs divide a room into, and whether a part is in the room. */
function roomGrid(room: Size, cutouts: readonly Rect[]) {
  const lines = (max: number, edges: number[]) =>
    [...new Set([0, max, ...edges.filter((e) => e > 0 && e < max)])].sort((a, b) => a - b);
  const spans = (at: number[]) => at.slice(1).map((to, i) => ({ from: at[i] ?? 0, to }));
  const columns = spans(
    lines(
      room.width,
      cutouts.flatMap((c) => [c.x, c.x + c.width]),
    ),
  );
  const rows = spans(
    lines(
      room.depth,
      cutouts.flatMap((c) => [c.y, c.y + c.depth]),
    ),
  );
  const isRoom = (column: number, row: number) => {
    const c = columns[column];
    const r = rows[row];
    if (!c || !r) return false;
    return !inCutout({ x: c.from, y: r.from, width: c.to - c.from, depth: r.to - r.from }, cutouts);
  };
  return { columns, rows, isRoom };
}

/** The room itself, without the cut-outs, as rectangles next to each other. */
export function roomParts(room: Size, cutouts: readonly Rect[]): Rect[] {
  const { columns, rows, isRoom } = roomGrid(room, cutouts);
  return rows.flatMap((r, row) =>
    columns.flatMap((c, column) =>
      isRoom(column, row)
        ? [{ x: c.from, y: r.from, width: c.to - c.from, depth: r.to - r.from }]
        : [],
    ),
  );
}

/** A straight wall. `side` is the side of the room that it is on. */
export type Wall = { side: MapDoor; x1: number; y1: number; x2: number; y2: number };

/** The walls around a room, following the cut-outs. */
export function roomWalls(room: Size, cutouts: readonly Rect[]): Wall[] {
  const { columns, rows, isRoom } = roomGrid(room, cutouts);
  const walls: Wall[] = [];
  const add = (wall: Wall) => {
    const last = walls.at(-1);
    if (last?.side === wall.side && last.x2 === wall.x1 && last.y2 === wall.y1) {
      last.x2 = wall.x2;
      last.y2 = wall.y2;
    } else walls.push(wall);
  };
  const across = (row: number, side: 'top' | 'bottom') =>
    columns.forEach((c, i) => {
      const r = rows[row];
      if (!r || !isRoom(i, row) || isRoom(i, side === 'top' ? row - 1 : row + 1)) return;
      const y = side === 'top' ? r.from : r.to;
      add({ side, x1: c.from, y1: y, x2: c.to, y2: y });
    });
  const down = (column: number, side: 'left' | 'right') =>
    rows.forEach((r, i) => {
      const c = columns[column];
      if (!c || !isRoom(column, i) || isRoom(side === 'left' ? column - 1 : column + 1, i)) return;
      const x = side === 'left' ? c.from : c.to;
      add({ side, x1: x, y1: r.from, x2: x, y2: r.to });
    });
  rows.forEach((_, row) => {
    across(row, 'top');
    across(row, 'bottom');
  });
  columns.forEach((_, column) => {
    down(column, 'left');
    down(column, 'right');
  });
  return walls;
}

/** The wall a door is drawn in: the one farthest out on its side, and the longest of those. */
export function doorWall(walls: readonly Wall[], door: MapDoor): Wall | undefined {
  const out = {
    top: (w: Wall) => w.y1,
    left: (w: Wall) => w.x1,
    bottom: (w: Wall) => -w.y1,
    right: (w: Wall) => -w.x1,
  }[door];
  const length = (w: Wall) => w.x2 - w.x1 + w.y2 - w.y1;
  return walls
    .filter((w) => w.side === door)
    .sort((a, b) => out(a) - out(b) || length(b) - length(a))[0];
}

/** Equal boxes for the bins on a shelf, in the rows and columns that leave names the most room. */
export function binBoxes(count: number, area: Rect): Rect[] {
  if (count < 1) return [];
  let best = { columns: 1, rows: count, score: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    // A name such as "B-001" is about three times as wide as it is tall.
    const score = Math.min(area.width / columns / 3, area.depth / rows);
    if (score > best.score) best = { columns, rows, score };
  }
  const width = area.width / best.columns;
  const depth = area.depth / best.rows;
  return Array.from({ length: count }, (_, i) => ({
    x: area.x + (i % best.columns) * width,
    y: area.y + Math.floor(i / best.columns) * depth,
    width,
    depth,
  }));
}

export const SHELF_MAX = { levels: 12, slots: 60 };

/**
 * A bin's place on a shelf. Level 1 is the lowest. Slot 1 is the end nearest the top of the map, or
 * the left of it for a shelf that is drawn across. See `slotOneOnRight` for how that looks in the room.
 */
export type ShelfPlace = { level: number; slot: number };
export type ShelfGrid = {
  levels: number;
  slots: number;
  /** By the id of the bin. */
  places: Record<string, ShelfPlace>;
};

/**
 * Where each bin on a shelf is. A bin nobody has placed gets a free place: up one stack from the
 * bottom, then the next one. The shelf is made longer when the bins do not fit.
 */
export function shelfGrid(
  shelf: { levels: number; slots: number },
  bins: readonly { id: string; level: number | null; slot: number | null }[],
): ShelfGrid {
  const { levels } = shelf;
  const slots = Math.max(shelf.slots, Math.ceil(bins.length / levels));
  const places: Record<string, ShelfPlace> = {};
  const taken = new Set<string>();
  const key = (p: ShelfPlace) => `${p.level}/${p.slot}`;
  const waiting: string[] = [];
  for (const { id, level, slot } of bins) {
    if (level === null || slot === null || level > levels || slot > slots) waiting.push(id);
    else if (taken.has(key({ level, slot }))) waiting.push(id);
    else {
      places[id] = { level, slot };
      taken.add(key({ level, slot }));
    }
  }
  let next = 0;
  for (const id of waiting) {
    const at = () => ({ level: (next % levels) + 1, slot: Math.floor(next / levels) + 1 });
    while (taken.has(key(at()))) next++;
    places[id] = at();
    next++;
  }
  return { levels, slots, places };
}

/** A place on a shelf drawn from above: along the shelf by slot, with the top level first. */
export function shelfPlaceBox(grid: ShelfGrid, place: ShelfPlace, area: Rect): Rect {
  const down = grid.levels - place.level;
  const along = place.slot - 1;
  if (area.width >= area.depth) {
    const width = area.width / grid.slots;
    const depth = area.depth / grid.levels;
    return { x: area.x + along * width, y: area.y + down * depth, width, depth };
  }
  const width = area.width / grid.levels;
  const depth = area.depth / grid.slots;
  return { x: area.x + down * width, y: area.y + along * depth, width, depth };
}

/**
 * Whether slot 1 is at the right end for someone in the middle of the room who faces the shelf. That
 * is so for a shelf on the left or the bottom half of the map. Until someone has put the shelf on a
 * measured map nobody knows, and slot 1 is on the left.
 */
export function slotOneOnRight<
  P extends MapPlace & { parent_id: string | null; cutouts?: readonly Rect[] },
>(places: readonly P[], shelf: P): boolean {
  const room = places.find((p) => p.id === shelf.parent_id);
  if (!room || room.width === null || room.depth === null) return false;
  if (shelf.x === null || shelf.y === null) return false;
  const at = roomLayout(places, room).placed.find((p) => p.place.id === shelf.id);
  if (!at) return false;
  return at.width >= at.depth
    ? at.y + at.depth / 2 > room.depth / 2
    : at.x + at.width / 2 < room.width / 2;
}

/** The slots of a level from left to right, as someone in the room sees them. */
export function slotsAsSeen(slots: number, oneOnRight: boolean): number[] {
  const all = Array.from({ length: slots }, (_, i) => i + 1);
  return oneOnRight ? all.reverse() : all;
}

/** Kept inside the room, and snapped to half feet unless `step` says otherwise. */
export function moveInside(rect: Rect, room: Size, step = MAP_STEP): Rect {
  const at = (value: number, size: number, max: number) =>
    Math.max(0, Math.min(Math.round(value / step) * step, max - size));
  return {
    ...rect,
    x: at(rect.x, rect.width, room.width),
    y: at(rect.y, rect.depth, room.depth),
  };
}

/** Which corner of a rectangle is being dragged. */
export type Corner = { left: boolean; top: boolean };
export const CORNERS: readonly Corner[] = [
  { left: true, top: true },
  { left: false, top: true },
  { left: true, top: false },
  { left: false, top: false },
];

/** The rectangle with one corner dragged to a point. The opposite corner stays where it is. */
export function resizeInside(
  rect: Rect,
  room: Size,
  corner: Corner,
  to: { x: number; y: number },
  min: Size = { width: MAP_STEP, depth: MAP_STEP },
): Rect {
  const side = (
    from: number,
    size: number,
    max: number,
    least: number,
    at: number,
    low: boolean,
  ) => {
    const end = from + size;
    const snapped = Math.round(at / MAP_STEP) * MAP_STEP;
    // Something already smaller than the least it can be does not grow by itself.
    const smallest = Math.min(least, size);
    if (low) {
      const start = Math.max(0, Math.min(snapped, end - smallest));
      return { at: start, size: end - start };
    }
    return { at: from, size: Math.min(max, Math.max(snapped, from + smallest)) - from };
  };
  const across = side(rect.x, rect.width, room.width, min.width, to.x, corner.left);
  const down = side(rect.y, rect.depth, room.depth, min.depth, to.y, corner.top);
  return { x: across.at, y: down.at, width: across.size, depth: down.size };
}

/** How small a room can get before something that was put in position in it is outside. */
export function smallestRoom<P extends MapPlace & { parent_id: string | null }>(
  places: readonly P[],
  roomId: string,
): Size {
  const inside = onPlan(places, roomId).filter((p) => p.x !== null && p.y !== null);
  return {
    width: Math.max(12, ...inside.map((p) => (p.x ?? 0) + (p.width ?? 0))),
    depth: Math.max(12, ...inside.map((p) => (p.y ?? 0) + (p.depth ?? 0))),
  };
}

/** 126 inches is "10.5". */
export function inchesToFeet(inches: number): number {
  return Math.round((inches / 12) * 100) / 100;
}

export function feetToInches(feet: number): number {
  return Math.round(feet * 12);
}
