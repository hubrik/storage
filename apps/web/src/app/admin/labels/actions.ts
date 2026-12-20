'use server';
import { createLabelBatch } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

export async function createBatch(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult & { batchId?: string }> {
  const { supabase } = await requireTeam();
  const count = z.coerce.number().int().min(1).max(500).safeParse(form.get('count'));
  if (!count.success) return { ok: false, message: 'Print between 1 and 500 labels at a time.' };
  try {
    const batch = await createLabelBatch(supabase, count.data);
    revalidatePath('/admin/labels');
    return { ok: true, message: `Made ${count.data} new labels.`, batchId: batch.id };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}
