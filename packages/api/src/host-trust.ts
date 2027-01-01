// What went wrong, reviews, reports, surprise checks and everything out at once. Then an admin's side.
import {
  claimNeedsThings,
  HOST_CLAIM_KINDS,
  HOST_CLAIM_OUTCOMES,
  HOST_CLAIM_STATUSES,
  sealNumber,
  SPOT_CHECK_STATUSES,
} from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { HOST_PHOTOS_MAX } from './host-booking';
import { listLocations } from './inventory';
import { ActionError } from './pickups';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const side = z.enum(['renter', 'host']);
const review = z.object({ stars: z.number().int(), words: z.string().nullable() });
const note = z.object({
  id: z.uuid(),
  side: z.enum(['renter', 'host', 'team']),
  words: z.string(),
  photos: z.array(z.string()),
  at: z.string(),
});

const trustStay = z.object({
  id: z.uuid(),
  you: side,
  /** Their first name. */
  other: z.string(),
  practice: z.boolean(),
  ended: z.boolean(),
  can_claim: z.boolean(),
  can_review: z.boolean(),
  /** They blocked the other one. */
  blocked: z.boolean(),
  review: review.nullable(),
  their_review: review.nullable(),
  things: z.array(z.object({ id: z.uuid(), title: z.string() })),
});
export type TrustStay = z.infer<typeof trustStay>;

const hostClaim = z.object({
  id: z.uuid(),
  you: side,
  /** They told us, and not the other one. */
  mine: z.boolean(),
  other: z.string(),
  practice: z.boolean(),
  kind: z.enum(HOST_CLAIM_KINDS),
  status: z.enum(HOST_CLAIM_STATUSES),
  opened_at: z.string(),
  asks_cents: z.number().int().nullable(),
  outcome: z.enum(HOST_CLAIM_OUTCOMES).nullable(),
  closing_words: z.string().nullable(),
  closed_at: z.string().nullable(),
  items: z.array(z.string()),
  notes: z.array(note),
});
export type HostClaim = z.infer<typeof hostClaim>;

const hostTrust = z.object({
  claim_days: z.number().int(),
  stays: z.array(trustStay),
  claims: z.array(hostClaim),
});
export type HostTrust = z.infer<typeof hostTrust>;

/** "Problems and reviews", for someone who stores and for a host. */
export async function getMyHostTrust(db: StorageClient): Promise<HostTrust> {
  const { data, error } = await db.rpc('my_host_trust');
  check(error);
  return hostTrust.parse(data);
}

const words = (empty: string, most = 2000) => z.string().trim().min(3, empty).max(most);
const photos = z.array(z.string()).max(HOST_PHOTOS_MAX, `At most ${HOST_PHOTOS_MAX} photos.`);

export const hostClaimSchema = z
  .object({
    claimId: z.uuid(),
    stayId: z.uuid('Say who it is about.'),
    kind: z.enum(HOST_CLAIM_KINDS, 'Say what is wrong.'),
    itemIds: z.array(z.uuid()),
    words: words('Say what happened.'),
    photos,
    asksCents: z.number('Give an amount, such as 40.').int().min(0).max(10_000_000).nullable(),
  })
  .refine((c) => !claimNeedsThings(c.kind) || c.itemIds.length > 0, {
    message: 'Pick the things it is about.',
  });

/** Safe to send twice: the phone makes the id. No money moves. */
export async function openHostClaim(
  db: StorageClient,
  input: z.input<typeof hostClaimSchema>,
): Promise<void> {
  const c = hostClaimSchema.parse(input);
  const { error } = await db.rpc('open_host_claim', {
    p_id: c.claimId,
    p_stay_id: c.stayId,
    p_kind: c.kind,
    p_item_ids: c.itemIds,
    p_words: c.words,
    p_photos: c.photos,
    p_asks_cents: c.asksCents ?? undefined,
  });
  check(error);
}

export const hostClaimNoteSchema = z.object({
  noteId: z.uuid(),
  claimId: z.uuid(),
  words: words('Write what you want to say.'),
  photos,
});

/** Either side, or an admin. Both read it. */
export async function addToHostClaim(
  db: StorageClient,
  input: z.input<typeof hostClaimNoteSchema>,
): Promise<void> {
  const n = hostClaimNoteSchema.parse(input);
  const { error } = await db.rpc('add_to_host_claim', {
    p_id: n.noteId,
    p_claim_id: n.claimId,
    p_words: n.words,
    p_photos: n.photos,
  });
  check(error);
}

export async function withdrawHostClaim(db: StorageClient, id: string): Promise<void> {
  check((await db.rpc('withdraw_host_claim', { p_claim_id: id })).error);
}

export const hostReviewSchema = z.object({
  stayId: z.uuid(),
  stars: z.number('Give 1 to 5 stars.').int().min(1, 'Give 1 to 5 stars.').max(5),
  words: z.string().trim().max(1000, 'At most 1000 letters.').optional(),
});

/** One for each time someone stores. It can be changed until the other one reads it. */
export async function reviewHostStay(
  db: StorageClient,
  input: z.input<typeof hostReviewSchema>,
): Promise<void> {
  const r = hostReviewSchema.parse(input);
  const { error } = await db.rpc('review_host_stay', {
    p_stay_id: r.stayId,
    p_stars: r.stars,
    p_words: r.words,
  });
  check(error);
}

export const hostReportSchema = z.object({
  reportId: z.uuid(),
  stayId: z.uuid(),
  words: words('Say what happened.'),
});

/** Only we read it. */
export async function reportHostPerson(
  db: StorageClient,
  input: z.input<typeof hostReportSchema>,
): Promise<void> {
  const r = hostReportSchema.parse(input);
  const { error } = await db.rpc('report_host_person', {
    p_id: r.reportId,
    p_stay_id: r.stayId,
    p_words: r.words,
  });
  check(error);
}

/** They cannot ask each other any more. What is stored stays. */
export async function blockHostPerson(
  db: StorageClient,
  stayId: string,
  on: boolean,
): Promise<void> {
  check((await db.rpc('block_host_person', { p_stay_id: stayId, p_on: on })).error);
}

/** When everything has to leave and they cannot come. */
export async function askUsToCollect(db: StorageClient, stayId: string): Promise<void> {
  check((await db.rpc('ask_us_to_collect', { p_stay_id: stayId })).error);
}

/** The host cannot go on. We call, and start the move-out. */
export async function askHostStop(db: StorageClient, why: string): Promise<void> {
  const said = words('Say what happened.', 1000).parse(why);
  check((await db.rpc('ask_host_stop', { p_words: said })).error);
}

/** One bin of a surprise check: a new photo, and the number on the seal. Safe to send twice. */
export async function answerHostCheck(
  db: StorageClient,
  a: { checkId: string; binId: string; seal: string; photo: string },
): Promise<void> {
  const seal = sealNumber(a.seal);
  if (!seal) throw new ActionError('Type the number that is on the seal.');
  const { error } = await db.rpc('answer_host_check', {
    p_check_id: a.checkId,
    p_bin_id: a.binId,
    p_seal: seal,
    p_photo: a.photo,
  });
  check(error);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

const adminClaim = z.object({
  id: z.uuid(),
  application_id: z.uuid().nullable(),
  renter_id: z.uuid(),
  host_id: z.uuid(),
  renter: z.string(),
  host: z.string(),
  opened_by: side,
  practice: z.boolean(),
  kind: z.enum(HOST_CLAIM_KINDS),
  asks_cents: z.number().int().nullable(),
  status: z.enum(HOST_CLAIM_STATUSES),
  outcome: z.enum(HOST_CLAIM_OUTCOMES).nullable(),
  closing_words: z.string().nullable(),
  opened_at: z.string(),
  closed_at: z.string().nullable(),
  items: z.array(z.object({ id: z.uuid(), title: z.string(), photo: z.string().nullable() })),
  notes: z.array(note),
  /** What both confirmed at each visit. */
  visits: z.array(
    z.object({
      kind: z.enum(['in', 'out']),
      at: z.string().nullable(),
      problem: z.string().nullable(),
      items: z.array(z.string()),
      seals: z.array(
        z.object({
          bin_id: z.uuid(),
          name: z.string(),
          seal_was: z.string().nullable(),
          seal_whole: z.boolean().nullable(),
          seal_new: z.string().nullable(),
        }),
      ),
    }),
  ),
});
export type AdminHostClaim = z.infer<typeof adminClaim>;

const adminCheck = z.object({
  id: z.uuid(),
  application_id: z.uuid(),
  host: z.string(),
  practice: z.boolean(),
  code: z.string(),
  status: z.enum(SPOT_CHECK_STATUSES),
  asked_at: z.string(),
  due_at: z.string(),
  missed_at: z.string().nullable(),
  answered_at: z.string().nullable(),
  words: z.string().nullable(),
  bins: z.array(
    z.object({
      name: z.string(),
      seal: z.string().nullable(),
      seal_read: z.string().nullable(),
      photo: z.string().nullable(),
      at: z.string().nullable(),
    }),
  ),
});
export type AdminSpotCheck = z.infer<typeof adminCheck>;

const adminReport = z.object({
  id: z.uuid(),
  application_id: z.uuid().nullable(),
  reporter_id: z.uuid(),
  about_id: z.uuid(),
  reporter: z.string(),
  about: z.string(),
  blocked: z.boolean(),
  words: z.string(),
  at: z.string(),
  closed_at: z.string().nullable(),
  closing_words: z.string().nullable(),
});
export type AdminHostReport = z.infer<typeof adminReport>;

const adminMoveOut = z.object({
  id: z.uuid(),
  application_id: z.uuid(),
  host: z.string(),
  practice: z.boolean(),
  reason: z.string(),
  collect_by: z.string(),
  started_at: z.string(),
  ended_at: z.string().nullable(),
  called_off: z.boolean(),
  people: z.array(
    z.object({
      stay_id: z.uuid(),
      renter_id: z.uuid(),
      renter: z.string(),
      phone: z.string().nullable(),
      /** They cannot come, so we collect it. */
      asked_us_at: z.string().nullable(),
      /** They come themselves. */
      visit_at: z.string().nullable(),
      left: z.array(
        z.object({
          id: z.uuid(),
          bin: z.boolean(),
          name: z.string(),
          seal: z.string().nullable(),
          things: z.number().int(),
        }),
      ),
      fetched: z.array(
        z.object({
          name: z.string(),
          seal: z.string().nullable(),
          seal_whole: z.boolean().nullable(),
          words: z.string().nullable(),
          at: z.string(),
          to: z.string().nullable(),
        }),
      ),
    }),
  ),
});
export type AdminMoveOut = z.infer<typeof adminMoveOut>;

const adminTrust = z.object({
  claims: z.array(adminClaim),
  checks: z.array(adminCheck),
  reports: z.array(adminReport),
  stops: z.array(
    z.object({
      application_id: z.uuid(),
      host: z.string(),
      words: z.string().nullable(),
      at: z.string(),
    }),
  ),
  move_outs: z.array(adminMoveOut),
  reviews: z.array(
    z.object({
      stay_id: z.uuid(),
      side,
      by: z.string(),
      stars: z.number().int(),
      words: z.string().nullable(),
      at: z.string(),
      shows: z.boolean(),
      hidden_why: z.string().nullable(),
    }),
  ),
});
export type AdminHostTrust = z.infer<typeof adminTrust>;

/** What an admin has to look at, or everything about one host. */
export async function getHostTrust(
  db: StorageClient,
  applicationId?: string,
): Promise<AdminHostTrust> {
  const { data, error } = await db.rpc('host_trust', { p_application_id: applicationId });
  check(error);
  return adminTrust.parse(data);
}

export async function countHostTrouble(db: StorageClient): Promise<number> {
  const { data, error } = await db.rpc('count_host_trouble');
  check(error);
  return z.number().parse(data);
}

export const closeClaimSchema = z.object({
  id: z.uuid(),
  outcome: z.enum(HOST_CLAIM_OUTCOMES, 'Say how it ended.'),
  words: words('Say why. Both of them read it.'),
});

/** Nobody is paid or charged for it. */
export async function closeHostClaim(
  db: StorageClient,
  c: z.infer<typeof closeClaimSchema>,
): Promise<void> {
  const { error } = await db.rpc('close_host_claim', {
    p_claim_id: c.id,
    p_outcome: c.outcome,
    p_words: c.words,
  });
  check(error);
}

export async function askHostCheck(
  db: StorageClient,
  applicationId: string,
  practice: boolean,
): Promise<void> {
  const { error } = await db.rpc('ask_host_check', {
    p_application_id: applicationId,
    p_practice: practice,
  });
  check(error);
}

export async function closeHostCheck(
  db: StorageClient,
  c: { id: string; right: boolean; words?: string },
): Promise<void> {
  const { error } = await db.rpc('close_host_check', {
    p_id: c.id,
    p_right: c.right,
    p_words: c.words,
  });
  check(error);
}

export async function closeHostReport(db: StorageClient, id: string, said: string): Promise<void> {
  check((await db.rpc('close_host_report', { p_id: id, p_words: said })).error);
}

export async function hideHostReview(
  db: StorageClient,
  r: { stayId: string; side: 'renter' | 'host'; why: string },
): Promise<void> {
  const { error } = await db.rpc('hide_host_review', {
    p_stay_id: r.stayId,
    p_side: r.side,
    p_why: r.why,
  });
  check(error);
}

export const startMoveOutSchema = z.object({
  id: z.uuid(),
  practice: z.boolean(),
  reason: words('Say why. Everyone who stores there reads it.', 1000),
  collect_by: z.iso.date('Give the last day.'),
});

export async function startHostMoveOut(
  db: StorageClient,
  m: z.infer<typeof startMoveOutSchema>,
): Promise<void> {
  const { error } = await db.rpc('start_host_move_out', {
    p_application_id: m.id,
    p_practice: m.practice,
    p_reason: m.reason,
    p_collect_by: m.collect_by,
  });
  check(error);
}

export const fetchPieceSchema = z.object({
  moveOutId: z.uuid(),
  pieceId: z.uuid(),
  sealWhole: z.boolean().nullable(),
  /** One of our places. Nothing moves in a practice. */
  toId: z.uuid('Choose where it goes.').nullable(),
  words: z.string().trim().max(1000).optional(),
});

/** An admin has it in their hands: a bin, or a large thing. */
export async function fetchFromHost(
  db: StorageClient,
  f: z.infer<typeof fetchPieceSchema>,
): Promise<void> {
  const { error } = await db.rpc('fetch_from_host', {
    p_move_out_id: f.moveOutId,
    p_piece_id: f.pieceId,
    p_seal_whole: f.sealWhole ?? undefined,
    p_to_id: f.toId ?? undefined,
    p_words: f.words,
  });
  check(error);
}

export async function endHostMoveOut(
  db: StorageClient,
  id: string,
  calledOff: boolean,
): Promise<void> {
  check((await db.rpc('end_host_move_out', { p_id: id, p_called_off: calledOff })).error);
}

/** Our own floors, rooms and lockers, each with what it is in, for what we collect at a host. */
export async function listPlacesForCollected(db: StorageClient) {
  const all = await listLocations(db);
  const byId = new Map(all.map((l) => [l.id, l]));
  return all
    .filter(
      (l) =>
        (l.kind === 'shelf' || l.kind === 'locker' || l.kind === 'floor') &&
        !l.hosted &&
        !l.owner_id &&
        !l.removed_at,
    )
    .map((l) => {
      const parents: { id: string; name: string }[] = [];
      for (let p = l.parent_id; p; p = byId.get(p)?.parent_id ?? null) {
        const place = byId.get(p);
        if (place) parents.unshift({ id: place.id, name: place.name });
      }
      return { id: l.id, name: l.name, kind: l.kind, parents };
    });
}
