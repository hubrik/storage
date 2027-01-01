'use server';
import {
  addHostHelper,
  answerHostVisit,
  askHostStop,
  askSecondLook,
  hostFormSchema,
  hostHelperSchema,
  hostListingSchema,
  pauseHosting,
  removeHostHelper,
  saveHostApplication,
  saveHostListing,
  saveHostTimes,
  withdrawHostApplication,
} from '@storage/api';
import { HOST_PRICE, HOST_WEEK, parseDollars, type HostPrices } from '@storage/core';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireCustomer } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

type Db = Awaited<ReturnType<typeof requireCustomer>>['supabase'];

async function change(run: (db: Db) => Promise<void>, message: string): Promise<ActionResult> {
  const { supabase } = await requireCustomer('/places/host');
  try {
    await run(supabase);
  } catch (e) {
    const words = e instanceof z.ZodError ? e.issues[0]?.message : undefined;
    return { ok: false, message: words ?? errorMessage(e) };
  }
  revalidatePath('/places', 'layout');
  return { ok: true, message };
}

const dollars = (key: keyof HostPrices) =>
  z.string().transform((v, ctx) => {
    const cents = parseDollars(v);
    if (cents === null) {
      ctx.addIssue({
        code: 'custom',
        message: `${HOST_PRICE[key].label}: give an amount in dollars.`,
      });
      return z.NEVER;
    }
    return cents;
  });
const whole = z.string().transform((v) => (v.trim() ? Number(v) : NaN));

/** Typed in the form: amounts in dollars. */
const typed = z.looseObject({
  bins_max: whole,
  large_max: whole,
  bin_price_cents: dollars('bin_price_cents'),
  large_price_cents: dollars('large_price_cents'),
  bin_intake_cents: dollars('bin_intake_cents'),
  thing_intake_cents: dollars('thing_intake_cents'),
});

export async function saveHost(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const applied = form.get('applied') === 'yes';
  return change(
    async (db) => {
      const given = typed.parse(Object.fromEntries(form));
      await saveHostApplication(db, hostFormSchema.parse(given));
    },
    applied ? 'Saved.' : 'Sent. We email you about the checks.',
  );
}

export async function secondLook(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) =>
      askSecondLook(
        db,
        z.string().trim().min(3, 'Say what we should look at again.').parse(form.get('note')),
      ),
    'Sent. We look at it again.',
  );
}

export async function pause(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const on = form.get('on') === 'yes';
  return change((db) => pauseHosting(db, on), on ? 'You are taking a break.' : 'You are back.');
}

export async function withdraw(): Promise<ActionResult> {
  return change(withdrawHostApplication, 'You took your application back.');
}

export async function saveTimes(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const typedTime = (name: string) => z.string().parse(form.get(name) ?? '');
  return change((db) => {
    const week = HOST_WEEK.flatMap(({ weekday, name }) => {
      const opens = typedTime(`opens_${weekday}`);
      const closes = typedTime(`closes_${weekday}`);
      if (!opens && !closes) return [];
      if (!opens || !closes) throw new Error(`${name}: give both times, or leave both empty.`);
      return [{ weekday, opens, closes }];
    });
    return saveHostTimes(db, week);
  }, 'Saved.');
}

export async function addHelper(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) => addHostHelper(db, hostHelperSchema.parse(Object.fromEntries(form))),
    'Added. We check them first.',
  );
}

export async function removeHelper(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change((db) => removeHostHelper(db, z.uuid().parse(form.get('id'))), 'Removed.');
}

export async function saveListing(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) => saveHostListing(db, hostListingSchema.parse(Object.fromEntries(form))),
    'Saved.',
  );
}

export async function answer(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const yes = form.get('yes') === 'yes';
  return change(
    (db) =>
      answerHostVisit(
        db,
        z.uuid().parse(form.get('visit')),
        yes,
        z
          .string()
          .max(1000)
          .parse(form.get('words') ?? ''),
      ),
    yes ? 'They can come. We told them the address.' : 'We told them.',
  );
}

export async function stopNow(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return change(
    (db) => askHostStop(db, String(form.get('words') ?? '')),
    'We know now. We contact you as soon as we can.',
  );
}
