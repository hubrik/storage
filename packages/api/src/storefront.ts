import {
  itemConditionSchema,
  publicHomePlanSchema,
  publicPricesSchema,
  type PublicHomePlan,
  type PublicPrices,
  type ShopFilters,
} from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { invoke } from './billing';
import { sendingSchema } from './home-sales';
import { itemSiteSchema } from './sites';

// ---------------------------------------------------------------------------------------------
// The public shop: things for sale, never their owner or location.
// ---------------------------------------------------------------------------------------------
export const storefrontItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  price: z.number().int(),
  size_category: z.string().nullable(),
  updated_at: z.string(),
  photos: z.array(z.string()),
  /** The same photos in the same order, small, for lists. */
  small_photos: z.array(z.string()),
  pickup_city: z.string().nullish(),
  category: z.string(),
  category_name: z.string(),
  brand: z.string().nullable(),
  model: z.string().nullish(),
  color: z.string().nullish(),
  condition: itemConditionSchema,
  condition_note: z.string().nullable(),
  width_cm: z.number().nullable(),
  depth_cm: z.number().nullable(),
  height_cm: z.number().nullable(),
  listed_at: z.string(),
  /** Null: collected from us. Otherwise its owner sends it, for this much on top of the price. */
  shipping_cents: z.number().int().nullish(),
});
export type StorefrontItem = z.infer<typeof storefrontItemSchema>;

const UUID = z.string().uuid();

const choiceSchema = <T extends z.ZodType>(key: T) =>
  z.array(z.object({ key, count: z.number().int() }));

export const shopResultsSchema = z.object({
  items: z.array(storefrontItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  page_size: z.number().int(),
  /** Nothing matched exactly: these are close, by spelling or by some of the words. */
  close: z.boolean(),
  /** What each filter would show, with the others as they are. Choices that show nothing are left out. */
  categories: z.array(z.object({ slug: z.string(), name: z.string(), count: z.number().int() })),
  conditions: choiceSchema(itemConditionSchema),
  sizes: choiceSchema(z.enum(['small', 'medium', 'large', 'oversized'])),
  /** Every city the shop has things in. */
  cities: choiceSchema(z.string()),
});
export type ShopResults = z.infer<typeof shopResultsSchema>;

/** A page of things for sale that match. The database does the searching, for the website and the app. */
export async function searchShop(
  db: StorageClient,
  filters: Partial<ShopFilters> = {},
  options: { pageSize?: number } = {},
): Promise<ShopResults> {
  const { data, error } = await db.rpc('search_shop', {
    p_query: filters.q,
    p_category: filters.category,
    p_conditions: filters.conditions,
    p_sizes: filters.sizes,
    p_city: filters.city,
    p_min_price: filters.min,
    p_max_price: filters.max,
    p_sort: filters.sort,
    p_page: filters.page,
    p_page_size: options.pageSize,
  });
  if (error) throw error;
  return shopResultsSchema.parse(data);
}

/** Every thing in the shop and when it last changed, for search engines. */
export async function listShopPages(db: StorageClient) {
  const batch = 1000;
  const all: { id: string; updated_at: string }[] = [];
  for (let from = 0; ; from += batch) {
    const { data, error } = await db
      .from('storefront_items')
      .select('id, updated_at')
      .order('id')
      .range(from, from + batch - 1);
    if (error) throw error;
    all.push(...data.map((i) => ({ id: i.id, updated_at: i.updated_at ?? '' })));
    if (data.length < batch) return all;
  }
}

export async function getStorefrontItem(
  db: StorageClient,
  id: string,
): Promise<StorefrontItem | null> {
  if (!UUID.safeParse(id).success) return null;
  const { data, error } = await db.from('storefront_items').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? storefrontItemSchema.parse(data) : null;
}

/** Which of these things belong to this customer. The shop itself never says whose a thing is. */
export async function whichAreMine(
  db: StorageClient,
  userId: string,
  ids: string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await db.from('items').select('id').eq('owner_id', userId).in('id', ids);
  if (error) throw error;
  return new Set(data.map((i) => i.id));
}

export const soldItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: z.string(),
});
export type SoldItem = z.infer<typeof soldItemSchema>;

/** A thing that sold lately, for someone who opens an old link. */
export async function getSoldItem(db: StorageClient, id: string): Promise<SoldItem | null> {
  if (!UUID.safeParse(id).success) return null;
  const { data, error } = await db.from('storefront_sold').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? soldItemSchema.parse(data) : null;
}

/** Up to `count` other things in the same category, topped up with the newest of the rest. */
export async function listSimilar(
  db: StorageClient,
  to: { id: string; category: string },
  count = 4,
): Promise<StorefrontItem[]> {
  const newest = () =>
    db
      .from('storefront_items')
      .select('*')
      .neq('id', to.id)
      .order('listed_at', { ascending: false })
      .limit(count);
  const [same, rest] = await Promise.all([
    newest().eq('category', to.category),
    newest().neq('category', to.category),
  ]);
  if (same.error) throw same.error;
  if (rest.error) throw rest.error;
  return z.array(storefrontItemSchema).parse([...same.data, ...rest.data].slice(0, count));
}

export const shopContactSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  /** Null where nothing is picked up. */
  pickup_price_cents: z.number().int().nullable(),
});
export type ShopContact = z.infer<typeof shopContactSchema>;

/** How to reach each place we have. Its street address is for buyers, after they pay. */
export async function listShopContacts(db: StorageClient): Promise<ShopContact[]> {
  const { data, error } = await db.from('storefront_sites').select('*').order('city');
  if (error) throw error;
  return z.array(shopContactSchema).parse(data);
}

/** How many days a buyer has to return a thing, from Settings. */
export async function getReturnWindowDays(db: StorageClient): Promise<number> {
  const { data, error } = await db
    .from('storefront_settings')
    .select('return_window_days')
    .single();
  if (error) throw error;
  return z.number().int().min(0).parse(data.return_window_days);
}

/** What keeping things costs, from Settings, for people who are not signed in. */
export async function getPublicPrices(db: StorageClient): Promise<PublicPrices> {
  const { data, error } = await db
    .from('storefront_settings')
    .select(
      'bin_price_cents, shelf_price_cents, oversized_price_cents, intake_fee_cents, bin_intake_fee_cents, commission_rate_bps',
    )
    .single();
  if (error) throw error;
  return publicPricesSchema.parse(data);
}

/** What organizing at home costs and how much of it is free, for people who are not signed in. */
export async function getPublicHomePlan(db: StorageClient): Promise<PublicHomePlan> {
  const { data, error } = await db
    .from('storefront_settings')
    .select('home_plan_price_cents, free_rooms, free_things')
    .single();
  if (error) throw error;
  return publicHomePlanSchema.parse(data);
}

/** A listing photo's public address. */
export function listingPhotoUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl}/storage/v1/object/public/listing-photos/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** Start paying for a thing: returns Stripe's Checkout page. */
export async function startCheckout(db: StorageClient, itemId: string): Promise<string> {
  return z
    .object({ url: z.string().url() })
    .parse(await invoke(db, 'storefront-checkout', { item_id: itemId })).url;
}

// ---------------------------------------------------------------------------------------------
// A buyer's order page, by the token in their order link.
// ---------------------------------------------------------------------------------------------
const bookingSchema = z.object({
  id: z.string(),
  window_id: z.string(),
  starts_at: z.string(),
  ends_at: z.string(),
});
/** Where to collect, from the site the thing is kept at. Any part can still be missing. */
export const pickupSiteSchema = itemSiteSchema;
export type PickupSite = z.infer<typeof pickupSiteSchema>;
export const buyerOrderSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('pending') }),
  z.object({
    state: z.literal('refunded'),
    amount: z.number().int().optional(),
    title: z.string().nullable().optional(),
    why: z.enum(['already_sold', 'returned', 'cancelled']).nullish(),
    site: pickupSiteSchema.nullish(),
    /** Only for a thing that its owner sends. */
    sending: sendingSchema.nullish(),
  }),
  z.object({
    state: z.enum(['paid', 'handed_over']),
    order_id: z.string(),
    title: z.string().nullable(),
    amount: z.number().int(),
    buyer_name: z.string().nullable(),
    /** The return period starts when the buyer collects it, so there is no date before that. */
    return_window_days: z.number().int(),
    return_window_ends_at: z.string().nullable(),
    booking: bookingSchema.nullable(),
    site: pickupSiteSchema.nullish(),
    /** Only for a thing that its owner sends. */
    sending: sendingSchema.nullish(),
  }),
]);
export type BuyerOrder = z.infer<typeof buyerOrderSchema>;
export const buyerSlotSchema = z.object({
  window_id: z.string(),
  starts_at: z.string(),
  ends_at: z.string(),
  spots_left: z.number().int(),
});
export type BuyerSlot = z.infer<typeof buyerSlotSchema>;
const buyerViewSchema = z.object({ order: buyerOrderSchema, slots: z.array(buyerSlotSchema) });
export type BuyerView = z.infer<typeof buyerViewSchema>;

export async function getBuyerOrder(db: StorageClient, token: string): Promise<BuyerView | null> {
  if (!UUID.safeParse(token).success) return null;
  return buyerViewSchema.parse(await invoke(db, 'storefront-order', { token }));
}

export async function bookBuyerCollection(
  db: StorageClient,
  token: string,
  windowId: string,
): Promise<BuyerView> {
  return buyerViewSchema.parse(
    await invoke(db, 'storefront-order', { token, window_id: windowId }),
  );
}

/** About a thing that its owner sent: it arrived, or what is wrong with it. */
export async function tellAboutOrder(
  db: StorageClient,
  token: string,
  what: { arrived: true } | { problem: string },
): Promise<BuyerView> {
  return buyerViewSchema.parse(await invoke(db, 'storefront-order', { token, ...what }));
}

/** How long a seller at home has to send a thing, and a buyer to say that something is wrong. */
export async function getSendingDays(db: StorageClient) {
  const { data, error } = await db
    .from('storefront_settings')
    .select('home_ship_days, home_arrive_days')
    .single();
  if (error) throw error;
  return z
    .object({ home_ship_days: z.number().int(), home_arrive_days: z.number().int() })
    .parse(data);
}

// ---------------------------------------------------------------------------------------------
// Back office
// ---------------------------------------------------------------------------------------------
export const orderRowSchema = z.object({
  id: z.string(),
  channel: z.string(),
  status: z.enum(['paid', 'handed_over', 'refunded']),
  sale_price: z.number().int(),
  buyer_name: z.string().nullable(),
  buyer_email: z.string().nullable(),
  buyer_phone: z.string().nullable(),
  created_at: z.string(),
  return_window_ends_at: z.string().nullable(),
  refund_reason: z.string().nullable(),
  returned_at: z.string().nullable(),
  buyer_token: z.string(),
  dispute_status: z.enum(['open', 'won', 'lost']).nullable(),
  dispute_amount: z.number().int().nullable(),
  dispute_due_at: z.string().nullable(),
  stripe_refunds: z.record(z.string(), z.number().int()),
  item: z.object({ id: z.string(), title: z.string().nullable() }).nullable(),
});
export type OrderRow = z.infer<typeof orderRowSchema>;

export async function listOrders(db: StorageClient, limit = 100): Promise<OrderRow[]> {
  const { data, error } = await db
    .from('orders')
    .select(
      'id, channel, status, sale_price, buyer_name, buyer_email, buyer_phone, created_at, return_window_ends_at, refund_reason, returned_at, buyer_token, dispute_status, dispute_amount, dispute_due_at, stripe_refunds, item:items(id, title)',
    )
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return z.array(orderRowSchema).parse(data);
}

export async function cancelOrder(
  db: StorageClient,
  orderId: string,
  reason: string,
): Promise<void> {
  await invoke(db, 'cancel-order', { order_id: orderId, reason });
}
