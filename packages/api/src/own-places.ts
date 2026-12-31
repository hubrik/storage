// A customer's own places: their garage or basement, with rooms, shelves and bins.
import {
  withInside,
  type ChangedKind,
  type MapKind,
  type OwnPlace,
  type ShelfGrid,
  type ShelfPlace,
  type SizeCategory,
  type Sorted,
} from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';
import { removePlaceFiles } from './place-details';
import { everyRow } from './rows';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export const ownPlaceSchema = z.object({
  id: z.uuid(),
  parent_id: z.uuid().nullable(),
  kind: z.enum(['site', 'floor', 'locker', 'shelf', 'bin', 'spot']),
  name: z.string(),
  label: z.string().nullable(),
  things: z.number().int(),
  width: z.number().int().nullable(),
  depth: z.number().int().nullable(),
  height: z.number().int().nullable(),
  photo_path: z.string().nullable(),
  floor: z.number().int().nullable(),
  levels: z.number().int().nullable(),
  slots: z.number().int().nullable(),
  level: z.number().int().nullable(),
  slot: z.number().int().nullable(),
  shared: z.boolean(),
});

/** All places of one customer that the signed-in one may see: their own, or those of a team's owner. */
export async function listOwnPlaces(db: StorageClient, ownerId: string): Promise<OwnPlace[]> {
  const { data, error } = await db.rpc('own_places', { p_owner_id: ownerId });
  check(error);
  return z.array(ownPlaceSchema).parse(data);
}

/** Whose a place is, for someone who may see it. Null when they may not, or it is gone. */
export async function whosePlace(db: StorageClient, id: string) {
  const { data, error } = await db
    .from('locations')
    .select('owner_id, shared')
    .eq('id', id)
    .maybeSingle();
  check(error);
  return data?.owner_id ? { owner_id: data.owner_id, shared: data.shared } : null;
}

export type NewPlace = {
  /** Chosen here, so that sending it twice adds one. */
  id: string;
  kind: MapKind;
  name: string;
  /** Null for a whole new place, such as "Home". */
  parentId: string | null;
  /** The label that is stuck on it. */
  labelCode?: string;
  /** Whose it is, for someone on their team. */
  ownerId?: string;
  /** For a whole new place: it belongs to the team. Anything else takes after what it is in. */
  shared?: boolean;
};

export const placeNameSchema = z
  .string()
  .trim()
  .min(1, 'Give it a name.')
  .max(60, 'Use a shorter name.');

export async function addOwnPlace(db: StorageClient, place: NewPlace) {
  const { error } = await db.rpc('add_own_place', {
    p_id: place.id,
    p_kind: place.kind,
    p_name: placeNameSchema.parse(place.name),
    p_parent_id: place.parentId ?? undefined,
    p_label_code: place.labelCode,
    p_owner_id: place.ownerId,
    p_shared: place.shared,
  });
  check(error);
}

export async function renameOwnPlace(db: StorageClient, id: string, name: string) {
  const { error } = await db.rpc('rename_own_place', {
    p_id: id,
    p_name: placeNameSchema.parse(name),
  });
  check(error);
}

/** A whole place, floor or area with everything in it, given to the team or taken back. */
export async function shareOwnPlace(db: StorageClient, id: string, shared: boolean) {
  const { error } = await db.rpc('share_own_place', { p_id: id, p_shared: shared });
  check(error);
}

/** With everything in it. */
export async function moveOwnPlace(db: StorageClient, id: string, toId: string) {
  const { error } = await db.rpc('move_own_place', { p_id: id, p_to_id: toId });
  check(error);
}

/** To a place on a shelf with levels: another shelf, or the one it is on. `grid` is from `gridForBin`. */
export async function placeOwnBin(
  db: StorageClient,
  id: string,
  shelfId: string,
  grid: ShelfGrid,
  to: ShelfPlace,
) {
  const { error } = await db.rpc('place_own_bin', {
    p_id: id,
    p_shelf_id: shelfId,
    p_slots: grid.slots,
    p_bins: Object.entries({ ...grid.places, [id]: to }).map(([bin, at]) => ({ id: bin, ...at })),
  });
  check(error);
}

/** The same place as another kind, with everything in it. A new floor goes on top. */
export async function changeOwnPlaceKind(db: StorageClient, id: string, kind: ChangedKind) {
  const { error } = await db.rpc('change_own_place_kind', { p_id: id, p_kind: kind });
  check(error);
}

/** A floor, above or below the one next to it. At the top or bottom it stays. */
export async function moveOwnFloor(db: StorageClient, id: string, up: boolean) {
  const { error } = await db.rpc('move_own_floor', { p_id: id, p_up: up });
  check(error);
}

/** With the empty places in it, and their pictures. Refused while there are things in it. */
export async function removeOwnPlace(db: StorageClient, places: readonly OwnPlace[], id: string) {
  const { error } = await db.rpc('remove_own_place', { p_id: id });
  check(error);
  await removePlaceFiles(
    db,
    withInside(places, id).flatMap((p) => p.photo_path ?? []),
  );
}

export type NewThing = {
  id: string;
  title: string;
  size: SizeCategory;
  brand?: string;
  model?: string;
  /** What it would sell for second-hand, in cents, when that is known already. */
  estimate?: number;
  /** What it would cost to buy again, new, in cents. */
  replacement?: number;
  /** Where it belongs, read from its photo. */
  sorted?: Sorted;
  /** In a shared space: it belongs to the one who adds it, not to the team. */
  own?: boolean;
};

export async function addOwnThings(db: StorageClient, placeId: string, things: NewThing[]) {
  const { error } = await db.rpc('add_own_things', {
    p_location_id: placeId,
    p_things: things.map(({ sorted, ...thing }) => ({ ...thing, ...sorted })),
  });
  check(error);
}

export async function moveOwnThing(db: StorageClient, itemId: string, placeId: string) {
  const { error } = await db.rpc('move_own_thing', { p_item_id: itemId, p_location_id: placeId });
  check(error);
}

/** All of them or none. */
export async function moveChosenThings(db: StorageClient, ids: readonly string[], placeId: string) {
  const { error } = await db.rpc('move_own_things', { p_ids: [...ids], p_location_id: placeId });
  check(error);
}

const AT_ONCE = 5;
/** Several, each on its own: when one cannot go, the others still do. Returns what went wrong. */
export async function moveOwnThings(
  db: StorageClient,
  itemIds: readonly string[],
  placeId: string,
): Promise<unknown[]> {
  const failed: unknown[] = [];
  for (let i = 0; i < itemIds.length; i += AT_ONCE) {
    const results = await Promise.allSettled(
      itemIds.slice(i, i + AT_ONCE).map((id) => moveOwnThing(db, id, placeId)),
    );
    failed.push(...results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : [])));
  }
  return failed;
}

/** Everything in a place on the list for the next pickup, or off it. Returns how many things that are. */
export async function pickupOwnPlace(db: StorageClient, id: string, on: boolean): Promise<number> {
  const { data, error } = await db.rpc('pickup_own_place', { p_id: id, p_on: on });
  check(error);
  return z.number().int().parse(data);
}

/** One thing on the list for the next pickup, or off it. */
export async function pickupOwnThing(db: StorageClient, itemId: string, on: boolean) {
  const { error } = await db.rpc('pickup_own_thing', { p_item_id: itemId, p_on: on });
  check(error);
}

/** Several on the list for the next pickup, or off it. All of them or none. */
export async function pickupOwnThings(db: StorageClient, ids: readonly string[], on: boolean) {
  const { error } = await db.rpc('pickup_own_things', { p_ids: [...ids], p_on: on });
  check(error);
}

/**
 * Off the list for good: things at home, and things that wait for a pickup, which come off that too. All
 * of them or none.
 */
export async function deleteThings(db: StorageClient, itemIds: readonly string[]) {
  const { error } = await db.rpc('delete_things', { p_ids: [...itemIds] });
  check(error);
}

/** Put a blank label on a place or thing. One that was on it stops working. A room is a whole place, floor or area. */
export async function labelOwn(
  db: StorageClient,
  code: string,
  target: { kind: 'bin' | 'shelf' | 'spot' | 'room' | 'item'; id: string },
) {
  const { error } = await db.rpc('label_own', {
    p_code: code,
    p_target_type: target.kind,
    p_target_id: target.id,
  });
  check(error);
}

/** Blank labels to print. Returns the sheet they are on. */
export async function makeOwnLabels(db: StorageClient, count: number): Promise<string> {
  const { data, error } = await db.rpc('make_own_labels', { p_count: count });
  check(error);
  return z.uuid().parse(data);
}

const placeThingSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  label_id: z.uuid().nullable(),
  size_category: z.enum(['small', 'medium', 'large', 'oversized']).nullable(),
  to_storage_at: z.string().nullable(),
});
export type PlaceThing = z.infer<typeof placeThingSchema>;

/** What is straight in a place, by name. */
export async function listThingsIn(db: StorageClient, placeId: string): Promise<PlaceThing[]> {
  const { data, error } = await db
    .from('items')
    .select('id, title, label_id, size_category, to_storage_at')
    .eq('location_id', placeId)
    .eq('in_own_place', true)
    .order('title');
  check(error);
  return z.array(placeThingSchema).parse(data);
}

/**
 * Where the things are that go from a customer's places to our storage: `listed` on the list for the
 * next pickup, `leaving` booked or on the way. One place id for each thing.
 */
export async function listThingsLeaving(db: StorageClient, ownerId: string) {
  const { data, error } = await db
    .from('items')
    .select('location_id, to_storage_at, home_location_id')
    .eq('owner_id', ownerId)
    .or('to_storage_at.not.is.null,home_location_id.not.is.null');
  check(error);
  return {
    listed: (data ?? []).flatMap((i) => (i.to_storage_at && i.location_id) || []),
    leaving: (data ?? []).flatMap((i) => i.home_location_id ?? []),
  };
}

/**
 * Where the things at home are that are on this account, one place id for each. What belongs to someone
 * else in a shared space is not on it, and goes to our storage with their own pickup.
 */
export async function listWhereOwnThingsAre(db: StorageClient, ownerId: string): Promise<string[]> {
  const rows = await everyRow((from, to) =>
    db
      .from('items')
      .select('id, location_id')
      .eq('owner_id', ownerId)
      .eq('in_own_place', true)
      .order('id')
      .range(from, to),
  );
  return z
    .array(z.object({ location_id: z.uuid().nullable() }))
    .parse(rows)
    .flatMap((r) => r.location_id ?? []);
}

const labelSheetSchema = z.object({
  id: z.uuid(),
  label_count: z.number().int(),
  created_at: z.string(),
});
export type LabelSheet = z.infer<typeof labelSheetSchema>;

/** The last labels someone made, to print again. */
export async function listOwnLabelSheets(db: StorageClient, by: string): Promise<LabelSheet[]> {
  const { data, error } = await db
    .from('label_batches')
    .select('id, label_count, created_at')
    .eq('created_by', by)
    .order('created_at', { ascending: false })
    .limit(5);
  check(error);
  return z.array(labelSheetSchema).parse(data);
}

/** Whether places can be added and changed. For someone else's this only says that they are there. */
export async function mayChangeOwnPlaces(db: StorageClient, ownerId: string): Promise<boolean> {
  const { data, error } = await db
    .from('profiles')
    .select('own_places')
    .eq('id', ownerId)
    .maybeSingle();
  check(error);
  return data?.own_places ?? false;
}

/** For admins: whether this customer may add and change places of their own. */
export async function setOwnPlaces(db: StorageClient, customerId: string, on: boolean) {
  const { error } = await db.rpc('set_own_places', { p_customer_id: customerId, p_on: on });
  check(error);
}
