'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { numberedNames } from '@/lib/locations';

const kind = z.enum(['region', 'site', 'locker', 'shelf', 'bin', 'spot']);
const zone = z.enum(['front', 'back', '']).transform((z) => z || null);

const addSchema = z.object({
  // Only a region has no parent; the database refuses anything else.
  parent_id: z.union([z.string().uuid(), z.literal('')]).transform((id) => id || null),
  kind,
  name: z.string().trim().min(1, 'Give it a name').max(60),
  zone,
  count: z.coerce.number().int().min(1).max(100).default(1),
});

/** Add one location, or a numbered run of them ("B-41" x 5 makes B-41 to B-45). */
export async function addLocation(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = addSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the fields.' };
  const { parent_id, kind, name, zone, count } = parsed.data;
  const names = count === 1 ? [name] : numberedNames(name, count);
  if (!names)
    return { ok: false, message: 'To add several, end the name with a number, like B-41.' };
  const { error } = await supabase
    .from('locations')
    .insert(names.map((n) => ({ parent_id, kind, name: n, zone })));
  if (error)
    return {
      ok: false,
      message: error.code === '23505' ? 'That name is already used here.' : errorMessage(error),
    };
  revalidatePath('/admin/locations');
  return {
    ok: true,
    message: count === 1 ? `Added ${name}.` : `Added ${names[0]} to ${names.at(-1)}.`,
  };
}

const editSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(60),
  zone,
});

export async function editLocation(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = editSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Give it a name.' };
  const { id, name, zone } = parsed.data;
  const { error } = await supabase.from('locations').update({ name, zone }).eq('id', id);
  if (error)
    return {
      ok: false,
      message: error.code === '23505' ? 'That name is already used here.' : errorMessage(error),
    };
  revalidatePath('/admin/locations');
  return { ok: true, message: 'Saved.' };
}

export async function deleteLocation(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase, role } = await requireTeam();
  if (role !== 'admin') return { ok: false, message: 'Only admins can remove locations.' };
  const id = z.string().uuid().safeParse(form.get('id'));
  if (!id.success) return { ok: false, message: 'Unknown location.' };
  const { error } = await supabase.from('locations').delete().eq('id', id.data);
  if (error) {
    return {
      ok: false,
      message:
        error.code === '23503'
          ? 'It still holds locations, items or rentals. Empty it first.'
          : errorMessage(error),
    };
  }
  revalidatePath('/admin/locations');
  return { ok: true, message: 'Removed.' };
}
