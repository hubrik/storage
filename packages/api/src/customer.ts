import {
  itemConditionSchema,
  itemStatusSchema,
  THING_TAGS,
  type ItemCondition,
  type SameWord,
  type ThingTag,
} from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import {
  HOME_LISTING_FIELDS,
  HOME_SALE_FIELDS,
  homeListingSchema,
  homeSaleSchema,
} from './home-sales';
import { PHOTO_BUCKET } from './intake';
import { everyRow } from './rows';
import { sortGuessesSchema } from './sorting';

const siteSchema = z.object({ name: z.string() }).nullable();

/** One of the customer's things, with where it is and its photos. */
export const myItemSchema = z.object({
  id: z.uuid(),
  owner_id: z.uuid(),
  /** Belongs to the team of its owner. */
  shared: z.boolean(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  status: itemStatusSchema,
  size_category: z.enum(['small', 'medium', 'large', 'oversized']).nullable(),
  floor_price: z.number().int().nullable(),
  list_price: z.number().int().nullable(),
  /** What it would sell for second-hand, in cents, as Claude estimates it. */
  estimated_value: z.number().int().nullable(),
  /** What it would cost to buy again, new, in cents: from its photo, or typed by its owner. */
  replacement_cost: z.number().int().nullable(),
  /** When staff put it in the shop. For sale without this: they still have to check it. */
  listed_at: z.string().nullable(),
  created_at: z.string(),
  category: z.string().nullable(),
  /** What sort of thing it is within its category. */
  kind: z.string().nullable(),
  /** The sorting by the AI that gave it its category. */
  sorted_in: z.uuid().nullable(),
  /** Set when the AI could not tell: the best guesses, at most two. */
  sort_guesses: sortGuessesSchema.nullable(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  condition: itemConditionSchema.nullable(),
  condition_note: z.string().nullable(),
  color: z.string().nullable(),
  /** What its owner means to do with it. */
  tags: z.array(z.enum(THING_TAGS)),
  label_id: z.uuid().nullable(),
  /** In a place of their own, not with us. */
  in_own_place: z.boolean(),
  /** At home, and on the list for the next pickup since then. */
  to_storage_at: z.string().nullable(),
  /** Booked or on its way to us: the place of their own it leaves. */
  home_location_id: z.uuid().nullable(),
  location: z
    .object({
      id: z.uuid(),
      name: z.string(),
      kind: z.string(),
      /** Whose place it is, when it is at home. */
      owner_id: z.uuid().nullable(),
    })
    .nullable(),
  /** Where they posted it for sale themselves. */
  posts: z.array(
    z.object({
      id: z.uuid(),
      marketplace: z.string(),
      site_name: z.string().nullable(),
      posted_at: z.string(),
      site: siteSchema,
    }),
  ),
  /** They sold it themselves, from home: not our sale. */
  own_sale: z
    .object({
      marketplace: z.string().nullable(),
      price_cents: z.number().int().nullable(),
      site_name: z.string().nullable(),
      sold_at: z.string(),
      site: siteSchema,
    })
    .nullable(),
  /** At home and in our shop: they send it to the buyer themselves. */
  home_listing: homeListingSchema.nullable(),
  /** Each time it sold there. Left out for who can only look. */
  home_sales: z.array(homeSaleSchema),
  photos: z.array(
    z.object({
      id: z.uuid(),
      storage_path: z.string(),
      /** The small copy, once the photo job has made it. */
      thumb_path: z.string().nullable(),
      kind: z.string(),
      /** The one its owner picked for their list. */
      is_main: z.boolean(),
      created_at: z.string(),
    }),
  ),
  /** For an insurer. Null when nothing is noted. */
  insurance: z
    .object({
      serial_number: z.string().nullable(),
      /** As precise as they know: see `boughtText`. */
      bought_on: z.string().nullable(),
    })
    .nullable(),
  receipts: z.array(z.object({ id: z.uuid(), storage_path: z.string(), created_at: z.string() })),
  /** The deliveries of its bin to their door, the cancelled ones too. */
  deliveries: z
    .array(
      z.object({
        delivery: z
          .object({ id: z.uuid(), status: z.string(), delivery_date: z.string() })
          .nullable(),
      }),
    )
    .optional(),
});
export type MyItem = z.infer<typeof myItemSchema>;

const ITEM_SELECT =
  `id, owner_id, shared, title, description, status, size_category, floor_price, list_price, estimated_value, replacement_cost, listed_at, created_at, category, kind, sorted_in, sort_guesses, brand, model, condition, condition_note, color, tags, label_id, in_own_place, to_storage_at, home_location_id, location:locations(id, name, kind, owner_id), posts:own_posts(id, marketplace, site_name, posted_at, site:marketplaces(name)), own_sale:own_sales(marketplace, price_cents, site_name, sold_at, site:marketplaces(name)), home_listing:home_listings(${HOME_LISTING_FIELDS}), home_sales(${HOME_SALE_FIELDS}), photos:item_photos(id, storage_path, thumb_path, kind, is_main, created_at), insurance:item_insurance(serial_number, bought_on), receipts:item_receipts(id, storage_path, created_at), deliveries:delivery_items(delivery:deliveries(id, status, delivery_date))` as const;

/**
 * One customer's things: the signed-in one's, or those of someone whose team they are on. RLS decides.
 * `shared` limits it to what belongs to the team, or to what does not.
 */
export async function listMyItems(
  db: StorageClient,
  ownerId: string,
  shared?: boolean,
): Promise<MyItem[]> {
  const rows = await everyRow((from, to) => {
    const theirs = db.from('items').select(ITEM_SELECT).eq('owner_id', ownerId);
    return (shared === undefined ? theirs : theirs.eq('shared', shared))
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to);
  });
  return z.array(myItemSchema).parse(rows).map(sortPhotos);
}

/**
 * Everything in the places of one customer, whoever it belongs to. `shared` limits it to the places the
 * team shares, or to those it does not.
 */
export async function listItemsAtHome(
  db: StorageClient,
  holderId: string,
  shared?: boolean,
): Promise<MyItem[]> {
  const rows = await everyRow((from, to) => {
    const there = db
      .from('items')
      .select(ITEM_SELECT.replace('locations(', 'locations!inner(') as typeof ITEM_SELECT)
      .eq('in_own_place', true)
      .eq('location.owner_id', holderId);
    return (shared === undefined ? there : there.eq('location.shared', shared))
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to);
  });
  return z.array(myItemSchema).parse(rows).map(sortPhotos);
}

export async function getMyItem(db: StorageClient, id: string): Promise<MyItem> {
  const { data, error } = await db.from('items').select(ITEM_SELECT).eq('id', id).single();
  if (error) throw error;
  return sortPhotos(myItemSchema.parse(data));
}

function sortPhotos(item: MyItem): MyItem {
  return {
    ...item,
    posts: [...item.posts].sort((a, b) => a.posted_at.localeCompare(b.posted_at)),
    photos: [...item.photos].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    receipts: [...item.receipts].sort((a, b) => a.created_at.localeCompare(b.created_at)),
  };
}

/** Short-lived links to show photos. Paths the customer may not read are skipped. */
export async function photoUrls(
  db: StorageClient,
  paths: string[],
  expiresIn = 3600,
): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await db.storage.from(PHOTO_BUCKET).createSignedUrls(paths, expiresIn);
  if (error) throw error;
  const out: Record<string, string> = {};
  for (const row of data) if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
  return out;
}

export const itemDetailsSchema = z.object({
  title: z.string().trim().min(1, 'Give it a name').max(120),
  description: z.string().trim().max(2000).optional(),
});

export async function updateMyItem(
  db: StorageClient,
  id: string,
  input: z.input<typeof itemDetailsSchema>,
) {
  const parsed = itemDetailsSchema.parse(input);
  const { error } = await db.rpc('update_my_item', {
    p_item_id: id,
    p_title: parsed.title,
    p_description: parsed.description ?? '',
  });
  if (error) throw new Error(error.message);
}

/** What kind of thing it is and who made it, as its owner sees it: an empty one is emptied. */
export async function setMyItemKind(
  db: StorageClient,
  id: string,
  kind: { category: string | null; brand: string; model: string },
) {
  const { error } = await db.rpc('set_my_item_kind', {
    p_item_id: id,
    p_category: kind.category ?? '',
    p_brand: kind.brand,
    p_model: kind.model,
  });
  if (error) throw new Error(error.message);
}

export type SaleDetails = {
  condition: ItemCondition | null;
  conditionNote: string;
  color: string;
  /** In cents. Not saved for a thing that is already for sale: sellItem changes that price. */
  askingPrice: number | null;
  /** Null leaves it as it is, and 0 empties it. */
  lowestPrice: number | null;
};

/** What buyers ask about, as its owner sees it: an empty one is emptied. Staff check it later. */
export async function setMySaleDetails(db: StorageClient, id: string, d: SaleDetails) {
  const { error } = await db.rpc('set_my_sale_details', {
    p_item_id: id,
    // Null is allowed; the generated types cannot say so.
    p_condition: d.condition as ItemCondition,
    p_condition_note: d.conditionNote,
    p_color: d.color,
    p_asking_price: d.askingPrice as number,
    p_lowest_price: d.lowestPrice ?? undefined,
  });
  if (error) throw new Error(error.message);
}

/** Puts tags on one or more things, and takes others off. All of them or none. */
export async function tagThings(
  db: StorageClient,
  ids: string[],
  { add = [], remove = [] }: { add?: ThingTag[]; remove?: ThingTag[] },
) {
  const { error } = await db.rpc('tag_things', { p_ids: ids, p_add: add, p_remove: remove });
  if (error) throw new Error(error.message);
}

/** What it would cost to buy again, in cents. Null empties it. */
export async function setMyReplacementCost(db: StorageClient, id: string, cents: number | null) {
  const { error } = await db.rpc('set_my_replacement_cost', {
    p_item_id: id,
    // Null is allowed; the generated types cannot say so.
    p_cents: cents as number,
  });
  if (error) throw new Error(error.message);
}

/** The photo that stands for it in its owner's list. */
export async function setMyMainPhoto(db: StorageClient, id: string, photoId: string) {
  const { error } = await db.rpc('set_my_main_photo', { p_item_id: id, p_photo_id: photoId });
  if (error) throw new Error(error.message);
}

/** Words that mean the same, for searching your own things. */
export async function listSameWords(db: StorageClient): Promise<SameWord[]> {
  const { data, error } = await db.rpc('same_words');
  if (error) throw error;
  return data;
}

/** The lowest price to start from, in whole dollars. */
export const aFifthLess = (cents: number) => Math.round((cents * 0.8) / 100) * 100;

/** What selling starts from: their own prices, or else the estimate and a fifth less, or $50. */
export function startingPrices(
  item: Pick<MyItem, 'list_price' | 'floor_price' | 'estimated_value'>,
): { price: number; floor: number } {
  const guess = item.list_price ? null : item.estimated_value;
  return {
    price: item.list_price || guess || 5000,
    floor: item.floor_price || (guess ? aFifthLess(guess) : 4000),
  };
}

export const sellSchema = z
  .object({ listPrice: z.number().int().min(100), floorPrice: z.number().int().min(100) })
  .refine((v) => v.listPrice >= v.floorPrice, {
    message: 'The asking price cannot be below your lowest price',
  });

export async function sellItem(db: StorageClient, id: string, prices: z.input<typeof sellSchema>) {
  const p = sellSchema.parse(prices);
  const { error } = await db.rpc('sell_item', {
    p_item_id: id,
    p_list_price: p.listPrice,
    p_floor_price: p.floorPrice,
  });
  if (error) throw new Error(error.message);
}

export async function withdrawItem(db: StorageClient, id: string) {
  const { error } = await db.rpc('withdraw_item', { p_item_id: id });
  if (error) throw new Error(error.message);
}

export async function bringHome(db: StorageClient, id: string) {
  const { error } = await db.rpc('bring_home', { p_item_id: id });
  if (error) throw new Error(error.message);
}

/** Add a photo the customer took. The caller supplies the bytes and a new id. */
export async function addMyPhoto(
  db: StorageClient,
  itemId: string,
  photoId: string,
  bytes: ArrayBuffer,
) {
  const path = `${itemId}/${photoId}.jpg`;
  const upload = await db.storage
    .from(PHOTO_BUCKET)
    .upload(path, bytes, { contentType: 'image/jpeg' });
  if (upload.error) throw new Error(upload.error.message);
  const { error } = await db
    .from('item_photos')
    .insert({ id: photoId, item_id: itemId, storage_path: path, kind: 'customer_pre' });
  if (error) throw new Error(error.message);
}

export const billSchema = z.object({
  month_start: z.string(),
  month_end: z.string(),
  bins: z.number().int(),
  oversized_spots: z.number().int(),
  /** Things that stand straight on a shelf, each paid for on its own. */
  shelf_things: z.number().int(),
  bin_price: z.number().int(),
  oversized_price: z.number().int(),
  shelf_price: z.number().int(),
  intake_fee: z.number().int(),
  commission_rate_bps: z.number().int(),
  storage: z.number().int(),
  intake: z.number().int(),
  charges: z.number().int(),
  sales: z.number().int(),
  commission: z.number().int(),
  credit: z.number().int(),
  due: z.number().int(),
  left_over: z.number().int(),
});
export type BillPreview = z.infer<typeof billSchema>;

export async function getMyBill(db: StorageClient): Promise<BillPreview> {
  const { data, error } = await db.rpc('bill_preview', {});
  if (error) throw error;
  return billSchema.parse(data);
}

/** What the customer has to know from Settings to sell something. */
export async function getSaleRules(db: StorageClient) {
  const { data, error } = await db
    .from('settings')
    .select('commission_rate_bps, minimum_price_cents, photo_suggestions')
    .single();
  if (error) throw error;
  return {
    commissionBps: data.commission_rate_bps,
    minPrice: data.minimum_price_cents,
    canSuggest: data.photo_suggestions,
  };
}

/** What the customer keeps from a sale at this price, given the selling fee. */
export function sellerShare(priceCents: number, commissionBps: number): number {
  return priceCents - Math.round((priceCents * commissionBps) / 10_000);
}

export async function registerPushToken(
  db: StorageClient,
  token: string,
  platform: 'ios' | 'android' | 'web',
) {
  const { error } = await db.rpc('register_push_token', { p_token: token, p_platform: platform });
  if (error) throw error;
}
