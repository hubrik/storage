'use server';
import { createCollectionWindow, deleteCollectionWindow, listSites } from '@storage/api';
import { wallTimeToIso } from '@storage/core';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const addSchema = z.object({
  site: z.uuid('Pick a site'),
  date: z.iso.date('Pick a day'),
  start: z.string().regex(/^\d{2}:\d{2}$/, 'Pick a start time'),
  end: z.string().regex(/^\d{2}:\d{2}$/, 'Pick an end time'),
  capacity: z.coerce.number().int().min(1, 'At least one booking').max(500),
});

export async function addWindow(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase, role } = await requireTeam();
  if (role !== 'admin') return { ok: false, message: 'Only admins set collection times.' };
  const parsed = addSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the fields.' };
  const { site: siteId, date, start, end, capacity } = parsed.data;
  const site = (await listSites(supabase)).find((s) => s.id === siteId);
  if (!site) return { ok: false, message: 'Set the site’s time zone in Locations first.' };
  // Typed on the clock at the site, wherever the person typing is.
  const startsAt = wallTimeToIso(site.timezone, date, start);
  if (new Date(startsAt) <= new Date()) return { ok: false, message: 'Pick a time in the future.' };
  try {
    await createCollectionWindow(supabase, {
      siteId,
      startsAt,
      endsAt: wallTimeToIso(site.timezone, date, end),
      capacity,
    });
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/collection');
  return { ok: true, message: 'Added.' };
}

export async function removeWindow(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase, role } = await requireTeam();
  if (role !== 'admin') return { ok: false, message: 'Only admins remove collection times.' };
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success) return { ok: false, message: 'No such time.' };
  try {
    await deleteCollectionWindow(supabase, id.data);
  } catch (e) {
    const code = e && typeof e === 'object' && 'code' in e ? e.code : undefined;
    return {
      ok: false,
      message: code === '23503' ? 'People have booked this time. It stays.' : errorMessage(e),
    };
  }
  revalidatePath('/admin/collection');
  return { ok: true, message: 'Removed.' };
}
