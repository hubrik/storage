// What is in a bin or on a floor spot, one thing in it, and taking a thing out. For staff.
import { itemStatusSchema } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export const storedThingSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  status: itemStatusSchema,
  owner: z.object({ id: z.uuid(), full_name: z.string().nullable(), email: z.string().nullable() }),
  label: z.object({ code: z.string() }).nullable(),
  location: z.object({ id: z.uuid(), name: z.string(), kind: z.string() }).nullable(),
  photos: z.array(
    z.object({
      storage_path: z.string(),
      thumb_path: z.string().nullable(),
      kind: z.string(),
      is_main: z.boolean(),
      created_at: z.string(),
    }),
  ),
});
export type StoredThing = z.infer<typeof storedThingSchema>;

const THING_SELECT =
  'id, title, brand, model, status, owner:profiles!items_owner_id_fkey(id, full_name, email), label:labels!items_label_id_fkey(code), location:locations!items_location_id_fkey(id, name, kind), photos:item_photos(storage_path, thumb_path, kind, is_main, created_at)';

/** The picture to know a thing by: the one its owner picked, then the first one taken. */
export function thingPhoto(thing: Pick<StoredThing, 'photos'>) {
  return [...thing.photos].sort(
    (a, b) => Number(b.is_main) - Number(a.is_main) || a.created_at.localeCompare(b.created_at),
  )[0];
}

export type PlaceThings = {
  things: StoredThing[];
  /** Packed into this bin at a customer's door, and not stored yet. */
  arriving: StoredThing[];
  /** Whose bin it is now. Nobody's when it is empty. */
  owner: StoredThing['owner'] | null;
};

/** Everything in a bin or on a spot, by name. */
export async function listPlaceThings(db: StorageClient, placeId: string): Promise<PlaceThings> {
  const [here, coming, rental] = await Promise.all([
    db.from('items').select(THING_SELECT).eq('location_id', placeId),
    db
      .from('pickup_items')
      .select(`load:pickup_loads!inner(bin_id), item:items!inner(${THING_SELECT})`)
      .eq('load.bin_id', placeId)
      .eq('item.status', 'in_transit')
      .is('item.label_id', null),
    db
      .from('rentals')
      .select('customer:profiles!rentals_customer_id_fkey(id, full_name, email)')
      .eq('location_id', placeId)
      .is('ended_at', null)
      .maybeSingle(),
  ]);
  if (here.error) fail(here.error);
  if (coming.error) fail(coming.error);
  if (rental.error) fail(rental.error);
  const byName = (rows: unknown[]) =>
    z
      .array(storedThingSchema)
      .parse(rows)
      .sort((a, b) =>
        (a.title ?? '').localeCompare(b.title ?? '', 'en', { numeric: true, sensitivity: 'base' }),
      );
  const things = byName(here.data);
  const arriving = byName(coming.data.map((row) => row.item));
  return {
    things,
    arriving,
    owner: rental.data?.customer ?? things[0]?.owner ?? arriving[0]?.owner ?? null,
  };
}

/** One thing. Null when it is gone. */
export async function getStoredThing(db: StorageClient, id: string): Promise<StoredThing | null> {
  const { data, error } = await db.from('items').select(THING_SELECT).eq('id', id).maybeSingle();
  if (error) fail(error);
  return data ? storedThingSchema.parse(data) : null;
}

/** What its owner has not paid from earlier bills, in cents. */
export async function getOwnerUnpaid(db: StorageClient, itemId: string): Promise<number> {
  const { data, error } = await db.rpc('item_owner_unpaid', { p_item_id: itemId });
  if (error) fail(error);
  return z.number().int().parse(data);
}

/** Out of storage for good: it went home with its owner, or it was never here (`mistake`). */
export async function takeOutOfStorage(db: StorageClient, itemId: string, mistake: boolean) {
  const { error } = await db.rpc('take_out_of_storage', {
    p_item_id: itemId,
    p_mistake: mistake,
  });
  if (error) fail(error);
}
