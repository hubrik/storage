'use server';
import { assignPickup } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const schema = z.object({
  pickup_id: z.uuid(),
  driver_id: z.union([z.uuid(), z.literal('')]).transform((v) => v || null),
});

export async function assignDriver(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Pick a driver.' };
  try {
    await assignPickup(supabase, parsed.data.pickup_id, parsed.data.driver_id);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/pickups');
  return { ok: true, message: parsed.data.driver_id ? 'Assigned.' : 'Unassigned.' };
}
