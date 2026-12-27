'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { setFloor } from '@storage/api';
import { CANADIAN_TIME_ZONES, parseDollars } from '@storage/core';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { numberedNames } from '@/lib/locations';
import { saveTypedSize } from '@/lib/place-size';

const kind = z.enum(['region', 'site', 'floor', 'locker', 'shelf', 'bin', 'spot']);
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

const siteDetail = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .optional();

/** A price typed in dollars, as cents. Null when it is empty. */
const dollars = (problem: string) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === '') return null;
      const cents = parseDollars(v);
      if (cents === null || cents < 0) {
        ctx.addIssue({ code: 'custom', message: problem });
        return z.NEVER;
      }
      return cents;
    })
    .optional();

const editSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1, 'Give it a name.').max(60),
  // Only a shelf's form has this.
  zone: zone.optional(),
  // Only a floor's form has this.
  floor_number: z.coerce
    .number('Give the floor a number.')
    .int('Give the floor a whole number.')
    .min(-20)
    .max(200)
    .optional(),
  // Only a site's form has these. Emptied ones are cleared.
  address: siteDetail(300),
  city: siteDetail(80),
  phone: siteDetail(40),
  email: z
    .union([z.literal(''), z.string().trim().email('Check the email address.').max(200)])
    .transform((v) => v || null)
    .optional(),
  timezone: z
    .union([z.literal(''), z.enum(CANADIAN_TIME_ZONES.map((t) => t.id))])
    .transform((v) => v || null)
    .optional(),
  pickup_weekdays: z.array(z.coerce.number().int().min(0).max(6)).optional(),
  pickup_notice_days: z.coerce
    .number('How many days ahead must a pickup be booked?')
    .int()
    .min(0)
    .max(30, 'At most 30 days ahead.')
    .optional(),
  // Only admins get these fields.
  pickup_price_cents: dollars('Type the price of a pickup, such as 20.'),
  // Empty: no deliveries from there.
  delivery_price_cents: dollars('Type the price of a delivery, such as 20.'),
  ebay_location_key: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{0,36}$/, 'An eBay location key has only letters, numbers, - and _.')
    .transform((v) => v || null)
    .optional(),
});

export async function editLocation(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = editSchema.safeParse({
    ...Object.fromEntries(form),
    // One entry per ticked day. The form also sends an empty one, so that no days can be saved.
    pickup_weekdays: form.has('pickup_weekdays')
      ? form.getAll('pickup_weekdays').filter((day) => day !== '')
      : undefined,
  });
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the fields.' };
  const { id, ...changes } = parsed.data;
  if (changes.pickup_weekdays?.length && !changes.timezone)
    return { ok: false, message: 'Pick a time zone before a pickup day.' };
  if (changes.pickup_weekdays?.length && changes.pickup_price_cents === null)
    return { ok: false, message: 'Say what a pickup costs. Type 0 when it is free.' };
  const { error } = await supabase.from('locations').update(changes).eq('id', id);
  if (error)
    return {
      ok: false,
      message: error.code === '23505' ? 'That name is already used here.' : errorMessage(error),
    };
  revalidatePath('/admin/locations');
  return { ok: true, message: 'Saved.' };
}

export async function saveLocationSize(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const result = await saveTypedSize(supabase, form);
  if (result?.ok) revalidatePath('/admin/locations', 'layout');
  return result;
}

/** Say which floor of its site a locker or floor spot is on. */
export async function chooseFloor(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireTeam();
  const parsed = z
    .object({ id: z.string().uuid(), floor: z.string().uuid() })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: 'Pick a floor.' };
  try {
    await setFloor(supabase, parsed.data.id, parsed.data.floor);
  } catch (e) {
    const taken = z.object({ code: z.literal('23505') }).safeParse(e).success;
    return { ok: false, message: taken ? 'That name is already used there.' : errorMessage(e) };
  }
  revalidatePath('/admin/locations');
  return { ok: true, message: 'Moved.' };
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
