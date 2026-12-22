'use server';
import { revalidatePath } from 'next/cache';
import { bookBuyerCollection } from '@storage/api';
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
