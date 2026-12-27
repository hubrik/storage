'use server';
import { setItemCategory } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const filing = z.object({
  id: z.uuid(),
  category: z.string().min(1).max(60),
  kind: z.string().max(60).nullable(),
});

/** Puts a thing the AI could not place in a category. */
export async function fileItem(
  id: string,
  category: string,
  kind: string | null,
): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const given = filing.safeParse({ id, category, kind });
  if (!given.success) return { ok: false, message: 'Pick a category.' };
  try {
    await setItemCategory(supabase, given.data.id, given.data.category, given.data.kind);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/inventory', 'layout');
  return { ok: true, message: 'Saved.' };
}
