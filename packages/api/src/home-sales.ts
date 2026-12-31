// Things at home that their owner sells in our shop and sends to the buyer. We take the payment and keep
// a fee; the thing never comes to us. The database decides who may do what, and when the seller is paid.
import { formatCents, OFFICE_TZ, wordsToPost, type ItemCondition } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import type { MyItem } from './customer';
import { ActionError } from './pickups';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const shipToSchema = z.object({
  name: z.string().nullish(),
  line1: z.string(),
  line2: z.string().nullish(),
  city: z.string().nullish(),
  province: z.string().nullish(),
  postal_code: z.string().nullish(),
});
export type ShipTo = z.infer<typeof shipToSchema>;

/** It is in the shop. */
export const homeListingSchema = z.object({
  title: z.string(),
  description: z.string().nullable(),
  price_cents: z.number().int(),
  shipping_cents: z.number().int(),
  listed_at: z.string(),
  /** We took it out of the shop. */
  blocked_reason: z.string().nullable(),
});
export type HomeListing = z.infer<typeof homeListingSchema>;

/** It sold in the shop. A thing can have several: one that fell through, and the next. */
export const homeSaleSchema = z.object({
  order_id: z.uuid(),
  title: z.string(),
  price_cents: z.number().int(),
  shipping_cents: z.number().int(),
  fee_cents: z.number().int(),
  buyer_name: z.string().nullable(),
  /** Only for who can send it, and forgotten some time after. */
  ship_to: shipToSchema.nullable(),
  sold_at: z.string(),
  ship_by: z.string(),
  shipped_at: z.string().nullable(),
  carrier: z.string().nullable(),
  tracking: z.string().nullable(),
  settles_at: z.string().nullable(),
  problem: z.string().nullable(),
  cancelled_at: z.string().nullable(),
  cancel_reason: z.string().nullable(),
  refunded_at: z.string().nullable(),
  done_at: z.string().nullable(),
});
export type HomeSale = z.infer<typeof homeSaleSchema>;

export const HOME_LISTING_FIELDS =
  'title, description, price_cents, shipping_cents, listed_at, blocked_reason';
export const HOME_SALE_FIELDS =
  'order_id, title, price_cents, shipping_cents, fee_cents, buyer_name, ship_to, sold_at, ship_by, shipped_at, carrier, tracking, settles_at, problem, cancelled_at, cancel_reason, refunded_at, done_at';

export type HomeSaleState = 'to_send' | 'sent' | 'problem' | 'done' | 'cancelled';

export function homeSaleState(
  s: Pick<HomeSale, 'cancelled_at' | 'refunded_at' | 'done_at' | 'shipped_at' | 'problem'>,
): HomeSaleState {
  if (s.cancelled_at || s.refunded_at) return 'cancelled';
  if (s.done_at) return 'done';
  if (s.problem) return 'problem';
  return s.shipped_at ? 'sent' : 'to_send';
}

/** Whether it still has to leave, also when the buyer wrote before it did. */
const waitsToGo = (s: HomeSale) => !s.shipped_at && !s.cancelled_at && !s.refunded_at && !s.done_at;

/** The last time it sold in the shop. */
export const homeSaleOf = (item: Pick<MyItem, 'home_sales'>): HomeSale | undefined =>
  [...item.home_sales].sort((a, b) => b.sold_at.localeCompare(a.sold_at))[0];

/** Sold in the shop, and still to be sent. */
export const homeSaleToSend = (item: Pick<MyItem, 'home_sales'>): HomeSale | undefined =>
  item.home_sales.find(waitsToGo);

/** "January 5" */
export const homeDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', {
    timeZone: OFFICE_TZ,
    month: 'long',
    day: 'numeric',
  });

/** What the seller gets: the price less our fee, and all of the shipping. */
export const homeSellerGets = (price: number, shipping: number, feeBps: number) =>
  price - Math.round((price * feeBps) / 10000) + shipping;

export const shippingText = (cents: number) =>
  cents === 0 ? 'free shipping' : `${formatCents(cents)} shipping`;

/** The lines of an address, as on a parcel. */
export const addressLines = (to: ShipTo): string[] =>
  [
    to.name,
    to.line1,
    to.line2,
    [to.city, to.province, to.postal_code].filter(Boolean).join(' '),
    'Canada',
  ].flatMap((l) => (l ? [l] : []));

/** The state of a sale for its seller: a heading, and what is next. */
export function homeSaleWords(s: HomeSale): { title: string; next: string } {
  const gets = formatCents(s.price_cents + s.shipping_cents - s.fee_cents);
  switch (homeSaleState(s)) {
    case 'to_send':
      return {
        title: 'Sold. Send it to the buyer',
        next: `Send it by ${homeDay(s.ship_by)}, or the buyer gets their money back. You get ${gets} once it has arrived.`,
      };
    case 'sent':
      return {
        title: 'On its way to the buyer',
        next: `You get ${gets} when the buyer says it has arrived, or on ${s.settles_at ? homeDay(s.settles_at) : 'its day'} if they say nothing.`,
      };
    case 'problem':
      return {
        title: 'The buyer says something is wrong',
        next: s.shipped_at
          ? 'If they are right, give them their money back. If not, write to us and we look at it.'
          : `You can still send it by ${homeDay(s.ship_by)}, or give them their money back.`,
      };
    case 'done':
      return {
        title: 'It has arrived',
        next: `${gets} is yours. See it under Money, and have it paid to your bank there.`,
      };
    case 'cancelled':
      return {
        title: 'That sale was cancelled',
        next: `${s.cancel_reason ?? 'The buyer got their money back.'} ${s.refunded_at ? 'The buyer has their money back.' : 'The buyer is getting their money back.'}`,
      };
  }
}

/** What the form starts with: what is in the shop now, or else what we know about the thing. */
export function startHomeListing(item: MyItem) {
  if (item.home_listing) {
    const { title, description, price_cents, shipping_cents } = item.home_listing;
    return { title, description: description ?? '', price: price_cents, shipping: shipping_cents };
  }
  // The shop shows the brand, colour and condition by itself.
  const words = wordsToPost(
    { ...item, color: null, condition: null, condition_note: null },
    { title_max: 120, description_max: 4000, has_title: true },
  );
  return {
    title: words.title ?? '',
    description: item.description?.trim() ?? '',
    price: item.list_price ?? (item.estimated_value || null),
    shipping: null,
  };
}

const rulesSchema = z.object({
  home_sales_open: z.boolean(),
  home_sale_fee_bps: z.number().int(),
  home_minimum_price_cents: z.number().int(),
  home_ship_days: z.number().int(),
  home_arrive_days: z.number().int(),
});
export type HomeSaleRules = {
  open: boolean;
  feeBps: number;
  minPrice: number;
  shipDays: number;
  arriveDays: number;
};
export async function getHomeSaleRules(db: StorageClient): Promise<HomeSaleRules> {
  const { data, error } = await db
    .from('settings')
    .select(
      'home_sales_open, home_sale_fee_bps, home_minimum_price_cents, home_ship_days, home_arrive_days',
    )
    .single();
  check(error);
  const r = rulesSchema.parse(data);
  return {
    open: r.home_sales_open,
    feeBps: r.home_sale_fee_bps,
    minPrice: r.home_minimum_price_cents,
    shipDays: r.home_ship_days,
    arriveDays: r.home_arrive_days,
  };
}

export type HomeListingInput = {
  title: string;
  description: string;
  category: string;
  condition: ItemCondition;
  price: number;
  shipping: number;
};

/** Into the shop, or changed there. */
export async function listOwnThing(db: StorageClient, itemId: string, given: HomeListingInput) {
  const { error } = await db.rpc('list_own_thing', {
    p_item_id: itemId,
    p_title: given.title,
    p_description: given.description,
    p_category: given.category,
    p_condition: given.condition,
    p_price: given.price,
    p_shipping: given.shipping,
  });
  check(error);
}

export async function unlistOwnThing(db: StorageClient, itemId: string) {
  const { error } = await db.rpc('unlist_own_thing', { p_item_id: itemId });
  check(error);
}

/** It is on its way. Again to correct the tracking number. */
export async function sendOwnThing(
  db: StorageClient,
  orderId: string,
  by: { carrier: string; tracking: string },
) {
  const { error } = await db.rpc('send_own_thing', {
    p_order_id: orderId,
    p_carrier: by.carrier,
    p_tracking: by.tracking,
  });
  check(error);
}

/** The buyer gets everything back. */
export async function cancelOwnThingSale(db: StorageClient, orderId: string, reason: string) {
  const { error } = await db.rpc('cancel_own_thing_sale', {
    p_order_id: orderId,
    p_reason: reason,
  });
  check(error);
}

// ---------------------------------------------------------------------------------------------
// The buyer's order page
// ---------------------------------------------------------------------------------------------
export const sendingSchema = z.object({
  ship_by: z.string(),
  shipped_at: z.string().nullable(),
  carrier: z.string().nullable(),
  tracking: z.string().nullable(),
  settles_at: z.string().nullable(),
  problem: z.string().nullable(),
  ship_to: shipToSchema.nullable(),
  reason: z.string().nullable(),
});
export type Sending = z.infer<typeof sendingSchema>;

// ---------------------------------------------------------------------------------------------
// Back office, for admins
// ---------------------------------------------------------------------------------------------
const adminSaleSchema = homeSaleSchema.extend({
  owner_id: z.uuid(),
  refund_error: z.string().nullable(),
});
export type AdminHomeSale = z.infer<typeof adminSaleSchema>;

/** The orders that their seller sends, by order. Empty for staff, who do not see them. */
export async function homeSalesFor(
  db: StorageClient,
  orderIds: string[],
): Promise<Map<string, AdminHomeSale>> {
  if (orderIds.length === 0) return new Map();
  const { data, error } = await db
    .from('home_sales')
    .select(`${HOME_SALE_FIELDS}, owner_id, refund_error` as '*')
    .in('order_id', orderIds);
  check(error);
  return new Map(
    z
      .array(adminSaleSchema)
      .parse(data)
      .map((s) => [s.order_id, s]),
  );
}

/** The seller is right: they are paid. */
export async function settleHomeSale(db: StorageClient, orderId: string) {
  const { error } = await db.rpc('settle_home_sale', { p_order_id: orderId });
  check(error);
}

const toCheckSchema = z.object({
  item_id: z.uuid(),
  title: z.string(),
  price_cents: z.number().int(),
  shipping_cents: z.number().int(),
  listed_at: z.string(),
  seller_id: z.uuid(),
  seller: z.string().nullable(),
  blocked_at: z.string().nullable(),
  blocked_reason: z.string().nullable(),
});
export type HomeListingToCheck = z.infer<typeof toCheckSchema>;

export async function homeListingsToCheck(db: StorageClient): Promise<HomeListingToCheck[]> {
  const { data, error } = await db.rpc('home_listings_to_check');
  check(error);
  return z.array(toCheckSchema).parse(data);
}

/** Out of the shop, with a reason its seller reads. Without one, it may go back. */
export async function blockHomeListing(db: StorageClient, itemId: string, reason: string | null) {
  const { error } = await db.rpc('block_home_listing', {
    p_item_id: itemId,
    p_reason: reason ?? undefined,
  });
  check(error);
}
