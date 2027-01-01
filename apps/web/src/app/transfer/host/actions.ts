'use server';
import {
  askHost,
  askHostSchema,
  askUsToCollect,
  bookHostCollection,
  cancelHostVisit,
  confirmHostVisit,
  giveHostNotice,
  moveHostVisit,
  type StorageClient,
} from '@storage/api';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

/** The database decides who may do what; this only says how it went. */
async function change(
  run: (db: StorageClient) => Promise<void>,
  message: string,
): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/transfer/host');
  try {
    await run(supabase);
  } catch (e) {
    const words = e instanceof z.ZodError ? e.issues[0]?.message : undefined;
    // It can have changed since the page was opened.
    revalidatePath('/transfer', 'layout');
    return { ok: false, message: words ?? errorMessage(e) };
  }
  revalidatePath('/transfer', 'layout');
  return { ok: true, message };
}

const visitId = (form: FormData) =>
  z.uuid('Reload the page and try again.').parse(form.get('visit'));
const time = z.string({ message: 'Pick a time.' }).min(1, 'Pick a time.');

export async function ask(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const result = await change(
    (db) =>
      askHost(
        db,
        askHostSchema.parse({
          visitId: form.get('visit'),
          applicationId: form.get('host'),
          what: form.get('what') ?? '',
          bins: Number(form.get('bins')),
          large: Number(form.get('large')),
          startsAt: form.get('starts_at') ?? '',
          rules: form.get('rules') === 'on',
          photos: form.getAll('photo'),
        }),
      ),
    'Asked.',
  );
  if (result?.ok) redirect('/transfer/host');
  return result;
}

export async function move(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) => moveHostVisit(db, visitId(form), time.parse(form.get('starts_at'))),
    'Time changed.',
  );
}

export async function callOff(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change((db) => cancelHostVisit(db, visitId(form)), 'It is off.');
}

export async function confirm(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change((db) => confirmHostVisit(db, visitId(form)), 'You both confirmed it.');
}

export async function notRight(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) =>
      confirmHostVisit(
        db,
        visitId(form),
        z.string().trim().min(3, 'Say what is not right.').max(1000).parse(form.get('problem')),
      ),
    'The host looks at it now.',
  );
}

export async function collect(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) =>
      bookHostCollection(db, {
        visitId: visitId(form),
        stayId: z.uuid().parse(form.get('stay')),
        itemIds: z.array(z.uuid()).min(1, 'Pick at least one.').parse(form.getAll('item')),
        startsAt: time.parse(form.get('starts_at')),
      }),
    'Booked.',
  );
}

export async function notice(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const on = form.get('on') === 'yes';
  return change(
    (db) => giveHostNotice(db, z.uuid().parse(form.get('stay')), on),
    on ? 'We told the host.' : 'The storage goes on.',
  );
}

export async function askUs(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) => askUsToCollect(db, z.uuid().parse(form.get('stay'))),
    'We collect it for you, and tell you when we have it.',
  );
}
