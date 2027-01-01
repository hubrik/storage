// Customers who offer space at home to store other people's things: applying, and deciding on it.
import {
  CHECK_ENDS,
  formatCents,
  HOST_CHECKS,
  HOST_NEED,
  HOST_NEEDS,
  HOST_PRICE,
  HOST_PRICE_MAX,
  HOST_STATES,
  RIGHTS_TO_USE,
  VISIT_STATUSES,
  type HostHours,
  type HostNeed,
  type HostPrices,
} from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { adminHostPayment } from './host-money';
import { PHOTO_BUCKET, photoPath } from './intake';
import { ActionError } from './pickups';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

/** "June 3, 2027", for a day without a time. */
export const fullDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

const cents = z.number().int();
const prices = z.object({
  bin_price_cents: cents,
  large_price_cents: cents,
  bin_intake_cents: cents,
  thing_intake_cents: cents,
});

const hostSchema = prices.extend({
  id: z.uuid(),
  location_id: z.uuid(),
  place_name: z.string(),
  place_kind: z.enum(['locker', 'shelf']),
  address: z.string().nullable(),
  about: z.string(),
  times: z.string(),
  right_to_use: z.enum(RIGHTS_TO_USE),
  key_holders: z.string().nullable(),
  bins_max: z.number().int(),
  large_max: z.number().int(),
  state: z.enum(HOST_STATES),
  missing: z.array(z.enum(HOST_NEEDS)),
  checks: z.array(
    z.object({
      kind: z.enum(HOST_CHECKS),
      passed: z.boolean(),
      checked_on: z.string(),
      expires_on: z.string().nullable(),
      note: z.string().nullable(),
    }),
  ),
  reason: z.string().nullable(),
  decided_at: z.string().nullable(),
  second_look_at: z.string().nullable(),
  host_paused_at: z.string().nullable(),
  team_paused_at: z.string().nullable(),
  team_pause_reason: z.string().nullable(),
  created_at: z.string(),
  trained_at: z.string().nullable(),
  /** What people read before a yes: the part of town, and a few words. */
  area: z.string().nullable(),
  intro: z.string().nullable(),
  /** People can find it. */
  listed: z.boolean(),
  /** How many wait for an answer. */
  asked: z.number().int(),
  bins_used: z.number().int(),
  large_used: z.number().int(),
  opening: z.array(
    z.object({ weekday: z.number().int().min(0).max(6), opens: z.string(), closes: z.string() }),
  ),
  helpers: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      email: z.string(),
      expires_on: z.string().nullable(),
      /** We checked them, and that is still good. */
      cleared: z.boolean(),
      trained: z.boolean(),
    }),
  ),
});
export type HostHelper = z.infer<typeof hostSchema>['helpers'][number];
export type HostApplication = z.infer<typeof hostSchema>;

const hostingSchema = z.object({
  can_apply: z.boolean(),
  max_bins: z.number().int(),
  suggested: prices,
  application: hostSchema.nullable(),
});
export type Hosting = z.infer<typeof hostingSchema>;

/** Whether they can apply, and how their application stands. */
export async function getMyHosting(db: StorageClient): Promise<Hosting> {
  const { data, error } = await db.rpc('my_hosting');
  check(error);
  return hostingSchema.parse(data);
}

const price = (key: keyof HostPrices) => {
  const { label, min } = HOST_PRICE[key];
  const words = `${label}: ${min ? `${formatCents(min)} to ` : 'at most '}${formatCents(HOST_PRICE_MAX)}`;
  return z.number({ message: words }).int().min(min, words).max(HOST_PRICE_MAX, words);
};

/** What the host fills in. */
export const hostFormSchema = z.object({
  location_id: z.uuid('Choose the space you offer.'),
  address: z.string().trim().min(5, 'Give the address of the space.').max(300),
  about: z.string().trim().min(10, 'Say a little more about the space.').max(2000),
  times: z.string().trim().min(3, 'Say when people can come.').max(500),
  right_to_use: z.enum(RIGHTS_TO_USE, 'Say if you own or rent it.'),
  key_holders: z.string().trim().max(500).default(''),
  bins_max: z
    .number({ message: 'Say how many bins fit.' })
    .int('Bins: a whole number.')
    .min(1, 'At least one bin has to fit.'),
  large_max: z
    .number({ message: 'Say how many large things fit, or 0.' })
    .int('Large things: a whole number.')
    .min(0)
    .max(100, 'At most 100 large things.'),
  bin_price_cents: price('bin_price_cents'),
  large_price_cents: price('large_price_cents'),
  bin_intake_cents: price('bin_intake_cents'),
  thing_intake_cents: price('thing_intake_cents'),
});
export type HostForm = z.input<typeof hostFormSchema>;

/** Apply, or change what they applied with. */
export async function saveHostApplication(db: StorageClient, form: HostForm): Promise<void> {
  const f = hostFormSchema.parse(form);
  const { error } = await db.rpc('save_host_application', {
    p_location_id: f.location_id,
    p_address: f.address,
    p_about: f.about,
    p_times: f.times,
    p_right_to_use: f.right_to_use,
    p_key_holders: f.key_holders,
    p_bins_max: f.bins_max,
    p_large_max: f.large_max,
    p_bin_price: f.bin_price_cents,
    p_large_price: f.large_price_cents,
    p_bin_intake: f.bin_intake_cents,
    p_thing_intake: f.thing_intake_cents,
  });
  check(error);
}

/** What the form starts with: what they have, or our prices as a suggestion. */
export const hostFormStart = ({ application: a, suggested, max_bins }: Hosting): HostForm =>
  a
    ? { ...a, address: a.address ?? '', key_holders: a.key_holders ?? '' }
    : {
        location_id: '',
        address: '',
        about: '',
        times: '',
        right_to_use: 'own',
        key_holders: '',
        bins_max: max_bins,
        large_max: 0,
        ...suggested,
      };

export async function askSecondLook(db: StorageClient, note: string): Promise<void> {
  check((await db.rpc('ask_second_look', { p_note: note })).error);
}

/** The host takes a break, or goes on. */
export async function pauseHosting(db: StorageClient, on: boolean): Promise<void> {
  check((await db.rpc('pause_hosting', { p_on: on })).error);
}

export async function withdrawHostApplication(db: StorageClient): Promise<void> {
  check((await db.rpc('withdraw_host_application')).error);
}

const clock = z.string().regex(/^\d{2}:\d{2}$/, 'Give each time like 9:00 or 5 pm.');
export const hostHoursSchema = z
  .array(z.object({ weekday: z.number().int().min(0).max(6), opens: clock, closes: clock }))
  .refine((week) => week.every((d) => d.closes > d.opens), {
    message: 'Each day has to close after it opens.',
  });

/** The whole week at once. Days that are left out are closed. */
export async function saveHostTimes(db: StorageClient, week: HostHours[]): Promise<void> {
  check((await db.rpc('save_host_times', { p_times: hostHoursSchema.parse(week) })).error);
}

export const hostHelperSchema = z.object({
  name: z.string().trim().min(1, 'Give their name.').max(120),
  email: z.string().trim().toLowerCase().pipe(z.email('Give their email address.')),
});

/** Someone who helps. They can start once we have checked them. */
export async function addHostHelper(db: StorageClient, input: z.input<typeof hostHelperSchema>) {
  const h = hostHelperSchema.parse(input);
  check((await db.rpc('add_host_helper', { p_name: h.name, p_email: h.email })).error);
}

/** The host, or an admin. It ends at once. */
export async function removeHostHelper(db: StorageClient, id: string): Promise<void> {
  check((await db.rpc('remove_host_helper', { p_id: id })).error);
}

/** How a helper stands, for the host and for us. */
export const helperLine = (h: HostHelper): string =>
  h.cleared && h.expires_on
    ? `Checked, good until ${fullDay(h.expires_on)}. ${h.trained ? 'Training done.' : 'Still has to do the training in the staff app.'}`
    : h.expires_on
      ? `The check ran out on ${fullDay(h.expires_on)}.`
      : 'We still have to check them.';

export type HostNeedLine = {
  need: HostNeed;
  name: string;
  done: boolean;
  /** What to do for it, how it came out, or until when it is good. */
  detail: string;
};

/** Everything a host needs, in order, with how each stands. */
export function hostNeeds(a: HostApplication): HostNeedLine[] {
  return HOST_NEEDS.filter(
    (n) =>
      (n !== 'key_holders' || a.key_holders !== null) &&
      // Only worth a line when it is gone.
      (n !== 'place' || a.missing.includes(n)),
  ).map((need) => {
    const last = a.checks.find((c) => c.kind === need);
    const done = !a.missing.includes(need);
    const ends = last?.expires_on && fullDay(last.expires_on);
    return {
      need,
      name: HOST_NEED[need].name,
      done,
      detail: done
        ? ends
          ? `Good until ${ends}.`
          : 'Done.'
        : last && !last.passed
          ? `Did not pass: ${last.note ?? 'ask us why'}`
          : ends
            ? `Ran out on ${ends}. ${HOST_NEED[need].how}`
            : HOST_NEED[need].how,
    };
  });
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

const listedHost = hostSchema.extend({
  host_name: z.string().nullable(),
  host_email: z.string().nullable(),
});
export type ListedHost = z.infer<typeof listedHost>;

/** The longest waiting first. */
export async function listHosts(db: StorageClient): Promise<ListedHost[]> {
  const { data, error } = await db.rpc('list_hosts');
  check(error);
  return z.array(listedHost).parse(data);
}

export async function countWaitingHosts(db: StorageClient): Promise<number> {
  const { data, error } = await db.rpc('count_waiting_hosts');
  check(error);
  return z.number().parse(data);
}

const HOST_EVENTS = [
  'applied',
  'changed',
  'check_passed',
  'check_failed',
  'approved',
  'refused',
  'second_look',
  'host_paused',
  'host_resumed',
  'team_paused',
  'team_resumed',
  'withdrawn',
  'trained',
  'helper_added',
  'helper_cleared',
  'helper_removed',
  'stay_added',
  'stay_ended',
  'taken_back',
  'spot_check_asked',
  'spot_check_missed',
  'spot_check_right',
  'spot_check_wrong',
  'claim_opened',
  'claim_closed',
  'stop_asked',
  'move_out_started',
  'move_out_ended',
  'move_out_called_off',
  'review_hidden',
] as const;
export type HostEvent = (typeof HOST_EVENTS)[number];

const hostDetail = listedHost.extend({
  host_id: z.uuid(),
  host_phone: z.string().nullable(),
  stays: z.array(
    z.object({
      id: z.uuid(),
      renter_id: z.uuid(),
      renter: z.string().nullable(),
      practice: z.boolean(),
      created_at: z.string(),
      ended_at: z.string().nullable(),
      notice_by: z.enum(['renter', 'host']).nullable(),
      ends_on: z.string().nullable(),
      bins: z.number().int(),
      things: z.number().int(),
      visits: z.array(
        z.object({
          id: z.uuid(),
          kind: z.enum(['in', 'out']),
          status: z.enum(VISIT_STATUSES),
          starts_at: z.string(),
          words: z.string().nullable(),
          broken_seals: z.number().int(),
        }),
      ),
    }),
  ),
  payments: z.array(adminHostPayment),
  events: z.array(
    z.object({
      id: z.number(),
      what: z.enum(HOST_EVENTS),
      note: z.string().nullable(),
      at: z.string(),
      by: z.string().nullable(),
    }),
  ),
  earlier: z.array(
    z.object({
      id: z.uuid(),
      place_name: z.string(),
      reason: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
});
export type HostDetail = z.infer<typeof hostDetail>;

/** One application with its history. Opening it is in the access log. */
export async function getHost(db: StorageClient, id: string): Promise<HostDetail | null> {
  const { data, error } = await db.rpc('get_host', { p_id: id });
  check(error);
  return hostDetail.nullable().parse(data);
}

export const hostCheckSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(HOST_CHECKS),
    passed: z.boolean(),
    checked_on: z.iso.date('Give the day it was checked.'),
    expires_on: z.iso.date().nullable(),
    note: z.string().trim().max(1000).default(''),
  })
  .refine((c) => !c.passed || c.expires_on || !CHECK_ENDS.includes(c.kind), {
    message: 'Give the last day this is good for.',
  })
  .refine((c) => c.passed || c.note, { message: 'Say why it did not pass. The host reads it.' });

/** What came out of a check, never the document. */
export async function recordHostCheck(db: StorageClient, input: z.input<typeof hostCheckSchema>) {
  const c = hostCheckSchema.parse(input);
  const { error } = await db.rpc('record_host_check', {
    p_id: c.id,
    p_kind: c.kind,
    p_passed: c.passed,
    p_checked_on: c.checked_on,
    p_expires_on: c.expires_on ?? undefined,
    p_note: c.note,
  });
  check(error);
}

export async function approveHost(db: StorageClient, id: string, note: string): Promise<void> {
  check((await db.rpc('approve_host', { p_id: id, p_note: note })).error);
}

/** Says no, or ends it for someone who was approved. */
export async function refuseHost(db: StorageClient, id: string, reason: string): Promise<void> {
  check((await db.rpc('refuse_host', { p_id: id, p_reason: reason })).error);
}

export async function pauseHost(
  db: StorageClient,
  id: string,
  on: boolean,
  reason = '',
): Promise<void> {
  check((await db.rpc('pause_host', { p_id: id, p_on: on, p_reason: reason })).error);
}

export const clearHelperSchema = z.object({
  id: z.uuid(),
  checked_on: z.iso.date('Give the day it was checked.'),
  expires_on: z.iso.date('Give the last day this is good for.'),
});

/** We checked a helper's ID and criminal record. */
export async function clearHostHelper(db: StorageClient, input: z.input<typeof clearHelperSchema>) {
  const h = clearHelperSchema.parse(input);
  const { error } = await db.rpc('clear_host_helper', {
    p_id: h.id,
    p_checked_on: h.checked_on,
    p_expires_on: h.expires_on,
  });
  check(error);
}

export const hostStaySchema = z.object({
  id: z.uuid(),
  email: z.string().trim().toLowerCase().pipe(z.email('Give their email address.')),
});

/** A practice, which is cleared away when it ends. People book the rest themselves. */
export async function addHostStay(db: StorageClient, input: z.input<typeof hostStaySchema>) {
  const s = hostStaySchema.parse(input);
  const { error } = await db.rpc('add_host_stay', {
    p_application_id: s.id,
    p_email: s.email,
    p_practice: true,
  });
  check(error);
}

export async function endHostStay(db: StorageClient, id: string): Promise<void> {
  check((await db.rpc('end_host_stay', { p_id: id })).error);
}

export async function isHostInvited(db: StorageClient, customerId: string): Promise<boolean> {
  const { data, error } = await db
    .from('profiles')
    .select('host_invited')
    .eq('id', customerId)
    .single();
  check(error);
  return z.object({ host_invited: z.boolean() }).parse(data).host_invited;
}

/** They can apply while it is not open to everyone. */
export async function setHostInvited(db: StorageClient, customerId: string, on: boolean) {
  check((await db.rpc('set_host_invited', { p_customer_id: customerId, p_on: on })).error);
}

// ---------------------------------------------------------------------------
// The host's work, in the staff app
// ---------------------------------------------------------------------------

const hostThing = z.object({
  id: z.uuid(),
  title: z.string(),
  code: z.string().nullable(),
  bin_id: z.uuid().nullable(),
  at: z.string(),
  photo: z.string().nullable(),
});
export type HostThing = z.infer<typeof hostThing>;

const hostStay = z.object({
  id: z.uuid(),
  /** Their first name. */
  renter: z.string(),
  practice: z.boolean(),
  /** Why nothing new can come in. */
  cannot_take_in: z.string().nullable(),
  notice_by: z.enum(['renter', 'host']).nullable(),
  ends_on: z.string().nullable(),
  bins: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      code: z.string().nullable(),
      seal: z.string().nullable(),
    }),
  ),
  things: z.array(hostThing),
});
export type HostStay = z.infer<typeof hostStay>;

/** What others gave: no stars yet when nobody did. */
export const hostRating = z.object({ stars: z.number().nullable(), count: z.number().int() });

export const visitSeal = z.object({
  bin_id: z.uuid(),
  name: z.string(),
  /** On it when it was opened, and whether it was whole. */
  seal_was: z.string().nullable(),
  seal_whole: z.boolean().nullable(),
  seal_new: z.string().nullable(),
});
export type VisitSeal = z.infer<typeof visitSeal>;

const hostVisit = z.object({
  id: z.uuid(),
  stay_id: z.uuid(),
  renter: z.string(),
  kind: z.enum(['in', 'out']),
  status: z.enum(VISIT_STATUSES),
  starts_at: z.string(),
  what: z.string().nullable(),
  bins: z.number().int(),
  large: z.number().int(),
  photos: z.array(z.string()),
  /** What other hosts said about them, before a yes. */
  rating: hostRating.nullable(),
  /** What they said is not right. */
  problem: z.string().nullable(),
  /** What still has to happen before the host is done. */
  missing: z.string().nullable(),
  items: z.array(z.object({ id: z.uuid(), title: z.string(), bin_id: z.uuid().nullable() })),
  seals: z.array(visitSeal),
});
export type HostVisit = z.infer<typeof hostVisit>;

const hostWork = z.object({
  id: z.uuid(),
  place_name: z.string(),
  mine: z.boolean(),
  state: z.enum(HOST_STATES),
  trained: z.boolean(),
  bins_max: z.number().int(),
  large_max: z.number().int(),
  bins_used: z.number().int(),
  large_used: z.number().int(),
  timezone: z.string(),
  listed: z.boolean(),
  notice_days: z.number().int(),
  /** Surprise checks they still have to do. */
  checks: z.array(
    z.object({
      id: z.uuid(),
      practice: z.boolean(),
      code: z.string(),
      due_at: z.string(),
      missed: z.boolean(),
      bins: z.array(z.object({ id: z.uuid(), name: z.string(), done: z.boolean() })),
    }),
  ),
  /** Everything has to leave. */
  move_outs: z.array(
    z.object({ practice: z.boolean(), reason: z.string(), collect_by: z.string() }),
  ),
  visits: z.array(hostVisit),
  stays: z.array(hostStay),
});
export type HostWork = z.infer<typeof hostWork>;

/** The spaces they work at, as the host or a helper we checked. Empty for everyone else. */
export async function getHostWork(db: StorageClient): Promise<HostWork[]> {
  const { data, error } = await db.rpc('host_work');
  check(error);
  return z.array(hostWork).parse(data);
}

export async function finishHostTraining(db: StorageClient, applicationId: string): Promise<void> {
  check((await db.rpc('finish_host_training', { p_application_id: applicationId })).error);
}

/** Safe to send twice: the phone makes the ids. */
export async function hostAddBin(
  db: StorageClient,
  bin: { stayId: string; binId: string; code: string },
): Promise<void> {
  const { error } = await db.rpc('host_add_bin', {
    p_stay_id: bin.stayId,
    p_bin_id: bin.binId,
    p_label_code: bin.code,
  });
  check(error);
}

/** Takes in one thing with its photo. Safe to send twice. */
export async function hostTakeIn(
  db: StorageClient,
  thing: {
    stayId: string;
    itemId: string;
    title: string;
    /** Or its own label, when it is too big for a bin. */
    binId?: string;
    code?: string;
    photo: { id: string; jpeg: ArrayBuffer };
  },
): Promise<void> {
  const { error } = await db.rpc('host_take_in', {
    p_stay_id: thing.stayId,
    p_item_id: thing.itemId,
    p_title: thing.title,
    p_bin_id: thing.binId,
    p_label_code: thing.code,
  });
  check(error);
  const path = photoPath(thing.itemId, thing.photo.id);
  const upload = await db.storage
    .from(PHOTO_BUCKET)
    .upload(path, thing.photo.jpeg, { contentType: 'image/jpeg', upsert: false });
  if (upload.error && !/exists/i.test(upload.error.message)) throw upload.error;
  const saved = await db
    .from('item_photos')
    .insert({ id: thing.photo.id, item_id: thing.itemId, storage_path: path, kind: 'intake' });
  // 23505: it was saved the first time.
  if (saved.error && saved.error.code !== '23505') check(saved.error);
}

/** To another bin of theirs, or out of its bin with its own label. */
export async function hostMoveThing(
  db: StorageClient,
  move: { itemId: string; binId?: string; code?: string },
): Promise<void> {
  const { error } = await db.rpc('host_move_thing', {
    p_item_id: move.itemId,
    p_bin_id: move.binId,
    p_label_code: move.code,
  });
  check(error);
}

export async function hostRenameThing(db: StorageClient, id: string, title: string): Promise<void> {
  check((await db.rpc('host_rename_thing', { p_item_id: id, p_title: title })).error);
}

/** Added by mistake, within the hour. */
export async function hostTakeBack(db: StorageClient, id: string): Promise<void> {
  check((await db.rpc('host_take_back', { p_item_id: id })).error);
}
