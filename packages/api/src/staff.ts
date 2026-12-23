// The team: who is on it, their hours, pay and what they got done. Row security gives each person
// their own, and admins everyone's.
import { roleSchema, teamRoleSchema } from '@storage/core';
import { z } from 'zod';
import { emailSchema } from './auth';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const phoneSchema = z
  .string()
  .trim()
  .max(30, 'That phone number is too long')
  .regex(/^[\d\s()+.\-x]*$/i, 'Enter a valid phone number');

// ---------------------------------------------------------------------------
// Who
// ---------------------------------------------------------------------------
const staffSchema = z.object({
  profile_id: z.uuid(),
  site_id: z.uuid().nullable(),
  started_on: z.string(),
  ended_on: z.string().nullable(),
  address: z.string().nullable(),
  emergency_name: z.string().nullable(),
  emergency_phone: z.string().nullable(),
  site: z.object({ name: z.string() }).nullable(),
  profile: z.object({
    role: roleSchema,
    full_name: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
  }),
});
export type StaffMember = z.infer<typeof staffSchema>;

const STAFF_SELECT =
  'profile_id, site_id, started_on, ended_on, address, emergency_name, emergency_phone, site:locations(name), profile:profiles(role, full_name, email, phone)';

/** Everyone who is or was on the team, by name. Admins only; others get themselves. */
export async function listStaff(db: StorageClient): Promise<StaffMember[]> {
  const { data, error } = await db.from('staff_members').select(STAFF_SELECT);
  if (error) fail(error);
  return z
    .array(staffSchema)
    .parse(data)
    .sort((a, b) => staffName(a).localeCompare(staffName(b), 'en'));
}

export async function getStaffMember(
  db: StorageClient,
  profileId: string,
): Promise<StaffMember | null> {
  const { data, error } = await db
    .from('staff_members')
    .select(STAFF_SELECT)
    .eq('profile_id', profileId)
    .maybeSingle();
  if (error) fail(error);
  return data ? staffSchema.parse(data) : null;
}

export function staffName(s: Pick<StaffMember, 'profile'>): string {
  return s.profile.full_name ?? s.profile.email ?? 'Team member';
}

export const newStaffSchema = z.object({
  email: emailSchema,
  full_name: z.string().trim().min(1, 'Enter their name').max(120, 'That name is too long'),
  phone: phoneSchema.transform((p) => p || undefined),
  role: teamRoleSchema,
  site_id: z.uuid().nullable(),
});

/** Adds someone to the team and emails them how to sign in. Answers their id. */
export async function addStaff(
  db: StorageClient,
  input: z.input<typeof newStaffSchema>,
): Promise<{ id: string; emailed: boolean }> {
  const data = await invoke(db, 'add-staff', newStaffSchema.parse(input));
  return z.object({ id: z.uuid(), emailed: z.boolean() }).parse(data);
}

export async function setStaffJob(
  db: StorageClient,
  profileId: string,
  job: { role: z.infer<typeof teamRoleSchema>; siteId: string | null; startedOn: string },
): Promise<void> {
  const { error } = await db.rpc('set_staff_job', {
    p_profile_id: profileId,
    p_role: job.role,
    // Null is any site; generated RPC types cannot mark an argument as nullable.
    p_site_id: job.siteId as string,
    p_started_on: job.startedOn,
  });
  if (error) fail(error);
}

/** Takes away their access at once. Their scans, hours and pay stay. */
export async function removeStaff(db: StorageClient, profileId: string): Promise<void> {
  const { error } = await db.rpc('remove_staff', { p_profile_id: profileId });
  if (error) fail(error);
}

const optional = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((v) => v || null);
export const staffDetailsSchema = z.object({
  address: optional(300, 'That address is too long'),
  emergency_name: optional(120, 'That name is too long'),
  emergency_phone: phoneSchema.transform((p) => p || null),
});

/** Home address and who to call. Only the person and admins see these. */
export async function updateStaffDetails(
  db: StorageClient,
  profileId: string,
  input: z.input<typeof staffDetailsSchema>,
): Promise<void> {
  const { error } = await db
    .from('staff_members')
    .update(staffDetailsSchema.parse(input))
    .eq('profile_id', profileId)
    .select('profile_id')
    .single();
  if (error) fail(error);
}

// ---------------------------------------------------------------------------
// Hours
// ---------------------------------------------------------------------------
export const shiftSchema = z.object({
  id: z.uuid(),
  profile_id: z.uuid(),
  started_at: z.string(),
  ended_at: z.string().nullable(),
  break_minutes: z.number().int(),
  /** Set when an admin added or corrected it. */
  changed_at: z.string().nullable(),
});
export type Shift = z.infer<typeof shiftSchema>;
const SHIFT_SELECT = 'id, profile_id, started_at, ended_at, break_minutes, changed_at';

/** Newest first, from an instant on, and before another if given. */
export async function listShifts(
  db: StorageClient,
  profileId: string,
  from: string,
  before?: string,
): Promise<Shift[]> {
  let query = db
    .from('staff_shifts')
    .select(SHIFT_SELECT)
    .eq('profile_id', profileId)
    .gte('started_at', from);
  if (before) query = query.lt('started_at', before);
  const { data, error } = await query.order('started_at', { ascending: false });
  if (error) fail(error);
  return z.array(shiftSchema).parse(data);
}

/** The shift they are on now, if any. */
export async function getOpenShift(db: StorageClient, profileId: string): Promise<Shift | null> {
  const { data, error } = await db
    .from('staff_shifts')
    .select(SHIFT_SELECT)
    .eq('profile_id', profileId)
    .is('ended_at', null)
    .maybeSingle();
  if (error) fail(error);
  return data ? shiftSchema.parse(data) : null;
}

/** Everyone who is clocked in. Admins only; others get themselves. */
export async function listOpenShifts(db: StorageClient): Promise<Shift[]> {
  const { data, error } = await db.from('staff_shifts').select(SHIFT_SELECT).is('ended_at', null);
  if (error) fail(error);
  return z.array(shiftSchema).parse(data);
}

export async function clockIn(db: StorageClient): Promise<Shift> {
  const { data, error } = await db.rpc('clock_in');
  if (error) fail(error);
  return shiftSchema.parse(data);
}

export async function clockOut(db: StorageClient, breakMinutes: number): Promise<Shift> {
  const { data, error } = await db.rpc('clock_out', { p_break_minutes: breakMinutes });
  if (error) fail(error);
  return shiftSchema.parse(data);
}

export async function saveShift(
  db: StorageClient,
  shift: {
    id: string;
    profileId: string;
    startedAt: string;
    endedAt: string;
    breakMinutes: number;
  },
): Promise<void> {
  const { error } = await db.rpc('save_staff_shift', {
    p_id: shift.id,
    p_profile_id: shift.profileId,
    p_started_at: shift.startedAt,
    p_ended_at: shift.endedAt,
    p_break_minutes: shift.breakMinutes,
  });
  if (error) fail(error);
}

export async function deleteShift(db: StorageClient, id: string): Promise<void> {
  const { error } = await db.rpc('delete_staff_shift', { p_id: id });
  if (error) fail(error);
}

// ---------------------------------------------------------------------------
// Pay
// ---------------------------------------------------------------------------
export const payRateSchema = z.object({
  effective_from: z.string(),
  hourly_cents: z.number().int(),
  per_pickup_cents: z.number().int(),
  per_period_cents: z.number().int(),
});
export type PayRate = z.infer<typeof payRateSchema>;

/** Newest first. The first one can start in the future. */
export async function listPayRates(db: StorageClient, profileId: string): Promise<PayRate[]> {
  const { data, error } = await db
    .from('staff_pay_rates')
    .select('effective_from, hourly_cents, per_pickup_cents, per_period_cents')
    .eq('profile_id', profileId)
    .order('effective_from', { ascending: false });
  if (error) fail(error);
  return z.array(payRateSchema).parse(data);
}

/** The rate in force on a day, from a list that is newest first. */
export function rateOn(rates: readonly PayRate[], date: string): PayRate | undefined {
  return rates.find((r) => r.effective_from <= date);
}

export async function setPayRate(
  db: StorageClient,
  profileId: string,
  rate: PayRate,
): Promise<void> {
  const { error } = await db.rpc('set_staff_pay_rate', {
    p_profile_id: profileId,
    p_from: rate.effective_from,
    p_hourly: rate.hourly_cents,
    p_per_pickup: rate.per_pickup_cents,
    p_per_period: rate.per_period_cents,
  });
  if (error) fail(error);
}

const payLines = {
  period_start: z.string(),
  period_end: z.string(),
  minutes: z.number().int(),
  hours_amount: z.number().int(),
  pickups: z.number().int(),
  pickups_amount: z.number().int(),
  fixed_amount: z.number().int(),
  adjustment: z.number().int(),
  adjustment_note: z.string().nullable(),
  total: z.number().int(),
};
export const payPeriodSchema = z.object({
  ...payLines,
  /** Null until an admin records it as paid; the amounts can still change. */
  paid_at: z.string().nullable(),
  clocked_in: z.boolean(),
  /** Days over 8 hours, which may include overtime. */
  long_days: z.array(z.string()),
});
export type PayPeriod = z.infer<typeof payPeriodSchema>;

/** The pay period a day is in; today's when no day is given. */
export async function getPayPeriod(
  db: StorageClient,
  profileId: string,
  on?: string,
): Promise<PayPeriod> {
  const { data, error } = await db.rpc('staff_pay_period', { p_profile_id: profileId, p_on: on });
  if (error) fail(error);
  return payPeriodSchema.parse(data);
}

const recordedPaySchema = z.object({ id: z.uuid(), ...payLines, paid_at: z.string() });
export type RecordedPay = z.infer<typeof recordedPaySchema>;

/** Pay that was recorded as paid, newest first. */
export async function listRecordedPay(
  db: StorageClient,
  profileId: string,
): Promise<RecordedPay[]> {
  const { data, error } = await db
    .from('staff_pay')
    .select(
      'id, period_start, period_end, minutes, hours_amount, pickups, pickups_amount, fixed_amount, adjustment, adjustment_note, total, paid_at',
    )
    .eq('profile_id', profileId)
    .order('period_start', { ascending: false });
  if (error) fail(error);
  return z.array(recordedPaySchema).parse(data);
}

/** Records that a period was paid. It does not send money. */
export async function recordPay(
  db: StorageClient,
  input: {
    profileId: string;
    periodStart: string;
    /** The total that was on the screen, so a change since then is not missed. */
    seen: number;
    adjustment: number;
    note: string;
  },
): Promise<void> {
  const { error } = await db.rpc('record_staff_pay', {
    p_profile_id: input.profileId,
    p_period_start: input.periodStart,
    p_seen: input.seen,
    p_adjustment: input.adjustment,
    p_note: input.note,
  });
  if (error) fail(error);
}

export async function undoPay(db: StorageClient, id: string): Promise<void> {
  const { error } = await db.rpc('undo_staff_pay', { p_id: id });
  if (error) fail(error);
}

// ---------------------------------------------------------------------------
// Work
// ---------------------------------------------------------------------------
export const activitySchema = z.object({
  minutes: z.number().int(),
  pickups: z.number().int(),
  stored: z.number().int(),
  moved: z.number().int(),
  handed_over: z.number().int(),
  answered: z.number().int(),
});
export type Activity = z.infer<typeof activitySchema>;

/** What someone got done between two days, both included. */
export async function getActivity(
  db: StorageClient,
  profileId: string,
  from: string,
  to: string,
): Promise<Activity> {
  const { data, error } = await db.rpc('staff_activity', {
    p_profile_id: profileId,
    p_from: from,
    p_to: to,
  });
  if (error) fail(error);
  return activitySchema.parse(data);
}
