import { itemConditionSchema, photoBoxSchema } from '@storage/core';
import { z } from 'zod';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { aFifthLess } from './customer';
import { ActionError } from './pickups';

/** Read on the thing: filled in. Recognised only: a guess, for a person to confirm. */
const makeSchema = {
  brand: z.string().max(60).nullable().default(null),
  model: z.string().max(80).nullable().default(null),
  maybe_brand: z.string().max(60).nullable().default(null),
  maybe_model: z.string().max(80).nullable().default(null),
};

export const suggestionSchema = z.object({
  title: z.string(),
  description: z.string(),
  /** In cents; null when the photos do not show enough to price it. */
  price: z.object({ low: z.number().int(), ask: z.number().int() }).nullable(),
  /** What it would cost to buy again, new, in cents. */
  replacement: z.number().int().nullable().default(null),
  category: z.object({ slug: z.string(), name: z.string() }).nullable(),
  ...makeSchema,
  color: z.string().max(60).nullable().default(null),
  condition: itemConditionSchema.nullable(),
  /** Marks, faults and missing parts that show. */
  marks: z.string().max(500).nullable().default(null),
});
export type Suggestion = z.infer<typeof suggestionSchema>;

/** What the shop shows about a thing, suggested from the photos of one of the customer's things. */
export async function suggestDetails(db: StorageClient, itemId: string): Promise<Suggestion> {
  return suggestionSchema.parse(await invoke(db, 'suggest-details', { item_id: itemId }));
}

const pickupListSchema = z.object({
  things: z.array(
    z.object({
      title: z.string().min(1).max(120),
      ...makeSchema,
      size: z.enum(['small', 'medium', 'large', 'oversized']),
      /** What it would sell for second-hand, in cents. */
      estimate: z.number().int().nullable().default(null),
      /** What it would cost to buy again, new, in cents. */
      replacement: z.number().int().nullable().default(null),
      /** Where it belongs. Null when that is not clear from the photo: it is sorted later. */
      sorted: z
        .object({ category: z.string(), kind: z.string().nullable() })
        .nullable()
        .default(null),
      /** Clearly laid out to be taken. When false, the driver decides. */
      sure: z.boolean(),
      /** The thing on the booking that this is, or is part of. */
      booked_id: z.uuid().nullable(),
      /** Where it is in the photo that was sent, in pixels. */
      box: photoBoxSchema.nullable(),
    }),
  ),
});
export type PickupList = z.infer<typeof pickupListSchema>;

/** Every thing Claude sees in one photo taken at a pickup. Nothing is saved. */
export async function listPickupPhoto(
  db: StorageClient,
  input: {
    /** Null at the unit, where staff add things to a bin without a pickup. */
    pickupId: string | null;
    /** At the unit: whose things these are. Without it staff get no list. */
    ownerId?: string;
    /** JPEG, base64. */
    photo: string;
    width: number;
    height: number;
    /** Names already on the list, from earlier photos. */
    listed: string[];
    /** The photo is of one thing, so one comes back. */
    one?: boolean;
  },
): Promise<PickupList> {
  return pickupListSchema.parse(
    await invoke(db, 'list-pickup-photo', {
      pickup_id: input.pickupId,
      owner_id: input.ownerId,
      photo: input.photo,
      width: input.width,
      height: input.height,
      listed: input.listed,
      one: input.one ?? false,
    }),
  );
}

/** The prices to fill in: never below what we accept, and null when it is worth less than that. */
export function suggestedPrices(
  price: Suggestion['price'],
  minimum: number,
): { listPrice: number; floorPrice: number } | null {
  if (!price || price.ask < minimum) return null;
  return { listPrice: price.ask, floorPrice: Math.max(price.low, minimum) };
}

/** The prices that follow from what we think it is worth: shown until its owner sets their own. */
export const pricesFromEstimate = (estimate: number | null, minimum: number) =>
  suggestedPrices(estimate ? { low: aFifthLess(estimate), ask: estimate } : null, minimum);

/** Whether this customer has no daily limit on suggestions and lists from photos. */
export async function hasUnlimitedAi(db: StorageClient, customerId: string): Promise<boolean> {
  const { data, error } = await db
    .from('profiles')
    .select('ai_unlimited')
    .eq('id', customerId)
    .maybeSingle();
  if (error) throw new ActionError(error.message, error.code);
  return data?.ai_unlimited ?? false;
}

/** For admins: lifts the daily limit for this customer, or puts it back. */
export async function setUnlimitedAi(db: StorageClient, customerId: string, on: boolean) {
  const { error } = await db.rpc('set_ai_unlimited', { p_customer_id: customerId, p_on: on });
  if (error) throw new ActionError(error.message, error.code);
}
