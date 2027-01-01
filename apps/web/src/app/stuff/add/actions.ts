'use server';
import { addOwnPlace, addOwnThings, listOwnPlaces, placeNameSchema } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const AT_ONCE = 100;

const cents = z.number().int().nonnegative().optional();
const newThings = z.object({
  place: z.union([
    z.uuid('Choose where they go.'),
    // Made on the way.
    z.object({
      id: z.uuid(),
      name: placeNameSchema,
      kind: z.enum(['site', 'floor', 'locker', 'shelf', 'bin']),
      parentId: z.uuid('Choose what it is in.').nullable(),
      ownerId: z.uuid(),
      shared: z.boolean(),
    }),
  ]),
  things: z
    .array(
      z.object({
        id: z.uuid(),
        title: z.string().trim().min(1, 'Give each thing a name.').max(120),
        size: z.enum(['small', 'medium', 'large', 'oversized']),
        brand: z.string().max(60).optional(),
        model: z.string().max(80).optional(),
        estimate: cents,
        replacement: cents,
        sorted: z.object({ category: z.string(), kind: z.string().nullable() }).optional(),
        own: z.boolean(),
      }),
    )
    .min(1, 'Add something first.')
    .max(1000),
});
export type NewThings = z.input<typeof newThings>;

/** Trying again after a failure makes no place and adds no thing twice. Their photos go from the browser. */
export async function addThings(given: NewThings): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/stuff/add');
  const parsed = newThings.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check what you typed.' };
  const { place, things } = parsed.data;
  try {
    if (typeof place !== 'string') {
      const there = await listOwnPlaces(supabase, place.ownerId);
      // What is made in another place is of whoever that one is of.
      const { ownerId, shared, ...inside } = place;
      if (!there.some((p) => p.id === place.id))
        await addOwnPlace(supabase, place.parentId ? inside : { ...inside, ownerId, shared });
    }
    const id = typeof place === 'string' ? place : place.id;
    for (let i = 0; i < things.length; i += AT_ONCE)
      await addOwnThings(supabase, id, things.slice(i, i + AT_ONCE));
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  } finally {
    revalidatePath('/places', 'layout');
    revalidatePath('/stuff', 'layout');
  }
  return { ok: true };
}
