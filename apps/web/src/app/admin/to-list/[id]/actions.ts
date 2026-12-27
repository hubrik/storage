'use server';
import { listingDetailsSchema, listItem, saveListingDetails } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

/** Save the form; with `intent=list`, put the thing in the shop too. */
export async function saveListing(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const fields = Object.fromEntries(form);
  const id = z.uuid().safeParse(fields.id);
  // No condition picked yet: a radio group sends nothing. Without a category there is no kind to pick.
  const details = listingDetailsSchema.safeParse({ condition: '', kind: '', ...fields });
  if (!id.success) return { ok: false, message: 'Something went wrong. Reload the page.' };
  if (!details.success)
    return { ok: false, message: details.error.issues[0]?.message ?? 'Check the fields.' };
  const list = fields.intent === 'list';
  let saved = false;
  try {
    await saveListingDetails(supabase, id.data, details.data);
    saved = true;
    if (list) await listItem(supabase, id.data);
  } catch (e) {
    return { ok: false, message: `${errorMessage(e)}${saved ? ' (The rest is saved.)' : ''}` };
  } finally {
    if (saved) {
      revalidatePath('/admin/to-list', 'layout');
      revalidatePath(`/admin/inventory/${id.data}`);
    }
  }
  return { ok: true, message: list ? 'It is in the shop.' : 'Saved.' };
}
