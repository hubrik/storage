'use server';
import {
  addToHostClaim,
  askHostCheck,
  closeClaimSchema,
  closeHostCheck,
  closeHostClaim,
  closeHostReport,
  endHostMoveOut,
  fetchFromHost,
  fetchPieceSchema,
  hideHostReview,
  hostClaimNoteSchema,
  startHostMoveOut,
  startMoveOutSchema,
} from '@storage/api';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { change } from './change';

const id = z.uuid();
const said = (empty: string) => z.string().trim().min(3, empty).max(2000);

export async function askCheck(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    id,
    form.get('id'),
    (db, host) => askHostCheck(db, host, form.get('practice') === 'yes'),
    'Asked. The host gets a message now.',
  );
}

export async function closeCheck(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    z.object({ id, right: z.boolean(), words: z.string().trim().max(1000).optional() }),
    {
      id: form.get('id'),
      right: form.get('right') === 'yes',
      words: form.get('words') ?? undefined,
    },
    (db, c) => closeHostCheck(db, c),
    'Saved. The host gets a message.',
  );
}

export async function addToClaim(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    hostClaimNoteSchema,
    {
      noteId: form.get('once'),
      claimId: form.get('claim'),
      words: form.get('words'),
      photos: [],
    },
    (db, n) => addToHostClaim(db, n),
    'Sent to both.',
  );
}

export async function closeClaim(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    closeClaimSchema,
    { id: form.get('id'), outcome: form.get('outcome') ?? undefined, words: form.get('words') },
    (db, c) => closeHostClaim(db, c),
    'Closed. Both get an email with your words.',
  );
}

export async function closeReport(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    z.object({ id, words: said('Say what you did.') }),
    Object.fromEntries(form),
    (db, r) => closeHostReport(db, r.id, r.words),
    'Done.',
  );
}

export async function hideReview(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    z.object({ stay: id, side: z.enum(['renter', 'host']), words: said('Say why.') }),
    Object.fromEntries(form),
    (db, r) => hideHostReview(db, { stayId: r.stay, side: r.side, why: r.words }),
    'Hidden.',
  );
}

export async function startMoveOut(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    startMoveOutSchema,
    { ...Object.fromEntries(form), practice: form.get('practice') === 'yes' },
    (db, m) => startHostMoveOut(db, m),
    'Started. Everyone gets an email.',
  );
}

export async function fetchPiece(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const whole = form.get('whole');
  const to = form.get('to');
  return change(
    fetchPieceSchema,
    {
      moveOutId: form.get('moveOut'),
      pieceId: form.get('piece'),
      sealWhole: whole === null ? null : whole === 'yes',
      // Not there in a practice; empty until one is picked.
      toId: to,
      words: form.get('words') ?? undefined,
    },
    (db, f) => fetchFromHost(db, f),
    'Saved.',
  );
}

export async function endMoveOut(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const off = form.get('off') === 'yes';
  return change(
    id,
    form.get('id'),
    (db, m) => endHostMoveOut(db, m, off),
    off ? 'Called off.' : 'Done.',
  );
}
