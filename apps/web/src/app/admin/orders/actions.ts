'use server';
import { cancelOrder } from '@storage/api';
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
        : 'Cancelled and refunded. It is back in the shop.',
  };
}
