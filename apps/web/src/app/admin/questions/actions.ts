'use server';
import { answerQuestion, hideQuestion } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const schema = z.object({
  id: z.uuid(),
  question: z.string().trim().min(3).max(500),
  answer: z.string().trim().min(1, 'Write an answer first').max(1000),
});

export async function answer(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  try {
    await answerQuestion(supabase, parsed.data.id, parsed.data);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/questions');
  return { ok: true, message: 'Published.' };
}

export async function remove(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success) return { ok: false, message: 'Something went wrong. Reload the page.' };
  try {
    await hideQuestion(supabase, id.data);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/questions');
  return { ok: true, message: 'Removed.' };
}
