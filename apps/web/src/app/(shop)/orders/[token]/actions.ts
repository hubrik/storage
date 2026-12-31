'use server';
import { revalidatePath } from 'next/cache';
import { bookBuyerCollection, tellAboutOrder } from '@storage/api';
import { z } from 'zod';
import { errorMessage } from '@/lib/errors';
import { publicClient } from '@/lib/supabase/public';

export type BookState = { ok: boolean; message: string } | null;

export async function bookTime(_prev: BookState, form: FormData): Promise<BookState> {
  const input = z
    .object({ token: z.string().uuid(), window_id: z.string().uuid() })
    .safeParse({ token: form.get('token'), window_id: form.get('window_id') });
  if (!input.success) return { ok: false, message: 'Pick one of the times.' };
  try {
    await bookBuyerCollection(publicClient(), input.data.token, input.data.window_id);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath(`/orders/${input.data.token}`);
  return { ok: true, message: 'Booked. See you then.' };
}

/** About a thing that its owner sent: it arrived, or what is wrong. */
export async function tellUs(_prev: BookState, form: FormData): Promise<BookState> {
  const input = z
    .object({ token: z.uuid(), problem: z.string().trim().max(1000).optional() })
    .safeParse({ token: form.get('token'), problem: form.get('problem') ?? undefined });
  if (!input.success) return { ok: false, message: 'Say it in fewer words.' };
  const { token, problem } = input.data;
  const arrived = form.get('arrived') === 'yes';
  if (!arrived && !problem) return { ok: false, message: 'Say what is wrong.' };
  try {
    await tellAboutOrder(publicClient(), token, arrived ? { arrived } : { problem: problem ?? '' });
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath(`/orders/${token}`);
  return {
    ok: true,
    message: arrived ? 'Thank you. Enjoy it!' : 'We told the seller, and we look at it too.',
  };
}
