'use server';
import {
  acceptAgreement,
  ActionError,
  bookDelivery,
  bookDeliverySchema,
  cancelDelivery,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { ASK_OWNER } from '@/lib/ask-owner';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const back = (done: 'booked' | 'cancelled', of?: string) =>
  `/deliveries?${new URLSearchParams({ ...(of ? { of } : {}), done })}`;

const ofSchema = z.string().max(60).optional();
const bookingSchema = bookDeliverySchema.extend({
  /** The storage agreement they just ticked, when they had not accepted the one in force. */
  agreement: z.number().int().optional(),
  /** Whose things to show after it. */
  of: ofSchema,
});
export type DeliveryBooking = z.input<typeof bookingSchema>;

export async function bookADelivery(given: DeliveryBooking): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/deliveries');
  const parsed = bookingSchema.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check what you picked.' };
  const { agreement, of, ...booking } = parsed.data;
  try {
    if (agreement != null && !booking.ownerId) await acceptAgreement(supabase, agreement);
    await bookDelivery(supabase, booking);
  } catch (e) {
    // A card or a new agreement may be needed since the page was opened: show it.
    revalidatePath('/deliveries');
    const ask = booking.ownerId && e instanceof ActionError && e.hint && ASK_OWNER[e.hint];
    return { ok: false, message: ask || errorMessage(e) };
  }
  revalidatePath('/deliveries');
  redirect(back('booked', of));
}

const cancelSchema = z.object({ id: z.uuid(), of: ofSchema });

export async function cancelTheDelivery(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/deliveries');
  const parsed = cancelSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Open this page again and try once more.' };
  try {
    await cancelDelivery(supabase, parsed.data.id);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/deliveries');
  redirect(back('cancelled', parsed.data.of));
}
