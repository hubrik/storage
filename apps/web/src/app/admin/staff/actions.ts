'use server';
import {
  addStaff,
  deleteShift,
  myDetailsSchema,
  newStaffSchema,
  recordPay,
  removeStaff,
  resetSecondStep,
  saveShift,
  setPayRate,
  setStaffJob,
  setStaffSites,
  staffDetailsSchema,
  undoPay,
  updateMyDetails,
  updateStaffDetails,
} from '@storage/api';
import { addDays, OFFICE_TZ, parseDollars, teamRoleSchema, wallTimeToIso } from '@storage/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireAdmin } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const siteId = z.union([z.uuid(), z.literal('')]).transform((id) => id || null);
const person = z.object({ profile_id: z.uuid() });
/** An empty amount is none. */
const dollars = z.string().transform((v, ctx) => {
  const cents = v.trim() ? parseDollars(v) : 0;
  if (cents === null) {
    ctx.addIssue({ code: 'custom', message: 'Type amounts like 22 or 22.50.' });
    return z.NEVER;
  }
  return cents;
});

const refused = (error: z.ZodError): ActionResult => ({
  ok: false,
  message: error.issues[0]?.message ?? 'Check the fields.',
});

/** Runs a change, shows the staff pages afresh and says what happened. */
async function change(run: () => Promise<void>, message: string): Promise<ActionResult> {
  try {
    await run();
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  // The layout too: it shows the signed-in admin's own name.
  revalidatePath('/admin', 'layout');
  return { ok: true, message };
}

export async function add(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = newStaffSchema.extend({ site_id: siteId }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  let added;
  try {
    added = await addStaff(supabase, { ...parsed.data, phone: parsed.data.phone ?? '' });
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/staff');
  redirect(`/admin/staff/${added.id}?added=${added.emailed ? 'emailed' : 'no-email'}`);
}

export async function saveDetails(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const fields = Object.fromEntries(form);
  const contact = person.extend(myDetailsSchema.shape).safeParse(fields);
  if (!contact.success) return refused(contact.error);
  const personal = staffDetailsSchema.safeParse(fields);
  if (!personal.success) return refused(personal.error);
  const { profile_id, full_name, phone } = contact.data;
  const { address, emergency_name, emergency_phone } = personal.data;
  return change(async () => {
    await updateMyDetails(supabase, profile_id, { full_name, phone: phone ?? '' });
    await updateStaffDetails(supabase, profile_id, {
      address: address ?? '',
      emergency_name: emergency_name ?? '',
      emergency_phone: emergency_phone ?? '',
    });
  }, 'Saved.');
}

export async function saveJob(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = person
    .extend({
      role: teamRoleSchema,
      site_id: siteId,
      started_on: z.iso.date('Pick a start date.'),
      sites: z.array(z.uuid()),
    })
    .safeParse({ ...Object.fromEntries(form), sites: form.getAll('sites') });
  if (!parsed.success) return refused(parsed.error);
  const { profile_id, role, site_id, started_on } = parsed.data;
  // The usual site is always one of them.
  const sites = [...new Set([...parsed.data.sites, ...(site_id ? [site_id] : [])])];
  if (role !== 'admin' && sites.length === 0)
    return { ok: false, message: 'Pick at least one site. To take all access away, remove them.' };
  return change(async () => {
    await setStaffJob(supabase, profile_id, { role, siteId: site_id, startedOn: started_on });
    await setStaffSites(supabase, profile_id, sites);
  }, 'Saved.');
}

export async function saveRate(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = person
    .extend({
      from: z.iso.date('Pick the day it starts.'),
      hourly: dollars.pipe(z.number().max(100_000, 'That is more than $1,000 an hour.')),
      per_pickup: dollars.pipe(z.number().max(100_000, 'That is more than $1,000 a pickup.')),
      per_period: dollars.pipe(z.number().max(10_000_000, 'That is more than $100,000.')),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const { profile_id, from, hourly, per_pickup, per_period } = parsed.data;
  return change(
    () =>
      setPayRate(supabase, profile_id, {
        effective_from: from,
        hourly_cents: hourly,
        per_pickup_cents: per_pickup,
        per_period_cents: per_period,
      }),
    'Saved.',
  );
}

export async function shift(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success) return { ok: false, message: 'Reload the page and try again.' };
  if (form.get('intent') === 'delete')
    return change(() => deleteShift(supabase, id.data), 'Deleted.');
  const time = z.string().regex(/^\d{2}:\d{2}$/, 'Fill in both times.');
  const parsed = person
    .extend({
      date: z.iso.date('Pick a day.'),
      start: time,
      end: time,
      break_minutes: z.coerce
        .number('Type the break in minutes.')
        .int()
        .min(0, 'Type the break in minutes.')
        .max(600, 'That break is too long.'),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const { profile_id, date, start, end, break_minutes } = parsed.data;
  if (start === end) return { ok: false, message: 'The start and end are the same.' };
  return change(
    () =>
      saveShift(supabase, {
        id: id.data,
        profileId: profile_id,
        startedAt: wallTimeToIso(OFFICE_TZ, date, start),
        // An end before the start is the next morning.
        endedAt: wallTimeToIso(OFFICE_TZ, end < start ? addDays(date, 1) : date, end),
        breakMinutes: break_minutes,
      }),
    'Saved.',
  );
}

export async function markPaid(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = person
    .extend({
      period_start: z.iso.date(),
      seen: z.coerce.number().int(),
      sign: z.enum(['add', 'take']),
      adjustment: dollars,
      note: z.string().trim().max(300, 'That note is too long.'),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  const { profile_id, period_start, seen, sign, adjustment, note } = parsed.data;
  return change(
    () =>
      recordPay(supabase, {
        profileId: profile_id,
        periodStart: period_start,
        seen,
        adjustment: sign === 'take' ? -adjustment : adjustment,
        note,
      }),
    'Recorded as paid.',
  );
}

export async function undoPaid(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success) return { ok: false, message: 'Reload the page and try again.' };
  return change(() => undoPay(supabase, id.data), 'Undone.');
}

export async function resetStep(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = person.safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  return change(
    () => resetSecondStep(supabase, parsed.data.profile_id),
    'Reset. They sign in again.',
  );
}

export async function remove(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = person.safeParse(Object.fromEntries(form));
  if (!parsed.success) return refused(parsed.error);
  return change(() => removeStaff(supabase, parsed.data.profile_id), 'Removed from the team.');
}
