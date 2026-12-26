'use server';
import { myDetailsSchema, updateMyDetails } from '@storage/api';
import { revalidatePath } from 'next/cache';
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
