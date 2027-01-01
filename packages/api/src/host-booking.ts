// Storing with a host: finding one, asking, the visit, and ending it. Then the host's side of a visit.
import {
  HOST_RULES_VERSION,
  isLive,
  renterVisitWords,
  sealNumber,
  VISIT_STATUSES,
} from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { hostBill, renterPayment } from './host-money';
import { hostRating, visitSeal } from './hosts';
import { ActionError } from './pickups';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const HOST_PHOTOS = 'host-photos';
/** Of what someone brings. */
export const HOST_PHOTOS_MAX = 6;

const cents = z.number().int();
const opening = z.array(
  z.object({ weekday: z.number().int(), opens: z.string(), closes: z.string() }),
);

const foundHost = z.object({
  id: z.uuid(),
  host: z.string(),
  area: z.string(),
  intro: z.string(),
  place_kind: z.enum(['locker', 'shelf']),
  timezone: z.string(),
  opening,
  bins_left: z.number().int(),
  large_left: z.number().int(),
  bin_price_cents: cents,
  large_price_cents: cents,
  bin_intake_cents: cents,
  thing_intake_cents: cents,
  rating: hostRating,
  /** The last few. */
  said: z.array(
    z.object({ by: z.string(), stars: z.number().int(), words: z.string(), at: z.string() }),
  ),
});
export type FoundHost = z.infer<typeof foundHost>;

const visit = z.object({
  id: z.uuid(),
  kind: z.enum(['in', 'out']),
  status: z.enum(VISIT_STATUSES),
  starts_at: z.string(),
  what: z.string().nullable(),
  bins: z.number().int(),
  large: z.number().int(),
  /** With a no, or when it was called off. */
  words: z.string().nullable(),
  ended_by: z.enum(['renter', 'host']).nullable(),
  problem: z.string().nullable(),
  /** Only once it is booked. They give it to the host at the door. */
  code: z.string().nullable(),
  /** While they check what came in: what their yes costs. */
  bill: hostBill.nullable(),
  bin_price_cents: cents.nullable(),
  large_price_cents: cents.nullable(),
  bin_intake_cents: cents.nullable(),
  thing_intake_cents: cents.nullable(),
  items: z.array(z.uuid()),
  seals: z.array(visitSeal),
});

const storedWith = z.object({
  id: z.uuid(),
  application_id: z.uuid(),
  host: z.string(),
  area: z.string().nullable(),
  /** Only after a yes. */
  address: z.string().nullable(),
  timezone: z.string(),
  opening,
  accepted: z.boolean(),
  ended: z.boolean(),
  notice_by: z.enum(['renter', 'host']).nullable(),
  ends_on: z.string().nullable(),
  /** Everything has to leave at once, and whether they asked us to get it. */
  leaving: z.object({ reason: z.string(), asked_us: z.boolean() }).nullable(),
  /** The last surprise check of a bin of theirs that was right. */
  checked_at: z.string().nullable(),
  /** Paid up to that day, and what a month costs now. */
  rent: z.object({ paid_to: z.string(), month_cents: cents }).nullable(),
  bins: z.array(z.object({ id: z.uuid(), name: z.string(), seal: z.string().nullable() })),
  things: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      bin_id: z.uuid().nullable(),
      photo: z.string().nullable(),
    }),
  ),
  visit: visit.nullable(),
});
export type HostStorageStay = z.infer<typeof storedWith>;

const hostStorage = z.object({
  can_find: z.boolean(),
  notice_days: z.object({ you: z.number().int(), host: z.number().int(), claim: z.number().int() }),
  /** They have one, which it takes to ask a host. */
  card: z.boolean(),
  payments: z.array(renterPayment),
  stays: z.array(storedWith),
});
export type HostStorage = z.infer<typeof hostStorage>;

/** Where they store with a host, and what is planned there. */
export async function getHostStorage(db: StorageClient): Promise<HostStorage> {
  const { data, error } = await db.rpc('my_host_storage');
  check(error);
  return hostStorage.parse(data);
}

/** Under "Store with a host": what is planned, where they store, or what it is. */
export function hostStorageLine({ stays }: HostStorage): string {
  for (const s of stays)
    if (s.visit && isLive(s.visit.status))
      return renterVisitWords(s.visit, s.host, s.timezone).title;
  const stored = stays.find((s) => s.things.length > 0);
  return stored
    ? `You store things with ${stored.host}`
    : 'Someone near you with a dry, locked space';
}

/** The seal of a bin at a handover, in words. */
export function sealLine(kind: 'in' | 'out', b: z.infer<typeof visitSeal>): string {
  const was =
    kind === 'out' && b.seal_was
      ? b.seal_whole
        ? `seal ${b.seal_was} was whole. `
        : `seal ${b.seal_was} was broken or different. `
      : '';
  const now = b.seal_new
    ? `It is closed with seal ${b.seal_new}. Read the number on the bin.`
    : kind === 'out'
      ? 'It is empty now.'
      : '';
  return `${b.name}: ${was}${now}`.trim();
}

/** Hosts with room for this much, the lowest price first. */
export async function findHosts(
  db: StorageClient,
  bins: number,
  large: number,
): Promise<FoundHost[]> {
  const { data, error } = await db.rpc('find_hosts', { p_bins: bins, p_large: large });
  check(error);
  return z.array(foundHost).parse(data);
}

/** When they can come: each is the start of a half hour. */
export async function getHostTimes(db: StorageClient, applicationId: string): Promise<string[]> {
  const { data, error } = await db.rpc('host_free_times', { p_application_id: applicationId });
  check(error);
  return z.array(z.string()).parse(data);
}

export const askHostSchema = z
  .object({
    visitId: z.uuid(),
    applicationId: z.uuid('Choose a host.'),
    what: z.string().trim().min(3, 'Say what you want to bring.').max(1000),
    bins: z.number({ message: 'Say how many bins.' }).int('Bins: a whole number.').min(0),
    large: z
      .number({ message: 'Say how many large things.' })
      .int('Large things: a whole number.')
      .min(0),
    startsAt: z.string('Pick a time.').min(1, 'Pick a time.'),
    rules: z.literal(true, 'Say yes to the rules first.'),
    photos: z.array(z.string()).max(HOST_PHOTOS_MAX, `At most ${HOST_PHOTOS_MAX} photos.`),
  })
  .refine((a) => a.bins + a.large > 0, {
    message: 'Say how many bins or large things you bring.',
  });

/** Safe to send twice: the phone makes the id. It takes a card (hint no_card), but nothing is paid yet. */
export async function askHost(
  db: StorageClient,
  input: Omit<z.input<typeof askHostSchema>, 'rules'> & { rules: boolean },
): Promise<void> {
  const a = askHostSchema.parse(input);
  const { error } = await db.rpc('ask_host', {
    p_visit_id: a.visitId,
    p_application_id: a.applicationId,
    p_what: a.what,
    p_bins: a.bins,
    p_large: a.large,
    p_starts_at: a.startsAt,
    p_photos: a.photos,
    p_rules_version: HOST_RULES_VERSION,
  });
  check(error);
}

/** A photo of what they bring. The host sees it once they ask. */
export async function addHostPhoto(
  db: StorageClient,
  photo: { userId: string; id: string; jpeg: ArrayBuffer | Blob },
): Promise<string> {
  const path = `${photo.userId}/${photo.id}.jpg`;
  const { error } = await db.storage
    .from(HOST_PHOTOS)
    .upload(path, photo.jpeg, { contentType: 'image/jpeg', upsert: false });
  if (error && !/exists/i.test(error.message)) throw error;
  return path;
}

/** Links to those photos, for an hour. */
export async function hostPhotoUrls(db: StorageClient, paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  const { data, error } = await db.storage.from(HOST_PHOTOS).createSignedUrls(paths, 3600);
  if (error) throw error;
  return data.flatMap((d) => (d.signedUrl ? [d.signedUrl] : []));
}

/** The same, by path: for photos of several things on one page. */
export async function hostPhotoLinks(
  db: StorageClient,
  paths: string[],
): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await db.storage.from(HOST_PHOTOS).createSignedUrls(paths, 3600);
  if (error) throw error;
  return Object.fromEntries(
    data.flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])),
  );
}

export async function moveHostVisit(db: StorageClient, id: string, startsAt: string) {
  check((await db.rpc('move_host_visit', { p_visit_id: id, p_starts_at: startsAt })).error);
}

/** Either side. The host has to say why. */
export async function cancelHostVisit(db: StorageClient, id: string, words = ''): Promise<void> {
  check((await db.rpc('cancel_host_visit', { p_visit_id: id, p_words: words })).error);
}

export async function bookHostCollection(
  db: StorageClient,
  c: { visitId: string; stayId: string; itemIds: string[]; startsAt: string },
): Promise<void> {
  const { error } = await db.rpc('book_host_collection', {
    p_visit_id: c.visitId,
    p_stay_id: c.stayId,
    p_item_ids: c.itemIds,
    p_starts_at: c.startsAt,
  });
  check(error);
}

/** The renter's half of a handover. With a problem it goes back to the host. */
export async function confirmHostVisit(
  db: StorageClient,
  id: string,
  problem?: string,
): Promise<void> {
  const { error } = await db.rpc('confirm_host_visit', {
    p_visit_id: id,
    p_right: problem === undefined,
    p_problem: problem,
  });
  check(error);
}

/** Either side ends the storage with notice, or takes that back. */
export async function giveHostNotice(db: StorageClient, stayId: string, on: boolean) {
  check((await db.rpc('give_host_notice', { p_stay_id: stayId, p_on: on })).error);
}

// ---------------------------------------------------------------------------
// The host
// ---------------------------------------------------------------------------

export const hostListingSchema = z.object({
  area: z
    .string()
    .trim()
    .min(3, 'Give the part of town, such as "Uphill, Nelson".')
    .max(80)
    .regex(/^\D*$/, 'Leave numbers out: people get the address after you say yes.'),
  intro: z.string().trim().min(10, 'Say a little more about the space.').max(500),
});

/** What people read before a yes. */
export async function saveHostListing(
  db: StorageClient,
  input: z.input<typeof hostListingSchema>,
): Promise<void> {
  const l = hostListingSchema.parse(input);
  check((await db.rpc('save_host_listing', { p_area: l.area, p_intro: l.intro })).error);
}

export async function answerHostVisit(
  db: StorageClient,
  id: string,
  yes: boolean,
  words = '',
): Promise<void> {
  const { error } = await db.rpc('answer_host_visit', {
    p_visit_id: id,
    p_yes: yes,
    p_words: words,
  });
  check(error);
}

/** False when the code is wrong. */
export async function openHostVisit(db: StorageClient, id: string, code: string): Promise<boolean> {
  const { data, error } = await db.rpc('open_host_visit', { p_visit_id: id, p_code: code });
  check(error);
  return z.boolean().parse(data);
}

export async function sealHostBin(
  db: StorageClient,
  s: { visitId: string; binId: string; seal: string },
): Promise<void> {
  const seal = sealNumber(s.seal);
  if (!seal) throw new ActionError('Type the number that is on the seal.');
  const { error } = await db.rpc('seal_host_bin', {
    p_visit_id: s.visitId,
    p_bin_id: s.binId,
    p_seal: seal,
  });
  check(error);
}

/** At a collection: is the seal whole, with the number we have? */
export async function checkHostSeal(
  db: StorageClient,
  s: { visitId: string; binId: string; whole: boolean },
): Promise<void> {
  const { error } = await db.rpc('check_host_seal', {
    p_visit_id: s.visitId,
    p_bin_id: s.binId,
    p_whole: s.whole,
  });
  check(error);
}

/** The host is done, and the renter checks it. Or not yet, when something was forgotten. */
export async function finishHostVisit(db: StorageClient, id: string, on: boolean): Promise<void> {
  check((await db.rpc('finish_host_visit', { p_visit_id: id, p_on: on })).error);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function isHostRenterInvited(db: StorageClient, customerId: string): Promise<boolean> {
  const { data, error } = await db
    .from('profiles')
    .select('host_renter_invited')
    .eq('id', customerId)
    .single();
  check(error);
  return z.object({ host_renter_invited: z.boolean() }).parse(data).host_renter_invited;
}

/** They can book a host while it is not open to everyone. */
export async function setHostRenterInvited(db: StorageClient, customerId: string, on: boolean) {
  const { error } = await db.rpc('set_host_renter_invited', {
    p_customer_id: customerId,
    p_on: on,
  });
  check(error);
}
