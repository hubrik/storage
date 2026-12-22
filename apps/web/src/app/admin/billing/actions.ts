'use server';
import {
  approvePayout,
  chargeDueStatements,
  postAdjustment,
  rejectPayout,
  runStatements,
} from '@storage/api';
import { parseDollars } from '@storage/core';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

async function requireAdmin() {
  const user = await requireTeam();
  if (user.role !== 'admin') throw new Error('Only admins handle billing.');
  return user;
}

async function run(work: () => Promise<string>): Promise<ActionResult> {
  try {
    const message = await work();
    revalidatePath('/admin/billing');
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}

export async function makeStatements(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const period = z.iso.date().safeParse(form.get('period'));
  if (!period.success) return { ok: false, message: 'Pick a month.' };
  return run(async () => {
    const { supabase } = await requireAdmin();
    const n = await runStatements(supabase, period.data);
    return n === 0 ? 'Every statement for that month is already made.' : `Made ${n} statements.`;
  });
}

export async function chargeNow(): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireAdmin();
    const r = await chargeDueStatements(supabase);
    if (r.claimed === 0) return 'No bills are due for a charge right now.';
    return `Charged ${r.paid} of ${r.claimed}; ${r.failed} failed${r.pending ? `, ${r.pending} waiting for the bank` : ''}.`;
  });
}

const adjustmentForm = z.object({
  adjustment_id: z.uuid(),
  customer_id: z.uuid('Pick a customer'),
  direction: z.enum(['charge', 'credit']),
  amount: z.string(),
  reason: z.string().trim().min(3, 'Give a reason').max(200),
});

export async function addAdjustment(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const parsed = adjustmentForm.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the fields.' };
  const cents = parseDollars(parsed.data.amount);
  if (!cents) return { ok: false, message: 'Give an amount in dollars, like 12.50.' };
  return run(async () => {
    const { supabase } = await requireAdmin();
    await postAdjustment(supabase, {
      adjustmentId: parsed.data.adjustment_id,
      customerId: parsed.data.customer_id,
      amount: parsed.data.direction === 'credit' ? -cents : cents,
      reason: parsed.data.reason,
    });
    return parsed.data.direction === 'credit' ? 'Credit added.' : 'Charge added.';
  });
}

export async function approve(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const id = z.uuid().safeParse(form.get('payout_id'));
  if (!id.success) return { ok: false, message: 'No payout.' };
  return run(async () => {
    const { supabase } = await requireAdmin();
    await approvePayout(supabase, id.data);
    return 'Paid.';
  });
}

export async function reject(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const id = z.uuid().safeParse(form.get('payout_id'));
  if (!id.success) return { ok: false, message: 'No payout.' };
  const note = String(form.get('note') ?? '');
  return run(async () => {
    const { supabase } = await requireAdmin();
    await rejectPayout(supabase, id.data, note);
    return 'Rejected.';
  });
}
