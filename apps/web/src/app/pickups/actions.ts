'use server';
import {
  acceptAgreement,
  ActionError,
  bookDropOff,
  bookDropOffSchema,
  bookPickup,
  bookPickupSchema,
  cancelPickup,
  pickupOwnThing,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { ASK_OWNER } from '@/lib/ask-owner';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

type Db = Awaited<ReturnType<typeof requireCustomer>>['supabase'];

type Way = 'pickup' | 'drop-off';
const PAGE = { pickup: '/pickups', 'drop-off': '/drop-off' } as const;
const back = (way: Way, done: 'booked' | `${Way}-cancelled`, of?: string) =>
  `${PAGE[way]}?${new URLSearchParams({ ...(of ? { of } : {}), done })}`;

const ofSchema = z.string().max(60).optional();
const more = {
  /** The storage agreement they just ticked, when they had not accepted the one in force. */
  agreement: z.number().int().optional(),
  /** Whose things to show after it. */
  of: ofSchema,
};
const pickupSchema = bookPickupSchema.extend(more);
const dropOffSchema = bookDropOffSchema.extend(more);

type Extra = { agreement?: number; of?: string; ownerId?: string };

/** Checks what was picked, books it and shows it. */
async function book<T extends z.ZodType<Extra>>(
  way: Way,
  schema: T,
  given: z.input<T>,
  run: (db: Db, booking: z.output<T>) => Promise<unknown>,
): Promise<ActionResult> {
  const { supabase } = await requireCustomer(PAGE[way]);
  const parsed = schema.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check what you picked.' };
  const { agreement, of, ownerId } = parsed.data;
  try {
    if (agreement != null && !ownerId) await acceptAgreement(supabase, agreement);
    await run(supabase, parsed.data);
  } catch (e) {
    // A card or a new agreement may be needed since the page was opened: show it.
    revalidatePath(PAGE[way]);
    const ask = ownerId && e instanceof ActionError && e.hint && ASK_OWNER[e.hint];
    return { ok: false, message: ask || errorMessage(e) };
  }
  revalidatePath(PAGE[way]);
  redirect(back(way, 'booked', of));
}

export async function bookAPickup(given: z.input<typeof pickupSchema>): Promise<ActionResult> {
  return book('pickup', pickupSchema, given, bookPickup);
}

export async function bookADropOff(given: z.input<typeof dropOffSchema>): Promise<ActionResult> {
  return book('drop-off', dropOffSchema, given, bookDropOff);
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

const way = z.enum(['pickup', 'drop-off']);
/** What it is, and the page they cancelled it on. */
const cancelSchema = z.object({ id: z.uuid(), what: way, from: way, of: ofSchema });

export async function cancelThePickup(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/pickups');
  const parsed = cancelSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Open this page again and try once more.' };
  try {
    await cancelPickup(supabase, parsed.data.id);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  const { what, from, of } = parsed.data;
  revalidatePath(PAGE[from]);
  redirect(back(from, `${what}-cancelled`, of));
}
