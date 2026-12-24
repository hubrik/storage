// What is in a bin or on a floor spot, one thing in it, and taking a thing out. For staff.
import { itemStatusSchema } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { listLocations, type Location } from './inventory';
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

/** Things by name. */
function byName(rows: unknown[]): StoredThing[] {
  return z
    .array(storedThingSchema)
    .parse(rows)
    .sort((a, b) =>
      (a.title ?? '').localeCompare(b.title ?? '', 'en', { numeric: true, sensitivity: 'base' }),
    );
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
  const things = byName(here.data);
  const arriving = byName(coming.data.map((row) => row.item));
  return {
    things,
    arriving,
    owner: rental.data?.customer ?? things[0]?.owner ?? arriving[0]?.owner ?? null,
  };
}

type Place = Pick<Location, 'id' | 'parent_id' | 'kind' | 'name'>;

/** A place, the places it is in (the biggest first), and every place in it at any depth. */
export function placeBranch<P extends Place>(locations: readonly P[], id: string) {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const place = byId.get(id);
  if (!place) return null;
  const path: P[] = [];
  for (let up = byId.get(place.parent_id ?? ''); up; up = byId.get(up.parent_id ?? ''))
    path.unshift(up);
  const children = new Map<string | null, P[]>();
  for (const l of locations) children.set(l.parent_id, [...(children.get(l.parent_id) ?? []), l]);
  const within = (parentId: string): P[] =>
    (children.get(parentId) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
      .flatMap((l) => [l, ...within(l.id)]);
  return { place, path, inside: within(id) };
}

const PAGE = 500;

/** Every row of a query, however many there are: the API returns at most 1,000 at a time. */
async function everyRow(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{
    data: unknown[] | null;
    error: { message: string; code?: string; hint?: string | null } | null;
  }>,
): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error) fail(error);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

const arrivingSchema = z.object({
  load: z.object({ bin_id: z.uuid() }),
  item: z.looseObject({ id: z.uuid() }),
});

/** A place with everything in it, at any depth: the bins on a shelf, and the things in them. */
export async function getPlace(db: StorageClient, id: string) {
  const branch = placeBranch(await listLocations(db), id);
  if (!branch) return null;
  const ids = [id, ...branch.inside.map((l) => l.id)];
  // A few places at a time, so that the address of the request does not get too long.
  const groups = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
    ids.slice(i * 100, (i + 1) * 100),
  );
  const [here, coming, rentals, label] = await Promise.all([
    Promise.all(
      groups.map((group) =>
        everyRow((from, to) =>
          db
            .from('items')
            .select(THING_SELECT)
            .in('location_id', group)
            .order('id')
            .range(from, to),
        ),
      ),
    ),
    Promise.all(
      groups.map((group) =>
        everyRow((from, to) =>
          db
            .from('pickup_items')
            .select(`load:pickup_loads!inner(bin_id), item:items!inner(${THING_SELECT})`)
            .in('load.bin_id', group)
            .eq('item.status', 'in_transit')
            .is('item.label_id', null)
            .order('item_id')
            .range(from, to),
        ),
      ),
    ),
    Promise.all(
      groups.map((group) =>
        db
          .from('rentals')
          .select('location_id, customer:profiles!rentals_customer_id_fkey(id, full_name, email)')
          .in('location_id', group)
          .is('ended_at', null),
      ),
    ),
    db.from('labels').select('code').eq('target_id', id).is('retired_at', null).maybeSingle(),
  ]);
  if (label.error) fail(label.error);
  const loads = z.array(arrivingSchema).parse(coming.flat());
  const binOf = new Map(loads.map((row) => [row.item.id, row.load.bin_id]));
  const renters = new Map<string, StoredThing['owner']>();
  for (const { data, error } of rentals) {
    if (error) fail(error);
    for (const r of data) if (r.location_id) renters.set(r.location_id, r.customer);
  }
  return {
    ...branch,
    label: label.data?.code ?? null,
    things: byName(here.flat()),
    /** Packed into a bin here at a customer's door, and not stored yet. */
    arriving: byName(loads.map((row) => row.item)).flatMap((thing) => {
      const binId = binOf.get(thing.id);
      return binId ? [{ ...thing, binId }] : [];
    }),
    /** Who rents each bin or spot. */
    renters,
  };
}
export type PlaceWithContents = NonNullable<Awaited<ReturnType<typeof getPlace>>>;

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
