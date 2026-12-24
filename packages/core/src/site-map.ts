// The floor plan of a site or a locker, seen from above, in inches. Places that nobody has put in
// position yet get a free spot, so a map is worth opening before anyone has arranged it.

export type MapKind = 'site' | 'locker' | 'shelf' | 'bin' | 'spot';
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

function fits(r: Rect, room: Size): boolean {
  return r.x >= 0 && r.y >= 0 && r.x + r.width <= room.width && r.y + r.depth <= room.depth;
}

/** The first free spot, looking along the top wall first. */
function freeSpot(size: Size, taken: readonly Rect[], room: Size): Rect | null {
  const by = (a: number, b: number) => a - b;
  const xs = [...new Set([0, ...taken.map((r) => r.x + r.width + GAP)])].sort(by);
  const ys = [...new Set([0, ...taken.map((r) => r.y + r.depth + GAP)])].sort(by);
  for (const y of ys)
    for (const x of xs) {
      const spot = { x, y, ...size };
      if (!fits(spot, room)) continue;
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
  room: { kind: MapKind; width: number | null; depth: number | null },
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

  const spots = new Map<string, Rect>();
  for (const { place, size } of sized) {
    if (place.x === null || place.y === null) continue;
    const spot = { x: place.x, y: place.y, ...size };
    if (fits(spot, bounds)) spots.set(place.id, spot);
  }
  const unplaced: P[] = [];
  for (const { place, size } of sized) {
    if (spots.has(place.id)) continue;
    const spot = freeSpot(size, [...spots.values()], bounds);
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

/** 126 inches is "10.5". */
export function inchesToFeet(inches: number): number {
  return Math.round((inches / 12) * 100) / 100;
}

export function feetToInches(feet: number): number {
  return Math.round(feet * 12);
}
