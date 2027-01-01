'use server';
import {
  addToHostClaim,
  blockHostPerson,
  hostClaimSchema,
  openHostClaim,
  reportHostPerson,
  reviewHostStay,
  withdrawHostClaim,
  type StorageClient,
} from '@storage/api';
import { parseDollars } from '@storage/core';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

/** The database decides who may do what; this only says how it went. */
async function change(
  run: (db: StorageClient) => Promise<void>,
  message: string,
): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/transfer/host/problems');
  try {
    await run(supabase);
  } catch (e) {
    const words = e instanceof z.ZodError ? e.issues[0]?.message : undefined;
    return { ok: false, message: words ?? errorMessage(e) };
  }
  revalidatePath('/transfer/host', 'layout');
  return { ok: true, message };
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '');

export async function openClaim(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const asks = text(form, 'asks').trim();
  return change(
    (db) =>
      openHostClaim(
        db,
        hostClaimSchema.parse({
          claimId: form.get('once'),
          stayId: form.get('stay'),
          kind: form.get('kind') ?? undefined,
          itemIds: form.getAll('item'),
          words: text(form, 'words'),
          photos: form.getAll('photo'),
          asksCents: asks ? (parseDollars(asks) ?? NaN) : null,
        }),
      ),
    'We have it. You both get an email when we answer.',
  );
}

export async function addNote(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) =>
      addToHostClaim(db, {
        noteId: text(form, 'once'),
        claimId: text(form, 'claim'),
        words: text(form, 'words'),
        photos: form.getAll('photo').map(String),
      }),
    'Added.',
  );
}

export async function withdraw(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change((db) => withdrawHostClaim(db, text(form, 'claim')), 'Taken back.');
}

export async function review(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) =>
      reviewHostStay(db, {
        stayId: text(form, 'stay'),
        stars: form.get('stars') ? Number(form.get('stars')) : NaN,
        words: text(form, 'words'),
      }),
    'Saved.',
  );
}

export async function report(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(async (db) => {
    await reportHostPerson(db, {
      reportId: text(form, 'once'),
      stayId: text(form, 'stay'),
      words: text(form, 'words'),
    });
    if (form.get('block') === 'on') await blockHostPerson(db, text(form, 'stay'), true);
  }, 'We read it, and contact you when we need more.');
}

export async function block(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const on = form.get('on') === 'yes';
  return change(
    (db) => blockHostPerson(db, text(form, 'stay'), on),
    on ? 'Blocked.' : 'Not blocked any more.',
  );
}
