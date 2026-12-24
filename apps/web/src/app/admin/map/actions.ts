'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { mapPlanSchema, saveMap, type MapPlan } from '@storage/api';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { mapHref } from '@/lib/site-map';

/** Save where everything in a site or locker is, then show it. */
export async function savePlan(plan: MapPlan): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = mapPlanSchema.safeParse(plan);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the sizes.' };
  try {
    await saveMap(supabase, parsed.data);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/map');
  redirect(mapHref(parsed.data.roomId));
}
