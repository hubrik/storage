// Getting a thing ready for the shop: staff check it, fill in the listing, and publish it.
import { itemConditionSchema } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export const categorySchema = z.object({ slug: z.string(), name: z.string() });
export type Category = z.infer<typeof categorySchema>;

export async function listCategories(db: StorageClient): Promise<Category[]> {
  const { data, error } = await db.from('categories').select('slug, name').order('position');
  if (error) fail(error);
  return z.array(categorySchema).parse(data);
}

export const listingDraftSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  status: z.string(),
  list_price: z.number().int().nullable(),
  category: z.string().nullable(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  color: z.string().nullable(),
  condition: itemConditionSchema.nullable(),
  condition_note: z.string().nullable(),
  width_cm: z.number().nullable(),
  depth_cm: z.number().nullable(),
  height_cm: z.number().nullable(),
  listed_at: z.string().nullable(),
  updated_at: z.string(),
  location: z.object({ name: z.string(), kind: z.string() }).nullable(),
  photos: z.array(z.object({ id: z.string(), storage_path: z.string(), kind: z.string() })),
});
export type ListingDraft = z.infer<typeof listingDraftSchema>;

const DRAFT_SELECT =
  'id, title, description, status, list_price, category, brand, model, color, condition, condition_note, width_cm, depth_cm, height_cm, listed_at, updated_at, location:locations!items_location_id_fkey(name, kind), photos:item_photos(id, storage_path, kind)';

/** What owners want to sell and staff still have to check, longest waiting first. */
export async function listThingsToList(db: StorageClient): Promise<ListingDraft[]> {
  const { data, error } = await db
    .from('items')
    .select(DRAFT_SELECT)
    .eq('status', 'for_sale')
    .is('listed_at', null)
    .order('updated_at')
    .limit(200);
  if (error) fail(error);
  return z.array(listingDraftSchema).parse(data);
}

export async function getListingDraft(db: StorageClient, id: string): Promise<ListingDraft | null> {
  const { data, error } = await db.from('items').select(DRAFT_SELECT).eq('id', id).maybeSingle();
  if (error) fail(error);
  return data ? listingDraftSchema.parse(data) : null;
}

/** Photos that may be public. The owner's own and the ones at their door never are. */
export function shopPhotos<T extends { kind: string }>(photos: T[]): T[] {
  return photos.filter((p) => p.kind === 'intake' || p.kind === 'listing');
}

/** What is still missing before it can go in the shop, in words for staff. */
export function missingForShop(
  d: Pick<ListingDraft, 'title' | 'category' | 'condition' | 'photos'>,
): string[] {
  return [
    shopPhotos(d.photos).length === 0 && 'a shop photo',
    !d.title?.trim() && 'a name',
    !d.category && 'a category',
    !d.condition && 'its condition',
  ].filter((m) => m !== false);
}

const centimetres = z
  .union([z.literal(''), z.coerce.number().positive().max(9999)], {
    message: 'Measurements are centimetres, such as 60 or 20.5',
  })
  .transform((v) => (v === '' ? null : Math.round(v * 10) / 10));
const optional = (max: number) => z.string().trim().max(max);

export const listingDetailsSchema = z.object({
  title: optional(120),
  description: optional(4000),
  category: z.string().transform((v) => v || null),
  brand: optional(60),
  model: optional(80),
  color: optional(60),
  condition: z.union([z.literal('').transform(() => null), itemConditionSchema]),
  condition_note: optional(500),
  width_cm: centimetres,
  depth_cm: centimetres,
  height_cm: centimetres,
});
export type ListingDetails = z.output<typeof listingDetailsSchema>;

export async function saveListingDetails(db: StorageClient, id: string, d: ListingDetails) {
  const { error } = await db.rpc('save_listing_details', {
    p_item_id: id,
    p_title: d.title,
    p_description: d.description,
    // Null is allowed; the generated types cannot say so.
    p_category: d.category as string,
    p_brand: d.brand,
    p_condition: d.condition as z.infer<typeof itemConditionSchema>,
    p_condition_note: d.condition_note,
    p_width_cm: d.width_cm as number,
    p_depth_cm: d.depth_cm as number,
    p_height_cm: d.height_cm as number,
    p_model: d.model,
    p_color: d.color,
  });
  if (error) fail(error);
}

/** Put a checked thing in the shop, and on the other channels. */
export async function listItem(db: StorageClient, id: string) {
  const { error } = await db.rpc('list_item', { p_item_id: id });
  if (error) fail(error);
}

/** How much is waiting for staff: things to check, and questions to answer. */
export async function countShopWork(
  db: StorageClient,
): Promise<{ toList: number; questions: number }> {
  const [toList, questions] = await Promise.all([
    db
      .from('items')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'for_sale')
      .is('listed_at', null),
    db
      .from('item_questions')
      .select('id', { count: 'exact', head: true })
      .is('answered_at', null)
      .is('hidden_at', null),
  ]);
  if (toList.error) fail(toList.error);
  if (questions.error) fail(questions.error);
  return { toList: toList.count ?? 0, questions: questions.count ?? 0 };
}
