'use server';
import { myDetailsSchema, setAiChoices, updateMyDetails, type AiChoices } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireSignedIn } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

export async function saveMyDetails(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase, profile } = await requireSignedIn('/account');
  const details = {
    full_name: String(form.get('full_name') ?? ''),
    phone: String(form.get('phone') ?? ''),
  };
  const checked = myDetailsSchema.safeParse(details);
  if (!checked.success) return { ok: false, message: checked.error.issues[0]!.message };
  try {
    await updateMyDetails(supabase, profile.id, details);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  // The name is in the menu of every page.
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Saved' };
}

const choicesSchema = z.object({
  suggest: z.boolean().optional(),
  auto: z.boolean().optional(),
  team: z.boolean().optional(),
});

/** What of their things may go to an AI service. */
export async function answerAi(choices: AiChoices): Promise<ActionResult> {
  const { supabase } = await requireSignedIn('/account');
  try {
    await setAiChoices(supabase, choicesSchema.parse(choices));
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  // The question is on several pages.
  revalidatePath('/', 'layout');
  return { ok: true };
}
