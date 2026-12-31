'use server';
import { redirect } from 'next/navigation';
import { startCheckout } from '@storage/api';
import { z } from 'zod';
import { errorMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type BuyState = { message: string } | null;

export async function buy(_prev: BuyState, form: FormData): Promise<BuyState> {
  const id = z.string().uuid().safeParse(form.get('item_id'));
  if (!id.success) return { message: 'Something went wrong. Reload the page.' };
  let url: string;
  try {
    // With who they are, when signed in: nobody buys their own thing.
    url = await startCheckout(await createClient(), id.data);
  } catch (e) {
    return { message: errorMessage(e) };
  }
  redirect(url);
}
