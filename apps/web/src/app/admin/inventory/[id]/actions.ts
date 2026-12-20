'use server';
import { updateItemDetails } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const detailsSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().max(120),
  description: z.string().trim().max(4000),
  size_category: z.enum(['small', 'medium', 'large', 'oversized', '']),
});

export async function saveItemDetails(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = detailsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Check the fields and try again.' };
  const { id, title, description, size_category } = parsed.data;
  try {
    await updateItemDetails(supabase, id, {
      title: title || null,
      description: description || null,
      size_category: size_category || null,
    });
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath(`/admin/inventory/${id}`);
  return { ok: true, message: 'Saved.' };
}
