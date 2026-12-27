// The floor plan of a site and its lockers. For staff.
import { SHELF_MAX } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

const inches = z.number().int().nullable();
export const mapDoorSchema = z.enum(['top', 'right', 'bottom', 'left']);

const cutoutSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(1),
  depth: z.number().int().min(1),
});

export const siteMapPlaceSchema = z.object({
  id: z.uuid(),
  parent_id: z.uuid().nullable(),
  kind: z.enum(['site', 'floor', 'locker', 'shelf', 'bin', 'spot']),
  name: z.string(),
  zone: z.enum(['front', 'back']).nullable(),
  x: inches,
  y: inches,
  width: inches,
  depth: inches,
  door: mapDoorSchema.nullable(),
  /** Of a site, floor or locker: the parts of its rectangle that are not in the room. */
  cutouts: z.array(cutoutSchema),
  /** Of a floor: its order in the building. 1 is the main floor. */
  floor: z.number().int().nullable(),
  /** Of a shelf: how many levels it has, and how many bins fit side by side on one. */
  levels: z.number().int().nullable(),
  slots: z.number().int().nullable(),
  /** Of a bin on a shelf: 1 is the lowest level, and the top or left end of the shelf on the map. */
  level: z.number().int().nullable(),
  slot: z.number().int().nullable(),
  things: z.number().int(),
  /** Holds something, or a customer is renting it. */
  in_use: z.boolean(),
});
export type SiteMapPlace = z.infer<typeof siteMapPlaceSchema>;

/** A site and every place in it, by name. Empty when there is no such site. */
export async function getSiteMap(db: StorageClient, siteId: string): Promise<SiteMapPlace[]> {
  const { data, error } = await db.rpc('site_map', { p_site_id: siteId });
  if (error) throw new ActionError(error.message, error.code, error.hint);
  return z
    .array(siteMapPlaceSchema)
    .parse(data)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export const mapPlanSchema = z.object({
  roomId: z.uuid(),
  width: z.number().int().min(12, 'Too small.').max(12000, 'Too big.'),
  depth: z.number().int().min(12, 'Too small.').max(12000, 'Too big.'),
  door: mapDoorSchema.nullable(),
  cutouts: z.array(cutoutSchema).max(20, 'Cut out at most 20 parts.'),
  places: z.array(
    z.object({
      id: z.uuid(),
      x: z.number().int(),
      y: z.number().int(),
      width: z.number().int().min(6, 'Too small.').max(12000, 'Too big.'),
      depth: z.number().int().min(6, 'Too small.').max(12000, 'Too big.'),
      /** Of a locker: give it this size. Without it, only its position is saved. */
      resize: z.boolean().optional(),
    }),
  ),
});
export type MapPlan = z.infer<typeof mapPlanSchema>;

/** Save where everything in one site or locker is. */
export async function saveMap(db: StorageClient, plan: MapPlan) {
  const { error } = await db.rpc('save_map', {
    p_room_id: plan.roomId,
    p_width: plan.width,
    p_depth: plan.depth,
    // The generated types do not know that this may be null.
    p_door: plan.door as string,
    p_places: plan.places,
    p_cutouts: plan.cutouts,
  });
  if (error) throw new ActionError(error.message, error.code, error.hint);
}

export const shelfPlanSchema = z.object({
  shelfId: z.uuid(),
  levels: z.number().int().min(1).max(SHELF_MAX.levels),
  slots: z.number().int().min(1).max(SHELF_MAX.slots),
  bins: z.array(
    z.object({ id: z.uuid(), level: z.number().int().min(1), slot: z.number().int().min(1) }),
  ),
});
export type ShelfPlan = z.infer<typeof shelfPlanSchema>;

/** Save how many levels a shelf has and where each bin on it is. */
export async function saveShelf(db: StorageClient, plan: ShelfPlan) {
  const { error } = await db.rpc('save_shelf', {
    p_shelf_id: plan.shelfId,
    p_levels: plan.levels,
    p_slots: plan.slots,
    p_bins: plan.bins,
  });
  if (error) throw new ActionError(error.message, error.code, error.hint);
}
