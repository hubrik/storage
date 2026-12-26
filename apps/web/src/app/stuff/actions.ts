'use server';
import {
  bookCollection,
  bringHome,
  closeSort,
  getMyItem,
  itemDetailsSchema,
  keepStored,
  moveCollection,
  sellItem,
  setItemCategory,
  setMyItemKind,
  setMySaleDetails,
  sortMyThings,
  updateMyItem,
  withdrawItem,
} from '@storage/api';
import { itemConditionSchema } from '@storage/core';
import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

type Db = Awaited<ReturnType<typeof requireCustomer>>['supabase'];

/** Checks what came in, makes the change and shows the thing afresh. The database decides who may. */
async function change<T extends z.ZodType>(
  schema: T,
  given: unknown,
  message: string,
  run: (db: Db, value: z.infer<T>) => Promise<unknown>,
): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/stuff');
  const parsed = schema.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check what you typed.' };
  try {
    await run(supabase, parsed.data);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/stuff', 'layout');
  return { ok: true, message };
}

const cents = z.number().int().nonnegative();
const sale = z
  .object({ id: z.uuid(), price: cents, lowest: cents })
  .refine((s) => s.lowest <= s.price, 'Your lowest price cannot be above your price.');

/** Put up for sale, or give another price. */
export async function sellThing(given: z.input<typeof sale>, message: string) {
  return change(sale, given, message, (db, s) =>
    sellItem(db, s.id, { listPrice: s.price, floorPrice: s.lowest }),
  );
}

const thing = z.object({ id: z.uuid() });

export async function takeOffSale(id: string) {
  return change(thing, { id }, 'It is off sale and stays stored.', (db, t) =>
    withdrawItem(db, t.id),
  );
}

export async function keepThing(id: string) {
  return change(thing, { id }, 'It stays stored.', (db, t) => keepStored(db, t.id));
}

const home = z.object({
  id: z.uuid(),
  /** When they collect it. Left out: they pick a time later. */
  windowId: z.uuid().optional(),
});

/** Bring it home, or pick a time for something that is already coming home. */
export async function bringThingHome(id: string, windowId?: string) {
  return change(
    home,
    { id, windowId },
    windowId ? 'Booked. See you then.' : 'We are getting it ready for you.',
    (db, t) =>
      t.windowId
        ? bookCollection(db, { bookingId: randomUUID(), windowId: t.windowId, itemIds: [t.id] })
        : bringHome(db, t.id),
  );
}

export async function changeTime(bookingId: string, windowId: string) {
  return change(
    z.object({ bookingId: z.uuid(), windowId: z.uuid() }),
    { bookingId, windowId },
    'Your time is changed.',
    (db, b) => moveCollection(db, b.bookingId, b.windowId),
  );
}

const detailsSchema = itemDetailsSchema.extend({
  id: z.uuid(),
  category: z.string().max(60).nullable(),
  kind: z.string().max(60).nullable(),
  brand: z.string().trim().max(60),
  model: z.string().trim().max(80),
  color: z.string().trim().max(60),
  condition: itemConditionSchema.nullable(),
  conditionNote: z.string().trim().max(500),
  /** Left out where the form has no price: for sale, or in a place of their own. */
  askingPrice: cents.nullable().optional(),
  lowestPrice: cents.nullable().optional(),
});
export type ThingDetails = z.input<typeof detailsSchema>;

/** What it is and what buyers read about it. Only what changed is saved. */
export async function saveDetails(given: ThingDetails) {
  return change(detailsSchema, given, 'Saved.', async (db, d) => {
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
    if (d.title !== was.title || (d.description ?? '') !== (was.description ?? ''))
      await updateMyItem(db, d.id, d);
  });
}

const filing = z.object({
  id: z.uuid(),
  category: z.string().min(1).max(60),
  kind: z.string().max(60).nullable(),
});

/** Puts a thing the AI could not place in a category. */
export async function fileThing(id: string, category: string, kind: string | null) {
  return change(filing, { id, category, kind }, 'Saved.', (db, t) =>
    setItemCategory(db, t.id, t.category, t.kind),
  );
}

/** Asks the AI to sort everything without a category. */
export async function sortStuffWithAi(ownerId: string) {
  return change(z.uuid(), ownerId, 'Sorting now.', sortMyThings);
}

/** Keeps the last sorting, or takes it back. */
export async function closeSorting(id: string, undo: boolean) {
  return change(
    z.object({ id: z.uuid(), undo: z.boolean() }),
    { id, undo },
    undo ? 'Taken back.' : 'Kept.',
    (db, s) => closeSort(db, s.id, s.undo),
  );
}
