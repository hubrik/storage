import 'server-only';
import type { StorageClient } from '@storage/api';
import { revalidatePath } from 'next/cache';
import type { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireAdmin } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

/** One change by an admin, with the fields checked first. */
export async function change<T extends z.ZodType>(
  schema: T,
  given: unknown,
  run: (db: StorageClient, value: z.infer<T>) => Promise<void>,
  message: string,
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = schema.safeParse(given);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the fields.' };
  try {
    await run(supabase, parsed.data);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin', 'layout');
  return { ok: true, message };
}
