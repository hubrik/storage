'use server';
import {
  acceptAgreement,
  ActionError,
  bookPickup,
  bookPickupSchema,
  cancelPickup,
  pickupOwnThing,
  setAiChoices,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { ASK_OWNER } from '@/lib/ask-owner';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const back = (done: 'booked' | 'cancelled', of?: string) =>
  `/pickups?${new URLSearchParams({ ...(of ? { of } : {}), done })}`;

const ofSchema = z.string().max(60).optional();
const bookingSchema = bookPickupSchema.extend({
  /** The storage agreement they just ticked, when they had not accepted the one in force. */
  agreement: z.number().int().optional(),
  /** May our team use AI on photos of these. Left out when it is as they said before. */
  aiTeam: z.boolean().optional(),
  /** Whose things to show after it. */
  of: ofSchema,
});
export type Booking = z.input<typeof bookingSchema>;

export async function bookAPickup(given: Booking): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/pickups');
  const parsed = bookingSchema.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check what you picked.' };
  const { agreement, aiTeam, of, ...booking } = parsed.data;
  try {
    if (agreement != null && !booking.ownerId) await acceptAgreement(supabase, agreement);
    if (aiTeam != null && !booking.ownerId) await setAiChoices(supabase, { team: aiTeam });
    await bookPickup(supabase, booking);
  } catch (e) {
    // A card or a new agreement may be needed since the page was opened: show it.
    revalidatePath('/pickups');
    const ask = booking.ownerId && e instanceof ActionError && e.hint && ASK_OWNER[e.hint];
    return { ok: false, message: ask || errorMessage(e) };
  }
  revalidatePath('/pickups');
  redirect(back('booked', of));
}

/** Something listed at home comes off the list for a pickup. */
export async function keepAtHome(itemId: string): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/pickups');
  const id = z.uuid().safeParse(itemId);
  if (!id.success) return { ok: false, message: 'Open this page again and try once more.' };
  try {
    await pickupOwnThing(supabase, id.data, false);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  return { ok: true };
}

const cancelSchema = z.object({ id: z.uuid(), of: ofSchema });

export async function cancelThePickup(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/pickups');
  const parsed = cancelSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Open this page again and try once more.' };
  try {
    await cancelPickup(supabase, parsed.data.id);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/pickups');
  redirect(back('cancelled', parsed.data.of));
}
