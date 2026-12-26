'use server';
import {
  moveItem,
  parseLabelCode,
  putBackItem,
  setItemCategory,
  updateItemDetails,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const detailsSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().max(120),
  description: z.string().trim().max(4000),
  size_category: z.enum(['small', 'medium', 'large', 'oversized', '']),
  category: z.string().max(60),
  kind: z.string().max(60).default(''),
  // What they were, so that saving something else does not count as choosing them.
  was_category: z.string(),
  was_kind: z.string(),
});

export async function saveItemDetails(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = detailsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Check the fields and try again.' };
  const { id, title, description, size_category, category, kind } = parsed.data;
  try {
    await updateItemDetails(supabase, id, {
      title: title || null,
      description: description || null,
      size_category: size_category || null,
    });
    if (category !== parsed.data.was_category || kind !== parsed.data.was_kind)
      await setItemCategory(supabase, id, category || null, kind || null);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath(`/admin/inventory/${id}`);
  return { ok: true, message: 'Saved.' };
}

const labelCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/, 'A label code is 8 letters and numbers.');

export async function putBack(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const parsed = z
    .object({
      id: z.string().uuid(),
      container: labelCode,
      label: z.union([z.literal(''), labelCode]),
    })
    .safeParse({
      id: form.get('id'),
      container: form.get('container'),
      label: form.get('label') ?? '',
    });
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the codes.' };
  try {
    const { supabase } = await requireTeam();
    await putBackItem(
      supabase,
      parsed.data.id,
      parsed.data.container,
      parsed.data.label || undefined,
    );
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath(`/admin/inventory/${parsed.data.id}`);
  return { ok: true, message: 'Put back. It is stored again.' };
}

const moveSchema = z.object({
  id: z.uuid(),
  to: z.uuid('Choose where it goes.'),
  label: z.string().trim().optional(),
});

export async function moveThing(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = moveSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Choose where it goes.' };
  const { id, to, label } = parsed.data;
  const code = label ? parseLabelCode(label) : null;
  if (label && !code)
    return { ok: false, message: 'Type the 8 letters and numbers under the QR code.' };
  try {
    await moveItem(supabase, id, to, code ?? undefined);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath(`/admin/inventory/${id}`);
  return { ok: true, message: 'Moved.' };
}
