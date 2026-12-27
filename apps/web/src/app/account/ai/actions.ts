'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';

/** Works at once: the database refuses what the AI still holds. */
export async function disconnectAi(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/account/ai');
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success) return { ok: false, message: 'Open this page again and try once more.' };
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId: id.data });
  if (error) return { ok: false, message: 'We could not disconnect it. Try again in a minute.' };
  revalidatePath('/account/ai');
  return { ok: true, message: 'Disconnected.' };
}
