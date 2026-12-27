'use server';
import { assignDelivery, assignPickup, cancelDelivery } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const schema = z.object({
  id: z.uuid(),
  what: z.enum(['pickup', 'delivery']),
  driver_id: z.union([z.uuid(), z.literal('')]).transform((v) => v || null),
});

export async function assignDriver(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Pick a driver.' };
  try {
    const assign = parsed.data.what === 'pickup' ? assignPickup : assignDelivery;
    await assign(supabase, parsed.data.id, parsed.data.driver_id);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/pickups');
  return { ok: true, message: parsed.data.driver_id ? 'Assigned.' : 'Unassigned.' };
}

/** Everything stays stored, nothing is charged, and the customer gets a message. */
export async function cancelADelivery(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = z.object({ id: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Open this page again and try once more.' };
  try {
    await cancelDelivery(supabase, parsed.data.id);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/pickups');
  return { ok: true, message: 'Cancelled.' };
}
