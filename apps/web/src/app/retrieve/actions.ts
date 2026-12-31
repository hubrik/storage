'use server';
import { bookCollection } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const visitSchema = z.object({
  bookingId: z.uuid(),
  windowId: z.uuid('Pick a time.'),
  itemIds: z.array(z.uuid()).min(1, 'Pick at least one.').max(500),
  /** Whose things to show after it. */
  of: z.string().max(60).optional(),
});

/** One time to collect several things. The database decides who may. */
export async function bookAVisit(given: z.input<typeof visitSchema>): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/retrieve');
  const parsed = visitSchema.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check what you picked.' };
  const { of, ...visit } = parsed.data;
  try {
    await bookCollection(supabase, visit);
  } catch (e) {
    // A time can be full since the page was opened: show what is left.
    revalidatePath('/retrieve');
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/retrieve');
  redirect(`/retrieve?${new URLSearchParams({ ...(of ? { of } : {}), done: visit.bookingId })}`);
}
