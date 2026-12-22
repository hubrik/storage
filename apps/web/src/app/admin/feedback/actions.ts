'use server';
import { handleFeedback } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

export async function markHandled(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  try {
    const { supabase } = await requireTeam();
    await handleFeedback(supabase, z.string().uuid().parse(form.get('id')));
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/feedback');
  return { ok: true, message: 'Marked handled.' };
}
