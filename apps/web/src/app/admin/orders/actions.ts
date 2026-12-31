'use server';
import { blockHomeListing, cancelOrder, settleHomeSale } from '@storage/api';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

export async function cancel(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const input = z
    .object({ order_id: z.string().uuid(), reason: z.string().trim().min(1, 'Say why.').max(300) })
    .safeParse({ order_id: form.get('order_id'), reason: form.get('reason') });
  if (!input.success) return { ok: false, message: input.error.issues[0]?.message ?? 'Say why.' };
  try {
    const { supabase, role } = await requireTeam();
    if (role !== 'admin') return { ok: false, message: 'Only admins cancel orders.' };
    await cancelOrder(supabase, input.data.order_id, input.data.reason);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/orders');
  return {
    ok: true,
    message:
      form.get('take_back') === 'yes'
        ? 'Taken back and refunded. Now put it back in storage.'
        : form.get('from_home') === 'yes'
          ? 'Cancelled and refunded. We emailed the buyer and the seller.'
          : 'Cancelled and refunded. It is back in the shop.',
  };
}

async function asAdmin(
  run: (db: Awaited<ReturnType<typeof requireTeam>>['supabase']) => Promise<void>,
  message: string,
): Promise<ActionResult> {
  try {
    const { supabase, role } = await requireTeam();
    if (role !== 'admin') return { ok: false, message: 'Only admins do this.' };
    await run(supabase);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/orders');
  return { ok: true, message };
}

export async function payHomeSeller(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const id = z.uuid().safeParse(form.get('order_id'));
  if (!id.success) return { ok: false, message: 'Which order?' };
  return asAdmin((db) => settleHomeSale(db, id.data), 'Done. The seller is paid.');
}

export async function blockListing(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const input = z
    .object({ item_id: z.uuid(), reason: z.string().trim().min(1, 'Say why.').max(300).nullable() })
    .safeParse({ item_id: form.get('item_id'), reason: form.get('reason') });
  if (!input.success) return { ok: false, message: input.error.issues[0]?.message ?? 'Say why.' };
  const { item_id, reason } = input.data;
  return asAdmin(
    (db) => blockHomeListing(db, item_id, reason),
    reason ? 'It is out of the shop. We emailed its seller.' : 'It is back in the shop.',
  );
}
