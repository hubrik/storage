import { z } from 'zod';
import { count, thingsLeft, type HomePlan } from './home-plan';
import type { SizeCategory } from './intake-session';

/** Where a thing is in a photo, in pixels from the top left. */
export const photoBoxSchema = z.object({
  left: z.number(),
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
});
export type PhotoBox = z.infer<typeof photoBoxSchema>;

/**
 * The most detail Claude reads from a photo. A bigger one is shrunk before it is read, and then
 * the places it gives no longer match ours: 4,784 squares of 28 pixels, and 2,576 on the long edge.
 */
const MAX_PIXELS = 3_600_000;
const MAX_EDGE = 2500;

/** The long edge for a photo of one thing: enough to read a brand, and quick to send. */
export const ONE_THING_EDGE = 1600;

/** The size to send a photo at so that nothing shrinks it again. Never bigger than it was. */
export function listPhotoSize(
  width: number,
  height: number,
  maxEdge = MAX_EDGE,
): { width: number; height: number } {
  const scale = Math.min(
    1,
    maxEdge / Math.max(width, height),
    Math.sqrt(MAX_PIXELS / (width * height)),
  );
  return { width: Math.floor(width * scale), height: Math.floor(height * scale) };
}

/** The part of the photo to keep for one thing: its box with some room around it. */
export function cropFor(
  box: PhotoBox,
  photo: { width: number; height: number },
): { originX: number; originY: number; width: number; height: number } | null {
  const room = 0.12 * Math.max(box.right - box.left, box.bottom - box.top);
  const left = Math.floor(Math.max(0, box.left - room));
  const top = Math.floor(Math.max(0, box.top - room));
  const right = Math.ceil(Math.min(photo.width, box.right + room));
  const bottom = Math.ceil(Math.min(photo.height, box.bottom + room));
  // Too small to be a picture of anything: use the whole photo.
  if (!(right - left >= 24 && bottom - top >= 24)) return null;
  return { originX: left, originY: top, width: right - left, height: bottom - top };
}

export type Make = { brand?: string; model?: string };

/** "Black Diamond Camalot C4", or nothing. */
export const makeText = (make: Make | undefined) =>
  [make?.brand, make?.model].filter(Boolean).join(' ');

/** Which category it goes in, and which kind within it. */
export type Sorted = { category: string; kind: string | null };

export type ListedThing = {
  id: string;
  title: string;
  size: SizeCategory;
  /** Read on it, or confirmed by the driver. */
  brand?: string;
  model?: string;
  /** Recognised, not read. Saved only when the driver says it is right. */
  maybe?: Make;
  /** What it would sell for second-hand, in cents. A guess, for the thing under this name. */
  estimate?: number;
  /** What it would cost to buy again, new, in cents. Also for the thing under this name. */
  replacement?: number;
  /** Where it belongs, from its photo, for the thing under this name. */
  sorted?: Sorted;
  /** Ticked: it goes in the bin. */
  taking: boolean;
  /** Its own photo is still being read. */
  naming?: boolean;
};

export type NamedThing = {
  title: string;
  size: SizeCategory;
  brand: string | null;
  model: string | null;
  maybe_brand: string | null;
  maybe_model: string | null;
  estimate: number | null;
  replacement: number | null;
  sorted: Sorted | null;
  booked_id: string | null;
};

/**
 * Fill in a thing from what was read in its own photo. A name the driver typed meanwhile stays,
 * and a thing no longer waiting (removed, or packed under a typed name) is left as it is.
 */
export function nameThing<T extends ListedThing>(
  list: readonly T[],
  id: string,
  found: NamedThing,
): T[] {
  // Its line on the booking, unless another thing has that line already.
  const line = list.some((t) => t.id === found.booked_id) ? null : found.booked_id;
  return list.map((t) =>
    t.id === id && t.naming
      ? {
          ...t,
          id: line ?? t.id,
          title: t.title.trim() ? t.title : found.title,
          size: found.size,
          brand: found.brand ?? undefined,
          model: found.model ?? undefined,
          maybe: { brand: found.maybe_brand ?? undefined, model: found.maybe_model ?? undefined },
          // A name the driver typed may be of something else, so that one is priced and sorted later.
          estimate: t.title.trim() ? undefined : (found.estimate ?? undefined),
          replacement: t.title.trim() ? undefined : (found.replacement ?? undefined),
          sorted: t.title.trim() ? undefined : (found.sorted ?? undefined),
          naming: false,
        }
      : t,
  );
}

/**
 * The ids for things found in a photo. The first one that belongs to a line on the booking takes
 * that line's place, so "A bunch of things" does not stay behind as still to be picked up.
 */
export function assignIds<T extends { booked_id: string | null; sure: boolean }>(
  found: readonly T[],
  used: ReadonlySet<string>,
  newId: () => string,
): (T & { id: string })[] {
  const taken = new Set(used);
  const ids = new Map<number, string>();
  // Things surely going first: a doubtful one may be left behind, and the line with it.
  for (const sure of [true, false])
    found.forEach((thing, i) => {
      if (thing.sure !== sure || !thing.booked_id || taken.has(thing.booked_id)) return;
      taken.add(thing.booked_id);
      ids.set(i, thing.booked_id);
    });
  return found.map((thing, i) => ({ ...thing, id: ids.get(i) ?? newId() }));
}

/** A change by a person. The estimate and category were for what it was before: the server does those again. */
export function changeThing<T extends ListedThing>(thing: T, to: Partial<T>): T {
  const renamed =
    (to.title !== undefined && to.title.trim() !== thing.title.trim()) ||
    ('brand' in to && to.brand !== thing.brand) ||
    ('model' in to && to.model !== thing.model);
  return {
    ...thing,
    ...to,
    ...(renamed ? { estimate: undefined, replacement: undefined, sorted: undefined } : {}),
  };
}

/** What can go into the bin now, and what is ticked but needs its own label. */
export function splitForBin<T extends ListedThing>(list: readonly T[]) {
  const taking = list.filter((t) => t.taking && t.title.trim());
  return {
    bin: taking.filter((t) => t.size !== 'oversized'),
    own: taking.filter((t) => t.size === 'oversized'),
  };
}

/** A thing to add at home, before it is saved. */
export type NewRow = ListedThing & {
  /** Its photo was not read, so a person types the name. */
  nameless?: boolean;
  /** On the list already: only its photo still has to be sent. */
  added?: boolean;
};

/** Why the list cannot be saved yet. `pending`: photos that are not on it yet. */
export function notReady(rows: readonly NewRow[], pending: number): string | undefined {
  if (pending > 0) return 'Some photos are still being added. Wait a moment.';
  if (rows.some((r) => r.naming && !r.title.trim()))
    return 'Some names are still being found. Wait a moment, or type them.';
  if (rows.some((r) => !r.title.trim())) return 'Give each thing a name, or take it off the list.';
}

/** Why the list does not fit in places of their own. */
export function tooMany(rows: readonly NewRow[], plan: HomePlan | undefined): string | undefined {
  const left = plan ? thingsLeft(plan) : null;
  const adding = rows.filter((r) => !r.added).length;
  if (!plan || left === null || adding <= left) return;
  return left === 0
    ? `The free plan has ${count(plan.free_things, 'thing')}, and they are all used.`
    : `Only ${left} more ${left === 1 ? 'fits' : 'fit'} on the free plan. Take ${adding - left} off this list.`;
}
