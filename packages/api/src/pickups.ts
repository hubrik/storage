import { dayName, formatCents, OFFICE_TZ, windowLabel } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';

/** An RPC error with the server's hint (e.g. 'needs_label', 'not_booked') kept. */
export class ActionError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly hint?: string,
  ) {
    super(message);
  }
}

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const sizeSchema = z.enum(['small', 'medium', 'large', 'oversized']);

// ---------------------------------------------------------------------------
// Customer: pickups
// ---------------------------------------------------------------------------

/** The next days a site does pickups. None when it does not. */
export async function getPickupDates(
  db: StorageClient,
  siteId: string,
  count = 4,
): Promise<string[]> {
  const { data, error } = await db.rpc('pickup_dates', { p_site_id: siteId, p_count: count });
  if (error) fail(error);
  return z.array(z.string()).parse(data);
}

/** What one pickup from a site costs, however much is sent. */
export async function getPickupPrice(db: StorageClient, siteId: string): Promise<number> {
  const { data, error } = await db.rpc('pickup_price', { p_site_id: siteId });
  if (error) fail(error);
  return z.number().int().parse(data);
}

/** Before booking. Nothing to say where pickups are free. */
export const pickupPriceLine = (cents: number, owner?: string | null): string | null =>
  cents > 0
    ? `The pickup is ${formatCents(cents)}, however much you send. It goes on ${owner ? `${owner}’s` : 'your'} monthly bill, next to the fee for each bin or thing we take in. Cancelling is free.`
    : null;

export const pickupThingSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1, 'Give it a short name').max(120),
  size: sizeSchema.optional(),
  /** A new thing that belongs to the team. One that is there already stays whose it is. */
  shared: z.boolean().optional(),
});
export const bookPickupSchema = z.object({
  pickupId: z.uuid(),
  siteId: z.uuid(),
  date: z.iso.date(),
  address: z.string().trim().min(5, 'Add your street address').max(300),
  notes: z.string().trim().max(1000).optional(),
  things: z.array(pickupThingSchema).min(1, 'Add at least one thing').max(100),
  /** Someone whose team they are on. Left out: for themselves. */
  ownerId: z.uuid().optional(),
});
export type BookPickupInput = z.input<typeof bookPickupSchema>;

export async function bookPickup(db: StorageClient, input: BookPickupInput) {
  const p = bookPickupSchema.parse(input);
  const { data, error } = await db.rpc('book_pickup', {
    p_pickup_id: p.pickupId,
    p_site_id: p.siteId,
    p_date: p.date,
    p_address: p.address,
    p_items: p.things,
    p_notes: p.notes ?? '',
    p_owner_id: p.ownerId,
  });
  if (error) fail(error);
  return data;
}

export const bookDropOffSchema = bookPickupSchema
  .omit({ siteId: true, date: true, address: true })
  .extend({ windowId: z.uuid('Pick a time') });

/** The customer brings their things to us, at one of the open times. Free. */
export async function bookDropOff(db: StorageClient, input: z.input<typeof bookDropOffSchema>) {
  const p = bookDropOffSchema.parse(input);
  const { data, error } = await db.rpc('book_drop_off', {
    p_pickup_id: p.pickupId,
    p_window_id: p.windowId,
    p_items: p.things,
    p_notes: p.notes ?? '',
    p_owner_id: p.ownerId,
  });
  if (error) fail(error);
  return data;
}

export async function cancelPickup(db: StorageClient, pickupId: string) {
  const { error } = await db.rpc('cancel_pickup', { p_pickup_id: pickupId });
  if (error) fail(error);
}

const pickupItemSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  status: z.string(),
  size_category: sizeSchema.nullable(),
  // Missing in a list this phone kept from before.
  brand: z.string().nullish(),
  model: z.string().nullish(),
  label: z.object({ code: z.string() }).nullable(),
  photos: z.array(z.object({ storage_path: z.string(), kind: z.string() })),
});

export const pickupSchema = z.object({
  id: z.uuid(),
  site_id: z.uuid(),
  customer_id: z.uuid(),
  pickup_date: z.string(),
  address: z.string(),
  notes: z.string().nullable(),
  status: z.enum(['booked', 'collected', 'cancelled']),
  driver_id: z.uuid().nullable(),
  signed_off_name: z.string().nullable(),
  collected_count: z.number().int().nullable(),
  // Missing in a list a phone kept from before.
  price_cents: z.number().int().default(0),
  /** Set for a drop-off: when the customer comes to us. The address is ours then. */
  window: z
    .object({
      starts_at: z.string(),
      ends_at: z.string(),
      /** Null for customers, who find their sites with `listSites`. */
      site: z.object({ timezone: z.string().nullable() }).nullish(),
    })
    .nullish(),
  customer: z.object({ full_name: z.string().nullable(), phone: z.string().nullable() }).nullable(),
  driver: z.object({ full_name: z.string().nullable() }).nullable().optional(),
  pickup_items: z.array(
    z.object({
      item: pickupItemSchema,
      /** The bin it was packed into at the door; it has no label of its own then. */
      load: z.object({ bin_name: z.string() }).nullable().optional(),
    }),
  ),
});
export type Pickup = z.infer<typeof pickupSchema>;

/** The day we come, or the day and time a customer comes to us. */
export const pickupWhen = (
  pickup: Pick<Pickup, 'pickup_date' | 'window'>,
  timeZone: string = OFFICE_TZ,
): string =>
  pickup.window
    ? windowLabel(pickup.window, pickup.window.site?.timezone ?? timeZone)
    : dayName(pickup.pickup_date);

const PICKUP_SELECT =
  'id, site_id, customer_id, pickup_date, address, notes, status, driver_id, signed_off_name, collected_count, price_cents, window:collection_windows(starts_at, ends_at, site:locations(timezone)), customer:profiles!pickups_customer_id_fkey(full_name, phone), pickup_items(load:pickup_loads(bin_name), item:items(id, title, brand, model, status, size_category, label:labels!items_label_id_fkey(code), photos:item_photos(storage_path, kind)))';
const ADMIN_PICKUP_SELECT = `${PICKUP_SELECT}, driver:profiles!pickups_driver_id_fkey(full_name)`;

/** The customer's booked pickup, if any. */
export async function getMyOpenPickup(db: StorageClient, userId: string): Promise<Pickup | null> {
  const { data, error } = await db
    .from('pickups')
    .select(PICKUP_SELECT)
    .eq('customer_id', userId)
    .eq('status', 'booked')
    .maybeSingle();
  if (error) fail(error);
  return data ? pickupSchema.parse(data) : null;
}

/** Where we last came for this customer's things, to save typing it again. */
export async function getLastPickupAddress(
  db: StorageClient,
  userId: string,
): Promise<string | null> {
  const { data, error } = await db
    .from('pickups')
    .select('address')
    .eq('customer_id', userId)
    .is('window_id', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) fail(error);
  return data?.address ?? null;
}

// ---------------------------------------------------------------------------
// Customer: collection
// ---------------------------------------------------------------------------

export const slotSchema = z.object({
  id: z.uuid(),
  starts_at: z.string(),
  ends_at: z.string(),
  capacity: z.number().int(),
  spots_left: z.number().int(),
});
export type CollectionSlot = z.infer<typeof slotSchema>;

/** Upcoming times at the site the thing is kept at. */
export async function getCollectionSlots(
  db: StorageClient,
  itemId: string,
): Promise<CollectionSlot[]> {
  const { data, error } = await db.rpc('collection_slots', { p_item_id: itemId });
  if (error) fail(error);
  return z.array(slotSchema).parse(data);
}

/** When customers can come to a site, to bring things or to collect them. */
export async function getVisitTimes(db: StorageClient, siteId: string): Promise<CollectionSlot[]> {
  const { data, error } = await db.rpc('visit_times', { p_site_id: siteId });
  if (error) fail(error);
  return z.array(slotSchema).parse(data);
}

const toRetrieveSchema = z.object({ item_id: z.uuid(), site_id: z.uuid() });
export type ToRetrieve = z.infer<typeof toRetrieveSchema>;

/** The things someone can still pick a time to collect, and the site each is at. */
export async function getThingsToRetrieve(
  db: StorageClient,
  ownerId?: string,
): Promise<ToRetrieve[]> {
  const { data, error } = await db.rpc('things_to_retrieve', { p_owner_id: ownerId });
  if (error) fail(error);
  return z.array(toRetrieveSchema).parse(data);
}

export async function bookCollection(
  db: StorageClient,
  input: { bookingId: string; windowId: string; itemIds: string[] },
) {
  const p = z
    .object({ bookingId: z.uuid(), windowId: z.uuid(), itemIds: z.array(z.uuid()).min(1) })
    .parse(input);
  const { error } = await db.rpc('book_collection', {
    p_booking_id: p.bookingId,
    p_window_id: p.windowId,
    p_item_ids: p.itemIds,
  });
  if (error) fail(error);
}

export async function cancelCollection(db: StorageClient, bookingId: string) {
  const { error } = await db.rpc('cancel_collection', { p_booking_id: bookingId });
  if (error) fail(error);
}

/** Change the time of a booking; a time that turns out to be full leaves the old one in place. */
export async function moveCollection(db: StorageClient, bookingId: string, windowId: string) {
  const { error } = await db.rpc('move_collection', {
    p_booking_id: bookingId,
    p_window_id: windowId,
  });
  if (error) fail(error);
}

/** Undo "bring it home" before staff pull it. Gives up its collection time too. */
export async function keepStored(db: StorageClient, itemId: string) {
  const { error } = await db.rpc('keep_stored', { p_item_id: itemId });
  if (error) fail(error);
}

export const bookingSchema = z.object({
  id: z.uuid(),
  status: z.enum(['booked', 'completed', 'cancelled']),
  window: z.object({ site_id: z.uuid(), starts_at: z.string(), ends_at: z.string() }),
  items: z.array(z.object({ item_id: z.uuid() })),
});
export type CollectionBooking = z.infer<typeof bookingSchema>;

/** Open collection bookings, soonest first: the customer's, and those of the teams they are on. */
export async function getMyBookings(db: StorageClient): Promise<CollectionBooking[]> {
  const { data, error } = await db
    .from('collection_bookings')
    .select(
      'id, status, window:collection_windows(site_id, starts_at, ends_at), items:collection_booking_items(item_id)',
    )
    .eq('status', 'booked');
  if (error) fail(error);
  return z
    .array(bookingSchema)
    .parse(data)
    .sort((a, b) => a.window.starts_at.localeCompare(b.window.starts_at));
}

// ---------------------------------------------------------------------------
// Driver and staff
// ---------------------------------------------------------------------------

/** Pickups on a day. RLS gives a driver only their own; staff see all. */
export async function getStops(db: StorageClient, date: string): Promise<Pickup[]> {
  const { data, error } = await db
    .from('pickups')
    .select(ADMIN_PICKUP_SELECT)
    .eq('pickup_date', date)
    .neq('status', 'cancelled')
    .order('created_at');
  if (error) fail(error);
  return z.array(pickupSchema).parse(data);
}

/** Fix the name of a thing before the customer signs. */
export async function renamePickupThing(
  db: StorageClient,
  pickupId: string,
  itemId: string,
  title: string,
) {
  const { error } = await db.rpc('rename_pickup_thing', {
    p_pickup_id: pickupId,
    p_item_id: itemId,
    p_title: title,
  });
  if (error) fail(error);
}

/** Back out of its bin, or off its label: still on the list, not picked up. */
export async function takeOutThing(db: StorageClient, pickupId: string, itemId: string) {
  const { error } = await db.rpc('take_out_thing', { p_pickup_id: pickupId, p_item_id: itemId });
  if (error) fail(error);
}

/** Who made it and which model it is. Empty empties it. */
export async function setPickupThingMake(
  db: StorageClient,
  pickupId: string,
  itemId: string,
  make: { brand: string; model: string },
) {
  const { error } = await db.rpc('set_pickup_thing_make', {
    p_pickup_id: pickupId,
    p_item_id: itemId,
    p_brand: make.brand,
    p_model: make.model,
  });
  if (error) fail(error);
}

/** Off the list, and out of the customer's things. */
export async function removePickupThing(db: StorageClient, pickupId: string, itemId: string) {
  const { error } = await db.rpc('remove_pickup_thing', {
    p_pickup_id: pickupId,
    p_item_id: itemId,
  });
  if (error) fail(error);
}

/** The list has to change after the customer signed: they sign again. */
export async function reopenPickup(db: StorageClient, pickupId: string) {
  const { error } = await db.rpc('reopen_pickup', { p_pickup_id: pickupId });
  if (error) fail(error);
}

export async function receiveItem(db: StorageClient, containerCode: string, itemCode: string) {
  const { data, error } = await db.rpc('receive_item', {
    p_container_code: containerCode,
    p_item_code: itemCode,
  });
  if (error) fail(error);
  return data;
}

export const pickRowSchema = z.object({
  item_id: z.uuid(),
  title: z.string().nullable(),
  size_category: sizeSchema.nullable(),
  status: z.string(),
  owner_name: z.string().nullable(),
  booking_id: z.uuid(),
  window_starts_at: z.string(),
  locker: z.string().nullable(),
  shelf: z.string().nullable(),
  place: z.string().nullable(),
  place_kind: z.string().nullable(),
  label_code: z.string().nullable(),
  /** On the collection shelf already. */
  pulled: z.boolean(),
});
export type PickRow = z.infer<typeof pickRowSchema>;

/** What to pull at one site for a day there. */
export async function getPickList(
  db: StorageClient,
  siteId: string,
  date: string,
): Promise<PickRow[]> {
  const { data, error } = await db.rpc('pick_list', { p_site_id: siteId, p_date: date });
  if (error) fail(error);
  return z.array(pickRowSchema).parse(data);
}

/** "Bin B-14": what a thing is in or on, for someone walking to it. */
export function pickPlace(row: Pick<PickRow, 'place' | 'place_kind'>): string {
  if (!row.place) return 'No place';
  const kind = row.place_kind === 'spot' ? 'Spot' : row.place_kind === 'shelf' ? 'Locker' : 'Bin';
  return `${kind} ${row.place}`;
}

/** Group a pick list by locker, then shelf, keeping walking order. */
export function groupPickList(
  rows: readonly PickRow[],
): { locker: string; shelves: { shelf: string; rows: PickRow[] }[] }[] {
  const lockers: { locker: string; shelves: { shelf: string; rows: PickRow[] }[] }[] = [];
  for (const row of rows) {
    const lockerName = row.locker ?? 'Not in a room';
    const shelfName = row.shelf ?? (row.place_kind === 'spot' ? 'Floor spots' : 'No locker');
    let locker = lockers.find((l) => l.locker === lockerName);
    if (!locker) lockers.push((locker = { locker: lockerName, shelves: [] }));
    let shelf = locker.shelves.find((s) => s.shelf === shelfName);
    if (!shelf) locker.shelves.push((shelf = { shelf: shelfName, rows: [] }));
    shelf.rows.push(row);
  }
  return lockers;
}

export async function pullItem(
  db: StorageClient,
  itemId: string,
  shelfCode: string,
  newLabelCode?: string,
) {
  const { error } = await db.rpc('pull_item', {
    p_item_id: itemId,
    p_shelf_code: shelfCode,
    p_new_label_code: newLabelCode,
  });
  if (error) fail(error);
}

export const handoverCheckSchema = z.object({
  item_id: z.uuid(),
  title: z.string().nullable(),
  for_name: z.string().nullable(),
  /** True for someone who bought it, false for its owner. */
  buyer: z.boolean(),
  amount_due: z.number().int(),
  starts_at: z.string(),
  ends_at: z.string(),
  /** The time zone of the site it is collected at. */
  timezone: z.string(),
  photo_path: z.string().nullable(),
});
export type HandoverCheck = z.infer<typeof handoverCheckSchema>;

/** What to check at the counter before handing a thing over. Changes nothing. */
export async function checkHandover(db: StorageClient, itemCode: string): Promise<HandoverCheck> {
  const { data, error } = await db.rpc('handover_check', { p_item_code: itemCode });
  if (error) fail(error);
  return handoverCheckSchema.parse(data);
}

/** What the owner collecting this thing has not paid from earlier bills, in cents; 0 for a buyer. */
export async function getHandoverUnpaid(db: StorageClient, itemCode: string): Promise<number> {
  const { data, error } = await db.rpc('handover_unpaid', { p_item_code: itemCode });
  if (error) fail(error);
  return z.number().int().parse(data);
}

export async function handOver(db: StorageClient, itemCode: string) {
  const { data, error } = await db.rpc('hand_over', { p_item_code: itemCode });
  if (error) fail(error);
  return data;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function listUpcomingPickups(db: StorageClient, fromDate: string): Promise<Pickup[]> {
  const { data, error } = await db
    .from('pickups')
    .select(ADMIN_PICKUP_SELECT)
    .gte('pickup_date', fromDate)
    .neq('status', 'cancelled')
    .order('pickup_date')
    .order('created_at');
  if (error) fail(error);
  return z.array(pickupSchema).parse(data);
}

export async function assignPickup(db: StorageClient, pickupId: string, driverId: string | null) {
  // Null takes the pickup back; generated RPC types cannot mark an argument as nullable.
  const { error } = await db.rpc('assign_pickup', {
    p_pickup_id: pickupId,
    p_driver_id: driverId as string,
  });
  if (error) fail(error);
}

export const newWindowSchema = z
  .object({
    siteId: z.uuid(),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    capacity: z.number().int().min(1).max(500),
  })
  .refine((w) => new Date(w.endsAt) > new Date(w.startsAt), {
    message: 'The end must be after the start',
  });

export async function createCollectionWindow(
  db: StorageClient,
  input: z.input<typeof newWindowSchema>,
) {
  const w = newWindowSchema.parse(input);
  const { error } = await db.from('collection_windows').insert({
    site_id: w.siteId,
    starts_at: w.startsAt,
    ends_at: w.endsAt,
    capacity: w.capacity,
  });
  if (error) fail(error);
}

export async function deleteCollectionWindow(db: StorageClient, id: string) {
  const { error } = await db.from('collection_windows').delete().eq('id', id);
  if (error) fail(error);
}
