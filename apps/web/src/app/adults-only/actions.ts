'use server';
import { confirmAdult } from '@storage/api';
import { redirect } from 'next/navigation';
import type { ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { safeNext } from '@/lib/safe-next';
import { createClient } from '@/lib/supabase/server';

export async function sayAdult(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  if (form.get('adult') !== 'on')
    return { ok: false, message: 'Tick the box if you are 19 or older.' };
  try {
    await confirmAdult(await createClient());
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  redirect(safeNext(form.get('next'), '/stuff'));
}
