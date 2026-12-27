import { formatCents } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError, getLastPickupAddress } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

export const binToDeliverSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  site_id: z.uuid(),
  /** For the whole trip, however many bins. */
  price_cents: z.number().int(),
  /** What comes along. */
  things: z.array(z.string()),
  /** Things in it that are sold: those stay with us for their buyer. */
  sold: z.number().int(),
});
export type BinToDeliver = z.infer<typeof binToDeliverSchema>;

/** The bins with something in them that we can bring to the door. */
export async function getBinsToDeliver(
  db: StorageClient,
  ownerId?: string,
): Promise<BinToDeliver[]> {
  const { data, error } = await db.rpc('bins_to_deliver', { p_owner_id: ownerId });
  if (error) fail(error);
  return z.array(binToDeliverSchema).parse(data);
}

/** "Bin B-09" */
export const binTitle = (bin: { name: string }) => `Bin ${bin.name}`;

/** "Lamp, Skis and 3 more" */
export function thingsLine(things: string[], most = 3): string {
  const rest = things.length - most;
  if (rest <= 0) return things.join(', ');
  return `${things.slice(0, most).join(', ')} and ${rest} more`;
}

/** Before booking. */
export const deliveryPriceLine = (cents: number, owner?: string | null): string =>
  cents > 0
    ? `The delivery is ${formatCents(cents)}, however many bins you pick. It goes on ${owner ? `${owner}’s` : 'your'} monthly bill once we have been. Cancelling is free.`
    : 'The delivery is free.';

/** What happens at the door. */
export const DELIVERY_AT_THE_DOOR =
  'Someone has to be home. You keep the things, and we take the empty bin back, so you stop paying for it.';

export const bookDeliverySchema = z.object({
  deliveryId: z.uuid(),
  binIds: z.array(z.uuid()).min(1, 'Pick at least one bin').max(100),
  date: z.iso.date('Pick a day'),
  address: z.string().trim().min(5, 'Add your street address').max(300),
  notes: z.string().trim().max(1000).optional(),
  /** Someone whose team they are on. Left out: for themselves. */
  ownerId: z.uuid().optional(),
});
export type BookDeliveryInput = z.input<typeof bookDeliverySchema>;

export async function bookDelivery(db: StorageClient, input: BookDeliveryInput) {
  const p = bookDeliverySchema.parse(input);
  const { data, error } = await db.rpc('book_delivery', {
    p_delivery_id: p.deliveryId,
    p_bin_ids: p.binIds,
    p_date: p.date,
    p_address: p.address,
    p_notes: p.notes ?? '',
    p_owner_id: p.ownerId,
  });
  if (error) fail(error);
  return data;
}

/** By the customer until it is in the van; by the team until it is handed over. */
export async function cancelDelivery(db: StorageClient, deliveryId: string) {
  const { error } = await db.rpc('cancel_delivery', { p_delivery_id: deliveryId });
  if (error) fail(error);
}

export const deliverySchema = z.object({
  id: z.uuid(),
  site_id: z.uuid(),
  delivery_date: z.string(),
  address: z.string(),
  notes: z.string().nullable(),
  price_cents: z.number().int(),
  bins: z.array(
    z.object({ location_id: z.uuid(), name: z.string(), loaded_at: z.string().nullable() }),
  ),
});
export type Delivery = z.infer<typeof deliverySchema>;

/** The delivery on its way to this customer, if any. */
export async function getMyOpenDelivery(
  db: StorageClient,
  ownerId: string,
): Promise<Delivery | null> {
  const { data, error } = await db
    .from('deliveries')
    .select(
      'id, site_id, delivery_date, address, notes, price_cents, bins:delivery_bins(location_id, name, loaded_at)',
    )
    .eq('customer_id', ownerId)
    .eq('status', 'booked')
    .maybeSingle();
  if (error) fail(error);
  if (!data) return null;
  const delivery = deliverySchema.parse(data);
  return { ...delivery, bins: delivery.bins.sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Too late to cancel in the app: something is in the van. */
export const deliveryLeft = (delivery: Pick<Delivery, 'bins'>) =>
  delivery.bins.some((b) => b.loaded_at !== null);

/** "Bin B-09" or "Bins B-09, B-21" */
export const binNames = (bins: { name: string }[]) =>
  `${bins.length === 1 ? 'Bin' : 'Bins'} ${bins.map((b) => b.name).join(', ')}`;

/** Where we last went for this customer, to save typing it again. */
export async function getLastAddress(db: StorageClient, ownerId: string): Promise<string | null> {
  const { data, error } = await db
    .from('deliveries')
    .select('address')
    .eq('customer_id', ownerId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) fail(error);
  return data?.address ?? (await getLastPickupAddress(db, ownerId));
}

// ---------------------------------------------------------------------------
// Driver and staff
// ---------------------------------------------------------------------------

export const deliveryStopSchema = z.object({
  id: z.uuid(),
  site_id: z.uuid(),
  delivery_date: z.string(),
  address: z.string(),
  notes: z.string().nullable(),
  status: z.enum(['booked', 'delivered']),
  price_cents: z.number().int(),
  driver_id: z.uuid().nullable(),
  received_by: z.string().nullable(),
  customer_name: z.string().nullable(),
  customer_phone: z.string().nullable(),
  /** An unpaid bill, in cents. */
  unpaid: z.number().int().nullable(),
  bins: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      loaded: z.boolean(),
      path: z.array(z.object({ kind: z.string(), name: z.string() })),
      things: z.array(z.string()),
    }),
  ),
});
export type DeliveryStop = z.infer<typeof deliveryStopSchema>;

/** Deliveries from one day to another, or from that day on. A driver gets only their own. */
export async function getDeliveryStops(
  db: StorageClient,
  from: string,
  to?: string,
): Promise<DeliveryStop[]> {
  const { data, error } = await db.rpc('delivery_stops', { p_from: from, p_to: to });
  if (error) fail(error);
  return z.array(deliveryStopSchema).parse(data);
}

/** Who drives it. Null: nobody yet. */
export async function assignDelivery(
  db: StorageClient,
  deliveryId: string,
  driverId: string | null,
) {
  const { error } = await db.rpc('assign_delivery', {
    p_delivery_id: deliveryId,
    // The generated type leaves out that null takes the driver off.
    p_driver_id: driverId as string,
  });
  if (error) fail(error);
}

/** Into the van: the bin's label. Gives its name back. */
export async function loadDeliveryBin(db: StorageClient, deliveryId: string, binCode: string) {
  const { data, error } = await db.rpc('load_delivery_bin', {
    p_delivery_id: deliveryId,
    p_bin_code: binCode,
  });
  if (error) fail(error);
  return z.string().parse(data);
}

/** At the door: this also puts the price on the bill. */
export async function completeDelivery(db: StorageClient, deliveryId: string, name: string) {
  const { error } = await db.rpc('complete_delivery', { p_delivery_id: deliveryId, p_name: name });
  if (error) fail(error);
}
