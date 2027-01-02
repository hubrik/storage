// The details page of a thing, saved in one go: from the website, or by a customer's own AI.
import { boughtSchema, itemConditionSchema } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import {
  getMyItem,
  itemDetailsSchema,
  setMyItemKind,
  setMyReplacementCost,
  setMySaleDetails,
  updateMyItem,
} from './customer';
import { setMyInsuranceDetails } from './receipts';
import { setItemCategory } from './sorting';

const cents = z.number().int().nonnegative();

export const thingDetailsSchema = itemDetailsSchema.extend({
  id: z.uuid(),
  category: z.string().max(60).nullable(),
  kind: z.string().max(60).nullable(),
  brand: z.string().trim().max(60),
  model: z.string().trim().max(80),
  color: z.string().trim().max(60),
  condition: itemConditionSchema.nullable(),
  conditionNote: z.string().trim().max(500),
  /** Left out where the form has no price: for sale. */
  askingPrice: cents.nullable().optional(),
  lowestPrice: cents.nullable().optional(),
  /** Left out: stays as it is. */
  replacementCost: cents.nullable().optional(),
  serialNumber: z.string().trim().max(80).optional(),
  bought: boughtSchema.nullable().optional(),
});

/** Saves only what changed. */
export async function saveThingDetails(db: StorageClient, d: z.infer<typeof thingDetailsSchema>) {
  const was = await getMyItem(db, d.id);
  // Once we have checked it for the shop, only the name and notes are still theirs to change.
  if (!was.listed_at) {
    if (
      d.category !== was.category ||
      d.brand !== (was.brand ?? '') ||
      d.model !== (was.model ?? '')
    )
      await setMyItemKind(db, d.id, d);
    // After the category, because a kind belongs to one.
    if (d.kind !== was.kind || (d.kind && d.category !== was.category))
      await setItemCategory(db, d.id, d.category, d.kind);
    const askingPrice = d.askingPrice === undefined ? was.list_price : d.askingPrice;
    const lowestPrice = d.lowestPrice ?? null;
    if (
      d.condition !== was.condition ||
      d.conditionNote !== (was.condition_note ?? '') ||
      d.color !== (was.color ?? '') ||
      askingPrice !== was.list_price ||
      lowestPrice !== null
    )
      await setMySaleDetails(db, d.id, {
        condition: d.condition,
        conditionNote: d.conditionNote,
        color: d.color,
        askingPrice,
        lowestPrice,
      });
  }
  if (d.replacementCost !== undefined && d.replacementCost !== was.replacement_cost)
    await setMyReplacementCost(db, d.id, d.replacementCost);
  const noted = {
    serialNumber: was.insurance?.serial_number ?? '',
    bought: was.insurance?.bought_on ?? null,
  };
  const next = {
    serialNumber: d.serialNumber ?? noted.serialNumber,
    bought: d.bought === undefined ? noted.bought : d.bought,
  };
  if (next.serialNumber !== noted.serialNumber || next.bought !== noted.bought)
    await setMyInsuranceDetails(db, d.id, next);
  if (d.title !== was.title || (d.description ?? '') !== (was.description ?? ''))
    await updateMyItem(db, d.id, d);
}
