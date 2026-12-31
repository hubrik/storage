'use server';
import {
  approveHost,
  hostCheckSchema,
  pauseHost,
  recordHostCheck,
  refuseHost,
  type StorageClient,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireAdmin } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

async function change<T extends z.ZodType>(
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

const host = z.object({ id: z.uuid() });
const reason = z.string().trim().min(3, 'Say why. The host reads it.').max(2000);

export async function saveCheck(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    hostCheckSchema,
    {
      ...Object.fromEntries(form),
      passed: form.get('passed') === 'yes',
      expires_on: form.get('expires_on') || null,
    },
    (db, c) => recordHostCheck(db, c).then(() => undefined),
    'Saved.',
  );
}

export async function approve(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    host.extend({ note: z.string().trim().max(2000) }),
    Object.fromEntries(form),
    (db, h) => approveHost(db, h.id, h.note),
    'Approved. They get an email.',
  );
}

export async function refuse(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    host.extend({ reason }),
    Object.fromEntries(form),
    (db, h) => refuseHost(db, h.id, h.reason),
    'Refused. They get an email with the reason.',
  );
}

export async function pauseIt(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    host.extend({ reason }),
    Object.fromEntries(form),
    (db, h) => pauseHost(db, h.id, true, h.reason),
    'Paused. They get an email with the reason.',
  );
}

export async function resumeIt(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    host,
    Object.fromEntries(form),
    (db, h) => pauseHost(db, h.id, false),
    'The pause is over. They get an email.',
  );
}
