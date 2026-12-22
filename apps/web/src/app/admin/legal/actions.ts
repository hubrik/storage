'use server';
import { publishLegalDocument, publishLegalSchema } from '@storage/api';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

export async function publishLegal(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = publishLegalSchema.safeParse({
    kind: form.get('kind'),
    title: form.get('title'),
    body: form.get('body'),
    draft: form.get('checked') !== 'on',
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  try {
    const version = await publishLegalDocument(supabase, parsed.data);
    revalidatePath('/admin/legal');
    return { ok: true, message: `Version ${version} is published.` };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}
