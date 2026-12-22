import { itemConditionSchema } from '@storage/core';
import { z } from 'zod';
import { invoke } from './billing';
import type { StorageClient } from './client';

export const suggestionSchema = z.object({
  title: z.string(),
  description: z.string(),
  /** In cents; null when the photos do not show enough to price it. */
  price: z.object({ low: z.number().int(), ask: z.number().int() }).nullable(),
  category: z.object({ slug: z.string(), name: z.string() }).nullable(),
  brand: z.string().nullable(),
  condition: itemConditionSchema.nullable(),
});
export type Suggestion = z.infer<typeof suggestionSchema>;

/** A name, notes, price, category, brand and condition suggested from the photos of one of the customer's things. */
export async function suggestDetails(db: StorageClient, itemId: string): Promise<Suggestion> {
  return suggestionSchema.parse(await invoke(db, 'suggest-details', { item_id: itemId }));
}

/** The prices to fill in: never below what we accept, and null when it is worth less than that. */
export function suggestedPrices(
  price: Suggestion['price'],
  minimum: number,
): { listPrice: number; floorPrice: number } | null {
  if (!price || price.ask < minimum) return null;
  return { listPrice: price.ask, floorPrice: Math.max(price.low, minimum) };
}
