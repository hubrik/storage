// The floor plan of a site and its lockers. For staff.
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

const inches = z.number().int().nullable();
export const mapDoorSchema = z.enum(['top', 'right', 'bottom', 'left']);

export const siteMapPlaceSchema = z.object({
  id: z.uuid(),
  parent_id: z.uuid().nullable(),
  kind: z.enum(['site', 'locker', 'shelf', 'bin', 'spot']),
  name: z.string(),
  zone: z.enum(['front', 'back']).nullable(),
  x: inches,
  y: inches,
  width: inches,
  depth: inches,
  door: mapDoorSchema.nullable(),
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
  places: z.array(
    z.object({
      id: z.uuid(),
      x: z.number().int(),
      y: z.number().int(),
      width: z.number().int().min(6, 'Too small.').max(12000, 'Too big.'),
      depth: z.number().int().min(6, 'Too small.').max(12000, 'Too big.'),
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
  });
  if (error) throw new ActionError(error.message, error.code, error.hint);
}
