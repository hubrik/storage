'use server';
import {
  bookCollection,
  bringHome,
  closeSort,
  deleteThings,
  giveThing,
  keepStored,
  labelOwn,
  moveCollection,
  parseLabelCode,
  saveThingDetails,
  sellItem,
  setItemCategory,
  setMyMainPhoto,
  sortMyThings,
  tagThings,
  thingDetailsSchema,
  whoseThing,
  withdrawItem,
} from '@storage/api';
import { THING_TAGS, type ThingTag } from '@storage/core';
import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { withOf } from '@/lib/whose';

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

export type ThingDetails = z.input<typeof thingDetailsSchema>;

/** What it is and what buyers read about it. */
export async function saveDetails(given: ThingDetails) {
  return change(thingDetailsSchema, given, 'Saved.', saveThingDetails);
}

/** Puts one tag on a thing, or takes it off. */
export async function tagThing(id: string, tag: ThingTag, on: boolean) {
  return change(
    z.object({ id: z.uuid(), tag: z.enum(THING_TAGS), on: z.boolean() }),
    { id, tag, on },
    'Saved.',
    (db, t) => tagThings(db, [t.id], { [t.on ? 'add' : 'remove']: [t.tag] }),
  );
}

/** The photo that stands for it in their list. */
export async function makeMainPhoto(id: string, photoId: string) {
  return change(
    z.object({ id: z.uuid(), photoId: z.uuid() }),
    { id, photoId },
    'This is the main photo now.',
    (db, t) => setMyMainPhoto(db, t.id, t.photoId),
  );
}

const label = z.object({
  id: z.uuid(),
  code: z
    .string()
    .max(200)
    .transform((typed, ctx) => {
      const code = parseLabelCode(typed);
      if (code) return code;
      ctx.addIssue('That is not one of our labels. The code is 8 letters and numbers.');
      return z.NEVER;
    }),
});

/** Puts a blank label on a thing at home. The one it had stops working. */
export async function labelThing(id: string, code: string) {
  const result = await change(label, { id, code }, 'The label is on it.', async (db, t) => {
    try {
      await labelOwn(db, t.code, { kind: 'item', id: t.id });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === '23505')
        throw new Error('That label is already on something else. Use another one.');
      throw e;
    }
  });
  if (result?.ok) revalidatePath('/places', 'layout');
  return result;
}

/** Off their list for good, and off a pickup. Then back to the list. */
export async function deleteThing(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/stuff');
  const parsed = z
    .object({ id: z.uuid(), of: z.string().max(100).optional() })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Something went wrong. Try again.' };
  try {
    await deleteThings(supabase, [parsed.data.id]);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/places', 'layout');
  revalidatePath('/pickups');
  revalidatePath('/stuff', 'layout');
  redirect(withOf('/stuff', parsed.data.of));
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

const gift = z.object({ id: z.uuid(), owner_id: z.uuid(), shared: z.enum(['yes', 'no']) });

/** To the team, to the person themselves or to someone on the team. */
export async function giveThingTo(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  let gone = false;
  const result = await change(gift, Object.fromEntries(form), 'Done.', async (db, g) => {
    await giveThing(db, g.id, { owner_id: g.owner_id, shared: g.shared === 'yes' });
    // Someone else's, in no place they share: they no longer see it.
    gone = (await whoseThing(db, g.id)) === null;
  });
  if (result?.ok) revalidatePath('/places', 'layout');
  if (gone) redirect('/stuff');
  return result;
}
